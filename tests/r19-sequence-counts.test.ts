import "./setup";
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import SequencesPage from "@/app/sequences/page";
import { db } from "@/db";
import { contacts, sequenceEnrollments, sequences } from "@/db/schema";

test("sequences without enrollments show zero counts", async () => {
  await db.insert(sequences).values({ name: "Empty" });

  const html = renderToStaticMarkup(await SequencesPage());
  assert.ok(html.includes("Sequence: Empty (0 active)"));
  assert.ok(html.includes("0 active · 0 replied · 0 finished · 0 stopped"));
});

test("sequence totals include enrollments outside the latest 500 shown", async () => {
  const [older, recent] = await db.insert(sequences).values([{ name: "Older" }, { name: "Recent" }]).returning();
  const statuses = ["active", "active", "replied", "finished", "stopped", "error"] as const;
  const people = await db.insert(contacts).values(
    statuses.map((status) => ({ firstName: `Older-${status}` })),
  ).returning({ id: contacts.id });
  await db.insert(sequenceEnrollments).values(
    people.map(({ id }, i) => ({ sequenceId: older.id, contactId: id, status: statuses[i], startedAt: new Date(0) })),
  );

  const latest = await db.insert(contacts).values(
    Array.from({ length: 500 }, (_, i) => ({ firstName: `Recent-${i}` })),
  ).returning({ id: contacts.id });
  await db.insert(sequenceEnrollments).values(
    latest.map(({ id }) => ({ sequenceId: recent.id, contactId: id, startedAt: new Date(1000) })),
  );

  const html = renderToStaticMarkup(await SequencesPage());
  assert.ok(html.includes("Sequence: Older (2 active)"));
  assert.ok(html.includes("2 active · 1 replied · 1 finished · 2 stopped"));
  assert.ok(html.includes("Sequence: Recent (500 active)"));
  assert.ok(html.includes("500 active · 0 replied · 0 finished · 0 stopped"));
  assert.equal(html.match(/Recent-/g)?.length, 500);
  assert.ok(!html.includes("Older-"));
});
