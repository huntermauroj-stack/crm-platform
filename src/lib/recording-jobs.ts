import "server-only";
import fs from "node:fs/promises";
import { desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { activities, companies, contacts, recordings } from "@/db/schema";
import { analyzeTranscript, aiConfigured } from "./analyze";
import { transcribePcm } from "./transcribe";
import { saveProblems } from "./problems";
import { queueOpportunityRefresh } from "./ideas";
import { fullName, date } from "./format";

const g = globalThis as unknown as { __recQueue?: Promise<void>; __recordingsResumed?: boolean };
type RecordingOptions = { analyzeOnly?: boolean; recovering?: boolean };

/** Queue a recording for transcription + analysis. Jobs run one at a time in the background. */
export function enqueueRecording(id: number, opts: RecordingOptions = {}) {
  const prev = g.__recQueue ?? Promise.resolve();
  g.__recQueue = prev.then(() => processRecording(id, opts)).catch((e) => console.error("recording job failed", e));
}

async function setRec(id: number, patch: Partial<typeof recordings.$inferInsert>) {
  await db.update(recordings).set(patch).where(eq(recordings.id, id));
}

/** Only resume unfinished jobs. "transcribed" can be a final state when AI is off. */
export async function resumeRecordings() {
  if (g.__recordingsResumed) return;
  g.__recordingsResumed = true;
  const open = await db
    .select()
    .from(recordings)
    .where(inArray(recordings.status, ["uploaded", "transcribing", "analyzing"]))
    .orderBy(recordings.id);
  for (const rec of open) {
    if (rec.analysis) {
      await setRec(rec.id, { status: "done", progress: null, error: null });
      continue;
    }
    const analyzeOnly = Boolean(rec.transcript?.trim());
    // The provider may have finished the paid request before Rapport saved its response.
    if (rec.status === "analyzing" || rec.analysisAppliedAt) {
      const error = analyzeOnly
        ? "Rapport closed without saving the analysis. Choose Re-analyze to retry. This may incur another charge."
        : "Analysis was interrupted and no transcript was saved. Re-upload the recording or paste a transcript to retry.";
      await setRec(rec.id, { status: "error", progress: null, error });
      continue;
    }
    if (!analyzeOnly) {
      const pcm = rec.filePath ? await fs.stat(rec.filePath + ".pcm").catch(() => null) : null;
      if (!pcm?.isFile() || pcm.size === 0 || pcm.size % Float32Array.BYTES_PER_ELEMENT !== 0) {
        await setRec(rec.id, {
          status: "error",
          progress: null,
          error: "Can't resume transcription without decoded audio. Re-upload the recording or paste a transcript to retry.",
        });
        continue;
      }
    }
    await setRec(rec.id, { progress: "Restarting after Rapport was closed…", error: null });
    enqueueRecording(rec.id, { analyzeOnly, recovering: true });
  }
}

async function contactContext(contactId: number | null): Promise<string> {
  if (!contactId) return "No CRM record linked.";
  const c = await db.query.contacts.findFirst({ where: eq(contacts.id, contactId) });
  if (!c) return "No CRM record linked.";
  const co = c.companyId ? await db.query.companies.findFirst({ where: eq(companies.id, c.companyId) }) : null;
  const recent = await db
    .select()
    .from(activities)
    .where(eq(activities.contactId, contactId))
    .orderBy(desc(activities.occurredAt))
    .limit(8);
  const lines = [
    `Name: ${fullName(c)}`,
    c.title && `Title: ${c.title}`,
    co && `Company: ${co.name}${co.industry ? ` (${co.industry})` : ""}${co.size ? `, size ${co.size}` : ""}`,
    `CRM status: ${c.status}`,
    c.painPoints && `Known pain points: ${c.painPoints}`,
    c.notes && `Notes: ${c.notes}`,
    recent.length && "Recent activity:",
    ...recent.map((a) => `- ${date(a.occurredAt)} ${a.type}${a.outcome ? ` (${a.outcome})` : ""}: ${(a.body ?? "").slice(0, 300)}`),
  ];
  return lines.filter(Boolean).join("\n");
}

export async function processRecording(id: number, opts: RecordingOptions = {}) {
  const rec = await db.query.recordings.findFirst({ where: eq(recordings.id, id) });
  if (!rec) return;
  // A manual retry may have taken over while this job waited in the queue.
  if (opts.recovering && (rec.analysis || rec.analysisAppliedAt || !["uploaded", "transcribing"].includes(rec.status))) return;
  try {
    let transcript = rec.transcript;
    if (opts.recovering && !transcript?.trim()) transcript = null;
    if (!transcript && !opts.analyzeOnly) {
      const pcmPath = rec.filePath + ".pcm";
      let buf: Buffer;
      try {
        buf = await fs.readFile(pcmPath);
      } catch {
        throw new Error("No decoded audio found for this recording. Re-upload it or paste a transcript.");
      }
      await setRec(id, { status: "transcribing", progress: "Starting…", error: null });
      const pcm = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
      transcript = await transcribePcm(pcm, (s) => void setRec(id, { progress: s }));
      await setRec(id, { transcript, status: "transcribed", progress: null });
      await fs.rm(pcmPath, { force: true });
      if (rec.activityId) {
        await db.update(activities).set({ recordingId: id }).where(eq(activities.id, rec.activityId));
      }
    }
    if (!transcript) throw new Error("No transcript available.");
    if (!aiConfigured()) {
      await setRec(id, { status: "transcribed", progress: null });
      return;
    }
    await setRec(id, { status: "analyzing", progress: "Claude is reading the call…", error: null });
    const analysis = await analyzeTranscript({ transcript, contactContext: await contactContext(rec.contactId) });
    await setRec(id, { analysis: JSON.stringify(analysis), status: "done", progress: null });
    // Every call feeds Opportunities right away, whether or not the summary is applied to the contact.
    await saveProblems(analysis.problems, { contactId: rec.contactId, activityId: rec.activityId, recordingId: id, source: "recording" });
    queueOpportunityRefresh();
  } catch (e) {
    console.error(e);
    let msg = e instanceof Error ? e.message : String(e);
    if (/fetch failed|ENOTFOUND|ECONNREFUSED|getaddrinfo/i.test(msg) && !(await hasTranscript(id))) {
      msg = "Couldn't download the speech model. The first transcription needs an internet connection; after that it works offline.";
    }
    await setRec(id, { status: "error", progress: null, error: msg });
  }
}

async function hasTranscript(id: number) {
  const r = await db.query.recordings.findFirst({ where: eq(recordings.id, id), columns: { transcript: true } });
  return Boolean(r?.transcript);
}
