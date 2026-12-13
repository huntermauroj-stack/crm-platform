import "./setup";
import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";
import { db } from "@/db";
import { contacts, contracts, subscriptions } from "@/db/schema";
import { writeConfig } from "@/lib/config";
import { checkAllGoogleSignatures, checkGoogleSignature } from "@/lib/contract-esign";

const pending = {
  title: "Agreement", body: "", status: "sent", signMethod: "google_esign",
  sentAt: new Date("2026-01-01T00:00:00Z"), driveFolderId: "shared", driveFileId: "a",
} as const;
const base = "Mauro-Web-AI-Service-Agreement-North-Shore";
const request = `${base}.pdf - 1/1/26, 9:03 AM`;

beforeEach(async () => {
  await db.delete(subscriptions);
  await db.delete(contracts);
  await db.delete(contacts);
  writeConfig({
    googleClientId: "test", googleClientSecret: "test",
    google: { accessToken: "test", refreshToken: "test", expiresAt: Date.now() + 3600000 },
  });
});

function mockDrive(t: TestContext, names: Record<string, string>, content = "%PDF-1.7\n/ByteRange [0 100 500 80]") {
  const files = Object.entries(names).map(([id, name]) => ({ id, name, mimeType: "application/pdf", createdTime: "2026-01-02T00:00:00Z" }));
  const downloaded: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    const url = new URL(String(input));
    if (url.searchParams.get("alt") !== "media") return Response.json({ files });
    downloaded.push(url.pathname.split("/").pop()!);
    return new Response(content);
  });
  return downloaded;
}

test("a lone unrelated PDF cannot sign a contract, convert a prospect or start billing", async (t) => {
  const [contact] = await db.insert(contacts).values({ firstName: "Sam" }).returning();
  const [c] = await db.insert(contracts).values({ ...pending, contactId: contact.id }).returning();
  const downloads = mockDrive(t, { a: `${base}.pdf`, unrelated: "Invoice.pdf" });

  assert.deepEqual(await checkGoogleSignature(c.id), { signed: false });
  assert.deepEqual(downloads, []);
  assert.equal((await db.query.contracts.findFirst())?.status, "sent");
  assert.equal((await db.query.contacts.findFirst())?.status, "prospect");
  assert.equal(await db.query.subscriptions.findFirst(), undefined);
});

test("a company name that extends the whole original name is not a match", async (t) => {
  await db.insert(contracts).values(pending);
  const downloads = mockDrive(t, { a: `${base}.pdf`, other: `Signed ${base}-Electric.pdf` });
  assert.equal(await checkAllGoogleSignatures(), 0);
  assert.deepEqual(downloads, []);
});

test("only the right company signs when pending filenames share the first 40 characters", async (t) => {
  await db.insert(contracts).values([pending, { ...pending, driveFileId: "b" }]);
  const downloads = mockDrive(t, {
    a: `${base}-Plumbing.pdf`, b: `${base}-Electric.pdf`, copy: `Signed ${base}-Electric.pdf`, unrelated: "Invoice.pdf",
  });
  assert.equal(await checkAllGoogleSignatures(), 1);
  assert.deepEqual(downloads, ["copy"]);
  const rows = await db.select().from(contracts).orderBy(contracts.id);
  assert.deepEqual(rows.map((c) => [c.status, c.signedFileId]), [["sent", null], ["signed", "copy"]]);
});

test("a copy matching two pending originals stays unclaimed even on an individual check", async (t) => {
  const [c] = await db.insert(contracts).values([pending, { ...pending, driveFileId: "b" }]).returning();
  const downloads = mockDrive(t, { a: `${base}.pdf`, b: `${base}.pdf`, copy: `Signed ${base}.pdf` });
  assert.deepEqual(await checkGoogleSignature(c.id), { signed: false });
  assert.equal(await checkAllGoogleSignatures(), 0);
  assert.deepEqual(downloads, []);
});

test("two plausible copies stay pending instead of picking the first", async (t) => {
  await db.insert(contracts).values(pending);
  const downloads = mockDrive(t, { a: `${base}.pdf`, first: request, second: request });
  assert.equal(await checkAllGoogleSignatures(), 0);
  assert.deepEqual(downloads, []);
});

test("a timestamped request without a PDF signature stays pending", async (t) => {
  const [c] = await db.insert(contracts).values(pending).returning();
  mockDrive(t, { a: `${base}.pdf`, copy: request }, "%PDF-1.7\n/ByteRange [0 0 0 0]");
  assert.deepEqual(await checkGoogleSignature(c.id), { signed: false });
  assert.equal((await db.query.contracts.findFirst())?.status, "sent");
});

test("a completed Google copy keeps the full original PDF name and request timestamp", async (t) => {
  const [c] = await db.insert(contracts).values(pending).returning();
  const downloads = mockDrive(t, { a: `${base}.pdf`, copy: request });
  assert.deepEqual(await checkGoogleSignature(c.id), { signed: true });
  assert.deepEqual(downloads, ["copy"]);
  assert.equal((await db.query.contracts.findFirst())?.signedFileId, "copy");
  assert.ok(await db.query.subscriptions.findFirst());
});
