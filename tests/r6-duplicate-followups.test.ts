import "./setup";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import SequencesPage from "@/app/sequences/page";
import { db } from "@/db";
import { activities, contacts, sequenceEnrollments, sequences } from "@/db/schema";
import { writeConfig } from "@/lib/config";
import { runSequencesNow, stopEnrollment } from "@/lib/sequence-actions";
import { runSequences } from "@/lib/sequences";

async function dueFollowUp(t: TestContext, reply: (attempt: number) => Response | Promise<Response>, steps = 1) {
  writeConfig({
    googleClientId: "test",
    googleClientSecret: "test",
    google: { accessToken: "test", refreshToken: "test", expiresAt: Date.now() + 3_600_000 },
  });
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    requests.push(new URL(url).pathname);
    return reply(requests.length);
  });
  const [contact] = await db.insert(contacts).values({ firstName: "Lee", email: "lee@example.com" }).returning();
  const [seq] = await db.insert(sequences).values({
    name: "Follow up",
    steps: JSON.stringify(Array.from({ length: steps }, () => ({ days: 1, subject: "Hello", body: "Hi Lee" }))),
  }).returning();
  const [row] = await db.insert(sequenceEnrollments).values({
    sequenceId: seq.id, contactId: contact.id, nextAt: new Date(0), startedAt: new Date(0),
  }).returning();
  const enrollment = async () => {
    const [current] = await db.select().from(sequenceEnrollments).where(eq(sequenceEnrollments.id, row.id));
    return current;
  };
  return { requests, enrollment, row };
}

test("the timer and Send due now share one run and advance only once", async (t) => {
  t.mock.method(Date.prototype, "getDay", () => 1);
  t.mock.method(Date.prototype, "getHours", () => 10);
  const { requests, enrollment, row } = await dueFollowUp(t, () => Response.json({ id: "first" }), 2);
  const timer = runSequences();
  const manual = runSequencesNow();
  const joined = runSequences(true);
  const [result] = await Promise.all([timer, manual, joined]);
  assert.equal(joined, timer);
  assert.equal(result.sent, 1);
  assert.deepEqual(requests, ["/gmail/v1/users/me/messages/send"]);
  const current = await enrollment();
  assert.equal(current.step, 1);
  assert.equal(current.status, "active");
  assert.equal(current.lastError, null);
  assert.ok(current.nextAt && current.nextAt > new Date());
  assert.equal((await db.select().from(activities).where(eq(activities.contactId, row.contactId))).length, 1);
});

test("a failed claim sends nothing and releases the run for a later attempt", async (t) => {
  const { requests, enrollment } = await dueFollowUp(t, () => Response.json({ id: "later" }));
  await db.$client.execute(`CREATE TRIGGER fail_claim BEFORE UPDATE ON sequence_enrollments
    BEGIN SELECT RAISE(ABORT, 'failed claim'); END`);
  try {
    await assert.rejects(runSequences(true), /update .sequence_enrollments.|failed claim/i);
  } finally {
    await db.$client.execute("DROP TRIGGER fail_claim");
  }
  assert.equal(requests.length, 0);
  assert.equal((await enrollment()).status, "active");
  assert.equal((await runSequences(true)).sent, 1);
  assert.equal(requests.length, 1);
});

for (const write of ["INSERT ON activities", "UPDATE OF step ON sequence_enrollments"]) {
  test(`Gmail acceptance survives a failed ${write} without a resend`, async (t) => {
    const { requests, enrollment } = await dueFollowUp(t, async () => {
      const claimed = await enrollment();
      assert.equal(claimed.status, "error");
      assert.match(claimed.lastError!, /Check Gmail Sent/);
      return Response.json({ id: "accepted" });
    });
    await db.$client.execute(`CREATE TRIGGER fail_record BEFORE ${write}
      BEGIN SELECT RAISE(ABORT, 'failed to save send'); END`);
    try {
      assert.equal((await runSequences(true)).errors, 1);
    } finally {
      await db.$client.execute("DROP TRIGGER fail_record");
    }
    const current = await enrollment();
    assert.equal(current.status, "error");
    assert.equal(current.step, 0);
    assert.match(current.lastError!, /Gmail accepted/);
    assert.equal((await runSequences(true)).sent, 0);
    assert.equal(requests.length, 1);
    assert.deepEqual(await enrollment(), current);
  });
}

