import "./setup";
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { eq } from "drizzle-orm";
import { DATA_DIR, db } from "@/db";
import { builds } from "@/db/schema";

// Load the worker only after replacing Claude, so no credentials or network are used.
const messages = {
  stream: () => ({
    on: () => {},
    abort: () => {},
    finalMessage: async () => ({ content: [{ type: "text", text: "<html>Ready</html>" }] }),
  }),
};
const ai = require.resolve("@/lib/ai");
require.cache[ai] = Object.assign(new Module(ai), {
  exports: { aiConfigured: () => true, anthropic: () => ({ messages }), BUILD_FALLBACK_MODEL: "test" },
  loaded: true,
});

const queue = globalThis as typeof globalThis & { __buildQueue?: Promise<void> };

function gate() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  return { wait, release };
}

async function createBuild(title: string) {
  const [b] = await db.insert(builds).values({ title, brief: title, folder: path.join(DATA_DIR, title), prefer: "claude" }).returning();
  return b.id;
}

test("retrying a cancelled queue entry runs only the new attempt", async (t) => {
  const { enqueueBuild } = await import("@/lib/builds");
  const { retryBuild, stopBuild } = await import("@/lib/build-actions");
  const stream = t.mock.method(messages, "stream");
  const id = await createBuild("Queued");
  const blocker = gate();
  queue.__buildQueue = blocker.wait;
  enqueueBuild(id);
  try {
    await stopBuild(id);
    const [cancelled] = await db.select().from(builds).where(eq(builds.id, id));
    assert.equal(cancelled.status, "cancelled");
    await retryBuild(id);
  } finally {
    blocker.release();
    await queue.__buildQueue;
  }

  const [b] = await db.select().from(builds).where(eq(builds.id, id));
  assert.equal(b.status, "done");
  assert.equal(stream.mock.callCount(), 1);
});

test("retry waits for a cancelled worker to finish aborting", async (t) => {
  const { enqueueBuild } = await import("@/lib/builds");
  const { retryBuild, stopBuild } = await import("@/lib/build-actions");
  const started = gate();
  const stopping = gate();
  const abort = t.mock.fn();
  const stream = t.mock.method(messages, "stream");
  stream.mock.mockImplementationOnce(() => ({
    on: () => {},
    abort,
    finalMessage: async () => {
      started.release();
      await stopping.wait;
      throw new Error("Aborted");
    },
  }));
  const id = await createBuild("Running");
  enqueueBuild(id);
  await started.wait;
  await stopBuild(id);
  const retry = retryBuild(id);
  try {
    await setImmediate();
    const [b] = await db.select().from(builds).where(eq(builds.id, id));
    assert.equal(b.status, "cancelled");
    assert.equal(abort.mock.callCount(), 1);
  } finally {
    stopping.release();
    await retry;
    await queue.__buildQueue;
  }

  const [b] = await db.select().from(builds).where(eq(builds.id, id));
  assert.equal(b.status, "done");
  assert.equal(b.error, null);
  assert.equal(stream.mock.callCount(), 2);
});
