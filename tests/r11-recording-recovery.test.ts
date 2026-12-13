import "./setup";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import Module from "node:module";
import path from "node:path";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { DATA_DIR, db } from "@/db";
import { recordings, type RecordingStatus } from "@/db/schema";

// Load the real queue with local stand-ins for speech and paid AI calls.
function stub(name: string, exports: object) {
  const id = require.resolve(name);
  require.cache[id] = Object.assign(new Module(id), { exports, loaded: true });
}

const analyzed: string[] = [];
stub("@/lib/transcribe", { transcribePcm: async (pcm: Float32Array) => `Decoded ${pcm.length} samples` });
stub("@/lib/analyze", {
  aiConfigured: () => true,
  analyzeTranscript: async ({ transcript }: { transcript: string }) => {
    analyzed.push(transcript);
    return { problems: [] };
  },
});
stub("@/lib/ideas", { queueOpportunityRefresh: () => {} });

async function add(status: RecordingStatus, fields: Partial<typeof recordings.$inferInsert> = {}) {
  const [row] = await db.insert(recordings).values({
    status, fileName: "call.wav", filePath: path.join(DATA_DIR, "call.wav"), progress: "Old progress", ...fields,
  }).returning();
  return row;
}

async function read(id: number) {
  const [row] = await db.select().from(recordings).where(eq(recordings.id, id));
  return row;
}

test("startup resumes safe stages once and resolves interrupted jobs without repeating paid work", async () => {
  const { resumeRecordings } = await import("@/lib/recording-jobs");
  const missing = await add("transcribing");
  await fs.writeFile(missing.filePath, "original audio only");
  const invalid = await add("uploaded", { filePath: path.join(DATA_DIR, "partial.wav") });
  await fs.writeFile(invalid.filePath + ".pcm", Buffer.alloc(3));
  const audio = await add("transcribing", { filePath: path.join(DATA_DIR, "audio.wav"), transcript: " " });
  await fs.writeFile(audio.filePath + ".pcm", Buffer.alloc(8));
  const saved = await add("transcribing", { transcript: "Saved transcript" });
  const interrupted = await add("analyzing", { transcript: "Possibly billed" });
  const noText = await add("analyzing");
  const completed = await add("analyzing", { transcript: "Already billed", analysis: '{"summary":"Saved"}' });
  const untouched = [await add("done"), await add("error"), await add("transcribed", { transcript: "Offline" })];

  await Promise.all([resumeRecordings(), resumeRecordings()]);
  await (globalThis as { __recQueue?: Promise<void> }).__recQueue;

  assert.deepEqual(analyzed, ["Decoded 2 samples", "Saved transcript"]);
  assert.equal((await read(audio.id)).status, "done");
  assert.equal((await read(saved.id)).status, "done");
  assert.deepEqual(await read(completed.id), { ...completed, status: "done", progress: null });
  for (const rec of [missing, invalid, noText, interrupted]) {
    const failed = await read(rec.id);
    assert.equal(failed.status, "error");
    assert.equal(failed.progress, null);
    assert.equal(failed.transcript, rec.transcript);
    assert.match(failed.error ?? "", rec === interrupted ? /Re-analyze/ : /Re-upload/);
  }
  for (const rec of untouched) assert.deepEqual(await read(rec.id), rec);
});

test("a queued recovery skips newly saved analysis but an explicit Re-analyze still works", async () => {
  const { processRecording } = await import("@/lib/recording-jobs");
  const rec = await add("analyzing", { transcript: "Manual retry", analysis: '{"summary":"Previous"}' });
  const before = analyzed.length;
  await processRecording(rec.id, { analyzeOnly: true, recovering: true });
  assert.equal(analyzed.length, before);
  await processRecording(rec.id, { analyzeOnly: true });
  assert.deepEqual(analyzed.slice(before), ["Manual retry"]);
});
