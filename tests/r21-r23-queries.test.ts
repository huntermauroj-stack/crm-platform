import "./setup";
import assert from "node:assert/strict";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { GET } from "@/app/api/recordings/[id]/route";
import ContactPage from "@/app/contacts/[id]/page";
import RecordingsPage from "@/app/recordings/page";
import { db } from "@/db";
import { contacts, listMembers, lists, recordings, sequenceEnrollments, sequences } from "@/db/schema";
import { writeConfig } from "@/lib/config";
import { addDays } from "@/lib/format";
import { enroll } from "@/lib/sequence-actions";

test("enroll checks the first 500 members in bulk and preserves existing enrollments", async (t) => {
  const [list] = await db.insert(lists).values({ name: "Follow up" }).returning();
  const steps = JSON.stringify([{ days: 2, body: "Hello" }]);
  const [seq] = await db.insert(sequences).values({ name: "Intro", steps }).returning();
  const members = await db.insert(contacts).values([
    { firstName: "Missing" },
    { firstName: "Empty", email: "" },
    { firstName: "Client", email: "client@example.com", status: "client" },
    { firstName: "Blocked", email: "blocked@example.com", status: "do_not_contact" },
    { firstName: "Stopped", email: "stopped@example.com" },
    { firstName: "Lead", email: "lead@example.com", status: "lead" },
    { firstName: "Opportunity", email: "opportunity@example.com", status: "opportunity" },
    ...Array.from({ length: 494 }, (_, i) => ({ firstName: "Prospect", email: `p${i}@example.com` })),
  ]).returning({ id: contacts.id });
  await db.insert(listMembers).values(members.map(({ id }) => ({ listId: list.id, contactId: id })));
  await db.insert(sequenceEnrollments).values({ sequenceId: seq.id, contactId: members[4].id, status: "stopped" });
  const fd = new FormData();
  fd.set("source", `list:${list.id}`);

  const execute = t.mock.method(db.$client, "execute");
  const earliest = Math.floor(addDays(new Date(), 2).getTime() / 1000) * 1000;
  await enroll(seq.id, fd);
  assert.ok(execute.mock.callCount() <= 8); // Three reads and at most five inserts.

  const rows = await db.select().from(sequenceEnrollments)
    .where(eq(sequenceEnrollments.sequenceId, seq.id)).orderBy(sequenceEnrollments.contactId);
  assert.deepEqual(rows.map((r) => r.contactId), members.slice(4, 500).map((m) => m.id));
  assert.equal(rows[0].status, "stopped");
  assert.equal(rows[0].nextAt, null);
  const nextAt = rows[1].nextAt;
  assert.ok(nextAt && nextAt.getTime() >= earliest && nextAt <= addDays(new Date(), 2));
  assert.ok(rows.slice(1).every((r) => r.status === "active" && r.nextAt?.getTime() === nextAt.getTime()));
});

test("both recording lists omit transcript and analysis from their database results", async (t) => {
  const [contact] = await db.insert(contacts).values({ firstName: "Ada" }).returning();
  await db.insert(recordings).values({
    contactId: contact.id, fileName: "call.wav", filePath: "call.wav", transcript: "Hello", analysis: "{}",
  });
  const execute = t.mock.method(db.$client, "execute");
  await RecordingsPage();
  await ContactPage({ params: Promise.resolve({ id: String(contact.id) }), searchParams: Promise.resolve({}) });

  const results = await Promise.all(execute.mock.calls.map((call) => call.result));
  const lists = results.filter((r) => r?.columns.includes("file_name"));
  assert.equal(lists.length, 2);
  for (const list of lists) {
    assert.ok(!list?.columns.includes("transcript"));
    assert.ok(!list?.columns.includes("analysis"));
  }
});

test("recording polling checks for analysis without loading either text field", async (t) => {
  writeConfig({ anthropicApiKey: "test" });
  const [rec] = await db.insert(recordings).values({
    fileName: "call.wav", filePath: "call.wav", status: "transcribed", transcript: "Hello", progress: "Ready",
  }).returning();
  const poll = (id: number) => GET(new Request(`http://localhost/api/recordings/${id}`), { params: Promise.resolve({ id: String(id) }) });
  const execute = t.mock.method(db.$client, "execute");
  for (const analysis of [null, "", "{}"]) {
    await db.update(recordings).set({ analysis }).where(eq(recordings.id, rec.id));
    const response = await poll(rec.id);
    assert.deepEqual(await response.json(), {
      id: rec.id, status: "transcribed", progress: "Ready", error: null, pending: !analysis,
    });
    const result = await execute.mock.calls.at(-1)?.result;
    assert.ok(result && !result.columns.includes("transcript") && !result.columns.includes("analysis"));
  }
  assert.equal((await poll(-1)).status, 404);
});
