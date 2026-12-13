import "./setup";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { DATA_DIR, db } from "@/db";
import { builds } from "@/db/schema";
import { retryBuild, startBuild } from "@/lib/build-actions";
import { writeConfig } from "@/lib/config";

// Keep jobs queued so neither builder runs in this test process.
const queue = globalThis as typeof globalThis & { __buildQueue?: Promise<void> };
queue.__buildQueue = new Promise<void>(() => {});

test("same-title builds reserve distinct folders before the worker starts", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = path.join(DATA_DIR, "builds");
  writeConfig({ buildsRoot: root });
  const fd = new FormData();
  fd.set("title", "Harbor Plumbing");
  fd.set("brief", "First page");
  await startBuild(fd);
  fd.set("brief", "Second page");
  await startBuild(fd);
  await startBuild(fd); // A duplicate submission should not reserve another folder.

  const rows = await db.select().from(builds).where(eq(builds.title, "Harbor Plumbing")).orderBy(builds.id);
  assert.equal(rows.length, 2);
  const [first, second] = rows;
  assert.match(path.basename(first.folder), /^\d{4}-\d{2}-\d{2}-harbor-plumbing$/);
  assert.equal(path.dirname(first.folder), root);
  assert.equal(second.folder, `${first.folder}-2`);
  assert.equal(fs.readdirSync(root).length, 2);
  for (const row of rows) {
    assert.equal(row.status, "queued");
    assert.deepEqual(fs.readdirSync(row.folder), []);
  }
});

test("retrying a failed build reuses its original folder", async () => {
  const root = path.join(DATA_DIR, "retries");
  writeConfig({ buildsRoot: root });
  const folder = path.join(root, "original");
  fs.mkdirSync(folder, { recursive: true });
  const [build] = await db.insert(builds).values({ title: "Retry", brief: "Home page", folder, status: "failed" }).returning();

  await retryBuild(build.id);

  const [retried] = await db.select().from(builds).where(eq(builds.id, build.id));
  assert.equal(retried.status, "queued");
  assert.equal(retried.folder, folder);
  assert.deepEqual(fs.readdirSync(root), ["original"]);
});
