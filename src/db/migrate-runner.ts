// Applies drizzle migrations by content hash instead of by timestamp.
//
// drizzle's own migrator only runs migrations newer than the last one it recorded. Test builds of Rapport shipped
// migrations that were later renamed and combined, so a database from one of those builds could look "ahead" of a
// migration it never ran, and then fail on a column it already had. This runner applies every migration whose hash
// isn't recorded yet, skipping statements whose effect is already there (duplicate column, table or index).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Client } from "@libsql/client";

const ALREADY_THERE = /duplicate column name|already exists/i;

export async function applyMigrations(client: Client, folder: string, log: (m: string) => void = () => {}) {
  const journal = JSON.parse(fs.readFileSync(path.join(folder, "meta", "_journal.json"), "utf8")) as {
    entries: { tag: string; when: number }[];
  };
  await client.execute(`CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (id INTEGER PRIMARY KEY AUTOINCREMENT, hash text NOT NULL, created_at numeric)`);
  const done = new Set((await client.execute(`SELECT hash FROM "__drizzle_migrations"`)).rows.map((r) => String(r.hash)));
  let applied = 0;
  for (const entry of journal.entries) {
    const query = fs.readFileSync(path.join(folder, `${entry.tag}.sql`), "utf8");
    const hash = crypto.createHash("sha256").update(query).digest("hex");
    if (done.has(hash)) continue;
    for (const stmt of query.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean)) {
      try {
        await client.execute(stmt);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (!ALREADY_THERE.test(msg)) throw new Error(`Migration ${entry.tag} failed: ${msg}`);
        log(`Migration ${entry.tag}: skipped a step that was already applied (${msg})`);
      }
    }
    await client.execute({ sql: `INSERT INTO "__drizzle_migrations" ("hash", "created_at") VALUES (?, ?)`, args: [hash, entry.when] });
    applied++;
  }
  return applied;
}