test("a lost Gmail response stays visible for review outside the newest 500 enrollments", async (t) => {
  const { requests, enrollment, row } = await dueFollowUp(t, () => { throw new Error("Connection lost"); });
  await runSequencesNow();
  await runSequencesNow();
  assert.equal(requests.length, 1);
  const current = await enrollment();
  assert.equal(current.status, "error");
  assert.equal(current.step, 0);
  assert.match(current.lastError!, /Check Gmail Sent.*Connection lost/);

  const newer = await db.insert(contacts).values(Array.from({ length: 500 }, () => ({ firstName: "Other" }))).returning({ id: contacts.id });
  await db.insert(sequenceEnrollments).values(newer.map(({ id }) => ({ sequenceId: row.sequenceId, contactId: id })));
  const html = renderToStaticMarkup(await SequencesPage());
  const review = html.split("</li>").find((item) => item.includes(current.lastError!));
  assert.match(review ?? "", />Stop<\/button>/);
  await stopEnrollment(row.id);
  const stopped = await enrollment();
  assert.equal(stopped.status, "stopped");
  assert.ok(stopped.endedAt);
  assert.equal((await runSequences(true)).sent, 0);
  assert.equal(requests.length, 1);
});

test("offline runs leave the same step due until Gmail is reachable", async (t) => {
  const codes = ["ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "ECONNREFUSED"];
  const { requests, enrollment } = await dueFollowUp(t, (attempt) => {
    const code = codes[attempt - 1];
    if (code) throw new TypeError("fetch failed", { cause: { code } });
    return Response.json({ id: "online" });
  });
  for (const code of codes) {
    assert.equal((await runSequences(true)).errors, 1, code);
    const current = await enrollment();
    assert.equal(current.status, "active");
    assert.equal(current.step, 0);
    assert.equal(current.nextAt?.getTime(), 0);
  }
  assert.equal((await runSequences(true)).sent, 1);
  assert.equal(requests.length, codes.length + 1);
  assert.equal((await enrollment()).status, "finished");
});

test("a failed token refresh retries without having sent to Gmail", async (t) => {
  const { requests, enrollment } = await dueFollowUp(t, (attempt) => {
    if (attempt === 1) return new Response("Unavailable", { status: 503 });
    if (attempt === 2) return Response.json({ access_token: "fresh", expires_in: 3600 });
    return Response.json({ id: "refreshed" });
  });
  writeConfig({ google: { accessToken: "old", refreshToken: "test", expiresAt: 0 } });
  assert.equal((await runSequences(true)).errors, 1);
  assert.deepEqual(requests, ["/token"]);
  assert.equal((await enrollment()).status, "active");
  assert.equal((await runSequences(true)).sent, 1);
  assert.deepEqual(requests, ["/token", "/token", "/gmail/v1/users/me/messages/send"]);
});

for (const failure of ["ETIMEDOUT", "ECONNRESET", "503"]) {
  test(`a Gmail send failure (${failure}) stays unconfirmed without a resend`, async (t) => {
    const { requests, enrollment } = await dueFollowUp(t, () => {
      if (failure === "503") return new Response("Unavailable", { status: 503 });
      throw new TypeError("fetch failed", { cause: { code: failure } });
    });
    assert.equal((await runSequences(true)).errors, 1);
    const current = await enrollment();
    assert.equal(current.status, "error");
    assert.match(current.lastError!, /Send unconfirmed/);
    assert.equal((await runSequences(true)).sent, 0);
    assert.equal(requests.length, 1);
  });
}

test("a definite Gmail rejection allows a later retry of the same step", async (t) => {
  const { requests, enrollment } = await dueFollowUp(t, (attempt) =>
    attempt === 1 ? new Response("Rate limited", { status: 429 }) : Response.json({ id: "retry" }),
  );
  assert.equal((await runSequences(true)).errors, 1);
  const pending = await enrollment();
  assert.equal(pending.status, "active");
  assert.equal(pending.step, 0);
  assert.match(pending.lastError!, /Google 429/);
  assert.equal((await runSequences(true)).sent, 1);
  assert.equal(requests.length, 2);
  const finished = await enrollment();
  assert.equal(finished.status, "finished");
  assert.equal(finished.step, 1);
  assert.equal(finished.lastError, null);
});
