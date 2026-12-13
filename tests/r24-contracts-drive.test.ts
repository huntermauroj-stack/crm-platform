import "./setup";
import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";
import { db } from "@/db";
import { contracts, subscriptions } from "@/db/schema";
import { writeConfig } from "@/lib/config";
import { checkAllGoogleSignatures, checkGoogleSignature } from "@/lib/contract-esign";

const sentAt = new Date("2026-01-01T00:00:00Z");
const pending = { title: "Agreement", body: "", status: "sent", signMethod: "google_esign", sentAt, driveFolderId: "shared" } as const;

beforeEach(async () => {
  await db.delete(contracts);
  writeConfig({
    googleClientId: "test", googleClientSecret: "test",
    google: { accessToken: "test", refreshToken: "test", expiresAt: Date.now() + 3600000 },
  });
});

function pdf(id: string, name: string, createdTime = "2026-01-02T00:00:00Z") {
  return { id, name, createdTime, mimeType: "application/pdf" };
}

function mockDrive(t: TestContext, folders: Record<string, ReturnType<typeof pdf>[]>) {
  const listed: string[] = [];
  const downloaded: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    const url = new URL(String(input));
    if (url.searchParams.get("alt") === "media") {
      downloaded.push(url.pathname.split("/").pop()!);
      return new Response("signed copy");
    }
    const folder = url.searchParams.get("q")?.split("'")[1] ?? "";
    listed.push(folder);
    return folders[folder] ? Response.json({ files: folders[folder] }) : new Response("unavailable", { status: 503 });
  });
  return { listed, downloaded };
}

test("a shared listing excludes known PDFs and matches each agreement to its own copy", async (t) => {
  await db.insert(contracts).values([
    { ...pending, driveFileId: "a" },
    { ...pending, driveFileId: "b" },
    { ...pending, status: "signed", driveFileId: "old", signedFileId: "claimed" },
  ]);
  const { listed, downloaded } = mockDrive(t, {
    shared: [
      pdf("a", "Agreement.pdf"), pdf("b", "Renewal.pdf"),
      pdf("old", "Agreement.pdf"), pdf("claimed", "Signed Agreement.pdf"),
      pdf("early", "Signed Agreement.pdf", sentAt.toISOString()),
      pdf("first", "SIGNED AGREEMENT.pdf"), pdf("second", "Signed Renewal.pdf"),
    ],
  });

  assert.equal(await checkAllGoogleSignatures(), 2);
  assert.deepEqual(listed, ["shared"]);
  assert.deepEqual(downloaded, ["first", "second"]);
  const rows = await db.select().from(contracts).orderBy(contracts.id);
  assert.deepEqual(rows.map((c) => c.signedFileId), ["first", "second", "claimed"]);
});

test("one listing per folder per check, including failures, with fixed database reads", async (t) => {
  const [failed] = await db.insert(contracts).values([
    { ...pending, driveFolderId: "offline", driveFileId: "a" },
    { ...pending, driveFileId: "b" },
    { ...pending, driveFolderId: "offline", driveFileId: "c" },
    { ...pending, driveFileId: "d" },
  ]).returning();
  const { listed, downloaded } = mockDrive(t, { shared: [pdf("other", "Unrelated.pdf")] });
  const execute = t.mock.method(db.$client, "execute");

  assert.equal(await checkAllGoogleSignatures(), 0);
  assert.equal(execute.mock.callCount(), 2);
  assert.equal(await checkAllGoogleSignatures(), 0);
  assert.deepEqual(listed, ["offline", "shared", "offline", "shared"]);
  assert.deepEqual(downloaded, []);
  assert.match((await checkGoogleSignature(failed.id)).error ?? "", /503/);
});

test("a missing original stays pending while a matching copy in a separate folder is signed", async (t) => {
  await db.insert(contracts).values([
    { ...pending, driveFileId: "a" },
    { ...pending, driveFileId: null },
    { ...pending, driveFileId: "b", driveFolderId: "separate" },
  ]);
  const { downloaded } = mockDrive(t, {
    shared: [pdf("ambiguous", "Renamed.pdf")],
    separate: [pdf("b", "Agreement.pdf"), pdf("only", "Signed Agreement.pdf")],
  });

  assert.equal(await checkAllGoogleSignatures(), 1);
  assert.deepEqual(downloaded, ["only"]);
});

test("a billing failure after saving a signature does not release the PDF for another contract", async (t) => {
  await db.insert(contracts).values([{ ...pending, driveFileId: "a" }, { ...pending, driveFileId: "b" }]);
  const { downloaded } = mockDrive(t, {
    shared: [pdf("a", "Agreement.pdf"), pdf("b", "Renewal.pdf"), pdf("copy", "Signed Agreement.pdf")],
  });
  const insert = db.insert.bind(db);
  t.mock.method(db, "insert", (table: Parameters<typeof db.insert>[0]) => {
    if (table === subscriptions) throw new Error("Billing unavailable");
    return insert(table);
  });

  assert.equal(await checkAllGoogleSignatures(), 0);
  assert.deepEqual(downloaded, ["copy"]);
  const rows = await db.select().from(contracts);
  assert.equal(rows.filter((c) => c.signedFileId === "copy").length, 1);
});
