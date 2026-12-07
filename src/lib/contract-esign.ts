import "server-only";
import fs from "node:fs";
import path from "node:path";
import { and, eq, isNotNull } from "drizzle-orm";
import { db, DATA_DIR } from "@/db";
import { contracts } from "@/db/schema";
import { finalizeSigned } from "./contract-sign";

/** Where Rapport keeps the signed copy it downloads from Drive. */
export function signedCopyPath(id: number) {
  return path.join(DATA_DIR, "contracts", `contract-${id}-signed.pdf`);
}

/**
 * Google eSignature has no API, but when everyone signs it saves the signed PDF in the same Drive folder as the original.
 * So: look in that folder for a new PDF named like ours, download it, and mark the contract signed.
 */
export async function checkGoogleSignature(id: number): Promise<{ signed: boolean; error?: string }> {
  const c = await db.query.contracts.findFirst({ where: eq(contracts.id, id) });
  if (!c || c.status !== "sent" || c.signMethod !== "google_esign" || !c.driveFolderId || !c.driveFileId) return { signed: c?.status === "signed" };
  try {
    const { driveDownload, driveFilesIn, googleAccount } = await import("./google");
    if (!googleAccount()) return { signed: false };
    const files = await driveFilesIn(c.driveFolderId);
    const original = files.find((f) => f.id === c.driveFileId);
    const base = (original?.name ?? "").replace(/\.pdf$/i, "").toLowerCase();
    const sentAt = c.sentAt?.getTime() ?? 0;
    // PDFs already tied to a contract (originals Rapport uploaded, signed copies already claimed) are never the answer.
    const known = new Set(
      (await db.select({ a: contracts.driveFileId, b: contracts.signedFileId }).from(contracts)).flatMap((r) => [r.a, r.b]).filter(Boolean) as string[],
    );
    const fresh = files.filter((f) => !known.has(f.id) && new Date(f.createdTime).getTime() > sentAt);
    const pendingHere = (
      await db
        .select({ id: contracts.id })
        .from(contracts)
        .where(and(eq(contracts.status, "sent"), eq(contracts.signMethod, "google_esign"), eq(contracts.driveFolderId, c.driveFolderId)))
    ).length;
    const signed =
      fresh.find((f) => base && f.name.toLowerCase().includes(base.slice(0, 40))) ?? (fresh.length === 1 && pendingHere === 1 ? fresh[0] : undefined);
    if (!signed) return { signed: false };
    const pdf = await driveDownload(signed.id);
    fs.mkdirSync(path.dirname(signedCopyPath(id)), { recursive: true });
    fs.writeFileSync(signedCopyPath(id), pdf);
    await finalizeSigned(c, { signedAt: new Date(signed.createdTime), makeClient: true, addBilling: true, via: "Google eSignature", signedFileId: signed.id });
    return { signed: true };
  } catch (e) {
    return { signed: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Checks every contract that's out for Google eSignature. Quiet on errors. */
export async function checkAllGoogleSignatures() {
  const pending = await db
    .select({ id: contracts.id })
    .from(contracts)
    .where(and(eq(contracts.status, "sent"), eq(contracts.signMethod, "google_esign"), isNotNull(contracts.driveFileId)));
  let signed = 0;
  for (const p of pending) if ((await checkGoogleSignature(p.id)).signed) signed++;
  return signed;
}
