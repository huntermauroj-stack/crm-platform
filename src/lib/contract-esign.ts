import "server-only";
import fs from "node:fs";
import path from "node:path";
import { and, eq, isNotNull } from "drizzle-orm";
import { db, DATA_DIR } from "@/db";
import { contracts, type Contract } from "@/db/schema";
import { finalizeSigned } from "./contract-sign";

/** Where Rapport keeps the signed copy it downloads from Drive. */
export function signedCopyPath(id: number) {
  return path.join(DATA_DIR, "contracts", `contract-${id}-signed.pdf`);
}

async function loadSignatureCheck() {
  const { driveDownload, driveFilesIn, googleAccount } = await import("./google");
  if (!googleAccount()) return null;
  const known = new Set<string>();
  const pendingByFolder = new Map<string, number>();
  const rows = await db
    .select({
      original: contracts.driveFileId, signed: contracts.signedFileId, folder: contracts.driveFolderId,
      status: contracts.status, method: contracts.signMethod,
    })
    .from(contracts);
  for (const { original, signed, folder, status, method } of rows) {
    if (original) known.add(original);
    if (signed) known.add(signed);
    // Even a pending contract missing its original ID counts against the single-file fallback.
    if (folder && status === "sent" && method === "google_esign") pendingByFolder.set(folder, (pendingByFolder.get(folder) ?? 0) + 1);
  }
  const folders = new Map<string, ReturnType<typeof driveFilesIn>>();
  return { known, pendingByFolder, folders, driveFilesIn, driveDownload };
}

export async function checkGoogleSignature(id: number): Promise<{ signed: boolean; error?: string }> {
  const c = await db.query.contracts.findFirst({ where: eq(contracts.id, id) });
  return c ? checkContract(c) : { signed: false };
}

/**
 * Google eSignature has no API, but when everyone signs it saves the signed PDF in the same Drive folder as the original.
 * So: look in that folder for a new PDF named like ours, download it, and mark the contract signed.
 */
async function checkContract(c: Contract, batch?: Awaited<ReturnType<typeof loadSignatureCheck>>) {
  if (c.status !== "sent" || c.signMethod !== "google_esign" || !c.driveFolderId || !c.driveFileId) return { signed: c.status === "signed" };
  const { id, driveFolderId } = c;
  try {
    const check = batch ?? (await loadSignatureCheck());
    if (!check) return { signed: false };
    const { known, pendingByFolder, folders, driveFilesIn, driveDownload } = check;
    // Cache the promise so a failed listing is only attempted once per check too.
    let listing = folders.get(driveFolderId);
    if (!listing) {
      listing = driveFilesIn(driveFolderId);
      folders.set(driveFolderId, listing);
    }
    const files = await listing;
    const original = files.find((f) => f.id === c.driveFileId);
    const base = (original?.name ?? "").replace(/\.pdf$/i, "").toLowerCase();
    const sentAt = c.sentAt?.getTime() ?? 0;
    const fresh = files.filter((f) => !known.has(f.id) && new Date(f.createdTime).getTime() > sentAt);
    const pendingHere = pendingByFolder.get(driveFolderId) ?? 0;
    const signed =
      fresh.find((f) => base && f.name.toLowerCase().includes(base.slice(0, 40))) ?? (fresh.length === 1 && pendingHere === 1 ? fresh[0] : undefined);
    if (!signed) return { signed: false };
    const pdf = await driveDownload(signed.id);
    fs.mkdirSync(path.dirname(signedCopyPath(id)), { recursive: true });
    fs.writeFileSync(signedCopyPath(id), pdf);
    await finalizeSigned(c, {
      signedAt: new Date(signed.createdTime), makeClient: true, addBilling: true, via: "Google eSignature", signedFileId: signed.id,
      // The file is claimed as soon as the contract is saved, even if a follow-up fails.
      onSigned() {
        known.add(signed.id);
        pendingByFolder.set(driveFolderId, pendingHere - 1);
      },
    });
    return { signed: true };
  } catch (e) {
    return { signed: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Checks every contract that's out for Google eSignature. Quiet on errors. */
export async function checkAllGoogleSignatures() {
  const pending = await db
    .select()
    .from(contracts)
    .where(and(eq(contracts.status, "sent"), eq(contracts.signMethod, "google_esign"), isNotNull(contracts.driveFileId)));
  if (!pending.length) return 0;
  const batch = await loadSignatureCheck().catch(() => null);
  if (!batch) return 0;
  let signed = 0;
  for (const p of pending) if ((await checkContract(p, batch)).signed) signed++;
  return signed;
}
