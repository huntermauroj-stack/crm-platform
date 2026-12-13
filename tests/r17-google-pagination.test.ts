import "./setup";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { contacts, tasks } from "@/db/schema";
import { readConfig, writeConfig } from "@/lib/config";
import { syncFormSubmissions } from "@/lib/form-intake";
import { syncGoogle } from "@/lib/google-sync";

function mockGoogle(t: TestContext, reply: (url: URL) => unknown) {
  writeConfig({
    googleClientId: "test",
    googleClientSecret: "test",
    google: { accessToken: "test", refreshToken: "test", expiresAt: Date.now() + 3_600_000 },
    googleLastSync: undefined,
  });
  t.mock.method(globalThis, "fetch", async (url: string) => Response.json(reply(new URL(url))));
}

test("form intake follows encoded tokens, skips tests and imports each submission once", async (t) => {
  const tokens: (string | null)[] = [];
  const token = "next+/=&";
  let downloads = 0;
  mockGoogle(t, ({ pathname, searchParams: p }) => {
    if (pathname.endsWith("/messages")) {
      assert.match(p.get("q")!, /from:submissions@formsubmit.co .*newer_than:14d/);
      assert.equal(p.get("maxResults"), "50");
      tokens.push(p.get("pageToken"));
      return p.has("pageToken")
        ? { messages: [{ id: "first" }, { id: "second" }, { id: "test" }] }
        : { messages: [{ id: "first" }], nextPageToken: token };
    }
    downloads++;
    const html = "<strong>Email</strong><pre>forms@example.com</pre>";
    const headers = [{ name: "Subject", value: pathname.endsWith("/test") ? "TEST" : "Request" }];
    return { payload: { headers, mimeType: "text/html", body: { data: Buffer.from(html).toString("base64url") } } };
  });

  assert.equal(await syncFormSubmissions(14), 2);
  assert.equal(await syncFormSubmissions(14), 0);
  assert.deepEqual(tokens, [null, token, null, token]);
  assert.equal(downloads, 4);
  const [lead] = await db.select().from(contacts).where(eq(contacts.email, "forms@example.com"));
  assert.equal((await db.select().from(tasks).where(eq(tasks.contactId, lead.id))).length, 2);
});

test("partial failures keep successful counts and retry only unfinished form and label pages", async (t) => {
  const email = "pages@example.com";
  const [contact] = await db.insert(contacts).values({ firstName: "Lee", email }).returning();
  const calls: string[] = [];
  let fail = true;
  mockGoogle(t, ({ pathname, searchParams: p }) => {
    const token = p.get("pageToken");
    const q = p.get("q") ?? "";
    if (pathname.endsWith("/events")) {
      calls.push("calendar");
      assert.equal(p.get("orderBy"), "startTime");
      if (!token) return { nextPageToken: "events" };
      assert.equal(token, "events");
      return { items: [{ id: "visit", start: { dateTime: new Date(Date.now() + 86_400_000).toISOString() }, attendees: [{ email }] }] };
    }
    if (!pathname.endsWith("/messages")) {
      calls.push("detail");
      return { payload: { headers: [{ name: "From", value: email }] } };
    }
    if (q.includes("formsubmit.co") || q.includes("label:pre-launch-booked")) {
      const name = q.includes("formsubmit.co") ? "forms" : "booked";
      calls.push(token ?? name);
      if (!token) return { nextPageToken: name + "-2" };
      if (fail) throw new Error("offline");
      return name === "forms" ? {} : { messages: [{ id: "booking" }] };
    }
    if (q.includes("label:")) {
      calls.push("other label");
      return {};
    }
    calls.push("gmail");
    return { messages: [{ id: "mail" }] };
  });
  const at = Date.now() - 86_400_000;
  writeConfig({ googleLastSync: { at, emails: 0, meetings: 0 } });
  const first = syncGoogle();
  assert.equal(syncGoogle(), first);
  await assert.rejects(first, /Forms: offline.*Labels: offline/);
  const partial = readConfig().googleLastSync!;
  assert.equal(partial.at, at);
  assert.match(partial.error!, /Forms: offline.*Labels: offline/);
  assert.equal(partial.emails, 1);
  assert.equal(partial.meetings, 1);
  assert.equal(calls.filter((c) => c === "calendar").length, 2);

  fail = false;
  calls.length = 0;
  assert.deepEqual(await syncGoogle(), { emails: 1, meetings: 1 });
  assert.deepEqual(calls, ["forms-2", "booked-2", "detail", ...Array(4).fill("other label")]);
  assert.equal(readConfig().googleLastSync?.error, undefined);
  const [updated] = await db.select().from(contacts).where(eq(contacts.id, contact.id));
  assert.equal(updated.status, "opportunity");
  assert.equal((await db.select().from(tasks).where(eq(tasks.contactId, contact.id))).length, 1);
});

test("empty form pages stop at the limit and resume from the saved token", async (t) => {
  const tokens: (string | null)[] = [];
  mockGoogle(t, ({ searchParams: p }) => {
    if (!p.get("q")?.includes("formsubmit.co")) return {};
    tokens.push(p.get("pageToken"));
    return tokens.length <= 5 ? { nextPageToken: String(tokens.length) } : {};
  });
  await assert.rejects(syncGoogle(), /Forms: Page limit/);
  assert.deepEqual(tokens, [null, "1", "2", "3", "4"]);
  await syncGoogle();
  assert.equal(tokens[5], "5");
  assert.equal(readConfig().googleLastSync?.parts, undefined);
});

test("a repeated token reports incomplete intake instead of looping or claiming success", async (t) => {
  let pages = 0;
  mockGoogle(t, () => {
    pages++;
    return { nextPageToken: "same" };
  });
  await assert.rejects(syncFormSubmissions(14), /repeated page token/);
  assert.equal(pages, 2);
});

test("Gmail catches up after days offline while healthy sources stay on schedule", async (t) => {
  await db.insert(contacts).values({ firstName: "Sam", email: "outage@example.com" });
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const searches: string[] = [];
  let forms = 0;
  mockGoogle(t, ({ searchParams: p }) => {
    const q = p.get("q") ?? "";
    if (q.includes("formsubmit.co")) forms++;
    if (q.startsWith("newer_than:")) {
      searches.push(q);
      if (searches.length === 1) throw new Error("unavailable");
    }
    return {};
  });
  writeConfig({ googleLastSync: { at: Date.now() - 60_000, emails: 0, meetings: 0 } });
  await assert.rejects(syncGoogle(), /Gmail: unavailable/);
  now += 5 * 86_400_000;
  writeConfig({ google: { ...readConfig().google!, expiresAt: now + 3_600_000 } });
  await syncGoogle();
  assert.match(searches[0], /^newer_than:2d /);
  assert.match(searches[1], /^newer_than:7d /);
  assert.equal(forms, 2);
});
