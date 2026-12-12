import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import os from "node:os";
import path from "node:path";
import { after, before } from "node:test";
import type { Client } from "@libsql/client";
import { applyMigrations } from "@/db/migrate-runner";

// Import this helper first. Node runs each test file in its own process.
if ("__crmClient" in globalThis) throw new Error("Database loaded before test setup");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rapport-test-"));
process.env.CRM_DATA_DIR = dir;

// tsx loads this project's .ts files as CommonJS and resolves @/ via tsconfig.
function stub(name: string, exports: object) {
  const id = require.resolve(name);
  require.cache[id] = Object.assign(new Module(id), { exports, loaded: true });
}

stub("server-only", {});
stub("next/cache", { revalidatePath: () => {} });
stub("next/navigation", {
  redirect(url: string): never {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
});

let client: Client | undefined;
before(async () => {
  const { DATA_DIR, db } = await import("@/db");
  assert.equal(DATA_DIR, dir);
  client = db.$client;
  await applyMigrations(client, "./drizzle");
});

after(() => {
  client?.close();
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  } catch {
    // Windows can keep crm.db locked for a moment after close; the OS temp folder is cleaned up later.
  }
});
