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
  const rows = await db
    .select({
      original: contracts.driveFileId, signed: contracts.signedFileId, folder: contracts.driveFolderId,
      status: contracts.status, method: contracts.signMethod,
    })
    .from(contracts);
  for (const { original, signed } of rows) {
    if (original) known.add(original);
    if (signed) known.add(signed);
  }
  const pending = rows.filter((r) => r.status === "sent" && r.method === "google_esign");
  const folders = new Map<string, ReturnType<typeof driveFilesIn>>();
  return { known, pending, folders, driveFilesIn, driveDownload };
}

export async function checkGoogleSignature(id: number): Promise<{ signed: boolean; error?: string }> {
  const c = await db.query.contracts.findFirst({ where: eq(contracts.id, id) });
  return c ? checkContract(c) : { signed: false };
}

function pdfStem(name: string) {
  return name.replace(/\.pdf$/i, "").toLowerCase();
}

// Require the entire agreement name. Google lets the sender edit the title, so leave other titles for manual review.
function copyKind(name: string, base: string) {
  if (name === `signed ${base}` || name === `${base} (signed)` || name === `${base} - signed`) return "signed";
  // US request titles look like "Agreement.pdf - 6/18/25, 9:03 AM", sometimes with a final .pdf.
  const timestamp = /^(?:\.pdf)? - \d{1,2}\/\d{1,2}\/\d{2}(?:\d{2})?, \d{1,2}:\d{2}\s[ap]m$/;
  if (name.startsWith(base) && timestamp.test(name.slice(base.length))) return "request";
}

async function checkContract(c: Contract, batch?: Awaited<ReturnType<typeof loadSignatureCheck>>) {
  if (c.status !== "sent" || c.signMethod !== "google_esign" || !c.driveFolderId || !c.driveFileId) return { signed: c.status === "signed" };
  const { id, driveFolderId } = c;
  try {
    const check = batch ?? (await loadSignatureCheck());
    if (!check) return { signed: false };
    const { known, pending, folders, driveFilesIn, driveDownload } = check;
    // Cache the promise so a failed listing is only attempted once per check too.
    let listing = folders.get(driveFolderId);
    if (!listing) {
      listing = driveFilesIn(driveFolderId);
      folders.set(driveFolderId, listing);
    }
    const files = await listing;
    const names = new Map(files.map((f) => [f.id, pdfStem(f.name)]));
    const base = names.get(c.driveFileId);
    const sentAt = c.sentAt?.getTime();
    if (!base?.trim() || sentAt === undefined) return { signed: false };
    const matches = files.filter((f) =>
      !known.has(f.id) && new Date(f.createdTime).getTime() > sentAt && copyKind(pdfStem(f.name), base),
    );
    if (matches.length !== 1) return { signed: false };
    const [signed] = matches;
    const name = pdfStem(signed.name);
    // Check both directions, even when the user checks just one contract.
    const owners = pending.filter((p) => {
      const other = p.folder === driveFolderId && p.original && names.get(p.original);
      return other && copyKind(name, other);
    });
    if (owners.length !== 1 || owners[0].original !== c.driveFileId) return { signed: false };
    const pdf = await driveDownload(signed.id);
    // Drive also creates a PDF at request time. A populated signature byte range is a heuristic for completion.
    if (copyKind(name, base) === "request") {
      const byteRange = /\/ByteRange\s*\[\s*0\s+[1-9]\d*\s+[1-9]\d*\s+[1-9]\d*\s*\]/;
      if (!byteRange.test(pdf.toString("latin1"))) return { signed: false };
    }
    fs.mkdirSync(path.dirname(signedCopyPath(id)), { recursive: true });
    fs.writeFileSync(signedCopyPath(id), pdf);
    await finalizeSigned(c, {
      signedAt: new Date(signed.createdTime), makeClient: true, addBilling: true, via: "Google eSignature", signedFileId: signed.id,
      // The file is claimed as soon as the contract is saved, even if a follow-up fails.
      onSigned() {
        known.add(signed.id);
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
