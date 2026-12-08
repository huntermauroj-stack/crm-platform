import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { contacts, contracts } from "@/db/schema";
import { deleteContract, duplicateContract, markContractSigned, setContractStatus } from "@/lib/contract-actions";
import { CONTRACT_STATUS_COLORS, CONTRACT_STATUS_LABELS, fieldLabel, missingFields, parseFields } from "@/lib/contract-defs";
import { DEFAULT_CONTRACT_TEXT } from "@/lib/contract-template-text";
import { PLAN_INFO } from "@/lib/billing-defs";
import { googleReady } from "@/lib/google-sync";
import { DRIVE_SCOPE, googleAccount, hasGoogleScope } from "@/lib/google";
import { checkGoogleSignature, signedCopyPath } from "@/lib/contract-esign";
import { CheckSignatureButton, GoogleESignButton } from "@/components/contracts/google-esign-button";
import fs from "node:fs";
import { Badge, Button, Card, Field, Input, PageHeader } from "@/components/ui";
import { ContractEditor } from "@/components/contracts/contract-editor";
import { SendContractForm } from "@/components/contracts/send-contract-form";
import { GoogleConnectButtons } from "@/components/google-connect";
import { date, dateTime, fullName, toDateInput } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/contracts/[id]">) {
  const c = await db.query.contracts.findFirst({ where: eq(contracts.id, Number((await params).id)) });
  return { title: c?.title ?? "Contract" };
}

/** Replies in the contract's Gmail thread from anyone but you, newest first. */
async function clientReplies(threadId: string | null) {
  if (!threadId || !googleReady()) return [];
  try {
    const { gmailThreadSnippets } = await import("@/lib/google");
    const me = (googleAccount()?.email ?? "").toLowerCase();
    return (await gmailThreadSnippets(threadId)).filter((m) => me && !m.from.toLowerCase().includes(me)).reverse();
  } catch {
    return [];
  }
}

export default async function ContractPage({ params }: PageProps<"/contracts/[id]">) {
  const id = Number((await params).id);
  let c = await db.query.contracts.findFirst({ where: eq(contracts.id, id) });
  if (!c) notFound();
  let driveError: string | undefined;
  if (c.status === "sent" && c.signMethod === "google_esign") {
    const r = await checkGoogleSignature(id);
    driveError = r.error;
    if (r.signed) c = (await db.query.contracts.findFirst({ where: eq(contracts.id, id) })) ?? c;
  }
  const hasSignedCopy = c.status === "signed" && fs.existsSync(signedCopyPath(c.id));
  const driveOk = hasGoogleScope(DRIVE_SCOPE);
  const viaGoogle = c.signMethod === "google_esign";
  const contact = c.contactId ? await db.query.contacts.findFirst({ where: eq(contacts.id, c.contactId) }) : null;
  const f = parseFields(c.fields);
  const missing = missingFields(c.body, f);
  const replies = c.status === "sent" ? await clientReplies(c.gmailThreadId) : [];
  const agreed = replies.find((r) => /\b(i agree|agreed|i accept|signed)\b/i.test(r.snippet));
  const gmail = googleReady();
  const first = (f.clientName || contact?.firstName || "").split(" ")[0];

  const message = [
    `Hi ${first || "there"},`,
    "",
    `Thanks again for choosing Mauro Web & AI. Attached is your Website Service Agreement for the ${PLAN_INFO[c.plan].label} plan.`,
    "",
    'To sign, just reply to this email with "I agree" and your full name. If you\'d rather, you can print it, sign it, and send me a photo. Either way works.',
    "",
    "Once it's signed I'll send your payment link and we'll get started on your site.",
    "",
    "Any questions, call or text me anytime.",
    "",
    "Best,",
    "Hunter Mauro",
    "Mauro Web & AI",
    "(704) 999-2668",
  ].join("\n");

  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-2 text-xs text-zinc-500">
        <Link href="/contracts" className="hover:text-accent-300">
          ← Contracts
        </Link>
      </div>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {f.clientBusiness || c.title}
            <Badge className={CONTRACT_STATUS_COLORS[c.status]}>{CONTRACT_STATUS_LABELS[c.status]}</Badge>
          </span>
        }
        subtitle={
          <>
            {PLAN_INFO[c.plan].label}
            {contact && (
              <>
                {" · "}
                <Link href={`/contacts/${contact.id}`} className="hover:text-accent-300">
                  {fullName(contact)}
                </Link>
              </>
            )}
            {c.sentAt && ` · sent ${dateTime(c.sentAt)} to ${c.sentTo}`}
            {c.signedAt && ` · signed ${date(c.signedAt)} by ${c.signedName}`}
          </>
        }
        actions={
          <>
            <a href={`/api/contracts/${c.id}/pdf`} download className="os-pill inline-flex items-center rounded-full bg-ink-900/60 px-4 py-2 text-sm text-zinc-100 ring-1 ring-inset ring-ink-600 hover:bg-ink-800">
              Download PDF <span className="ml-1.5 text-accent-400">↓</span>
            </a>
            <form action={duplicateContract.bind(null, c.id)}>
              <Button title="Start a new draft with the same details and wording">Duplicate</Button>
            </form>
          </>
        }
      />

      <div className="grid gap-6 2xl:grid-cols-[minmax(0,1fr)_340px]">
        <ContractEditor
          id={c.id}
          locked={c.status === "signed" || c.status === "void"}
          initial={{ title: c.title, plan: c.plan, fields: f, body: c.body }}
          meta={{ status: c.status, sentAt: c.sentAt?.toISOString() ?? null, signedAt: c.signedAt?.toISOString() ?? null, signedName: c.signedName }}
          defaultBody={DEFAULT_CONTRACT_TEXT}
        />

        <div className="space-y-4">
          {(c.status === "draft" || c.status === "sent") && (
            <Card title={c.status === "sent" ? "Send again" : "Send for signature"}>
              <div className="space-y-3 p-4">
                <div className="os-label text-zinc-300">Google eSignature (recommended)</div>
                {gmail && driveOk ? (
                  <GoogleESignButton
                    id={c.id}
                    again={c.status === "sent" && viaGoogle}
                    blocked={missing.length ? `Fill in first: ${missing.map(fieldLabel).join(", ")}. Save, then send.` : null}
                  />
                ) : gmail ? (
                  <div className="space-y-2 rounded-md bg-amber-500/10 p-3 ring-1 ring-amber-500/30">
                    <p className="text-xs text-amber-200">One-time step: reconnect Google so Rapport can put contracts in your Drive. Approve on the Google page, then click Refresh.</p>
                    <GoogleConnectButtons connected compact />
                  </div>
                ) : (
                  <p className="text-xs text-amber-300">
                    <Link href="/settings" className="underline">
                      Set up Google in Settings
                    </Link>{" "}
                    (Gmail and Google Calendar card) so Rapport can put contracts in your Drive.
                  </p>
                )}
                <ol className="list-decimal space-y-1 pl-4 text-xs text-zinc-400">
                  <li>Rapport saves the PDF to <span className="text-zinc-200">My Drive › Rapport Contracts</span> and opens it in your browser (signed in as hunter@maurowebai.com).</li>
                  <li>In Drive, click the <span className="text-zinc-200">eSignature</span> button at the top right (or Menu › eSignature), then Request signature.</li>
                  <li>
                    Add <span className="text-zinc-200">{f.clientEmail || "the client's email"}</span> as signer. Drop a Signature and a Date field on the client&apos;s lines (and yours if you like), then Send.
                  </li>
                  <li>When they sign, Google saves the signed PDF in that folder. Rapport picks it up, marks this signed, makes them a client and adds their plan to Billing.</li>
                </ol>
                {gmail && (
                  <details className="border-t border-ink-700 pt-3">
                    <summary className="cursor-pointer text-xs text-zinc-400 hover:text-zinc-200">Or email the PDF and ask them to reply &quot;I agree&quot;</summary>
                    <div className="-mx-4">
                      <SendContractForm
                        id={c.id}
                        to={c.sentTo ?? f.clientEmail ?? contact?.email ?? ""}
                        subject={`Your website service agreement – ${f.clientBusiness || "Mauro Web & AI"}`}
                        message={message}
                        blocked={missing.length ? `Fill in first: ${missing.map(fieldLabel).join(", ")}. Save, then send.` : null}
                        resend={c.status === "sent" && !viaGoogle}
                      />
                    </div>
                  </details>
                )}
              </div>
            </Card>
          )}

          {(c.status === "sent" || c.status === "draft") && (
            <Card title="Signature">
              <div className="space-y-3 p-4">
                {c.status === "sent" && viaGoogle && (
                  <div className="space-y-2 rounded-md bg-amber-500/10 p-3 text-xs text-amber-100 ring-1 ring-amber-500/30">
                    <div className="font-semibold">Out for Google eSignature since {dateTime(c.sentAt)}</div>
                    <div className="text-amber-200/70">Rapport checks your Drive folder every time you open Contracts. Google also emails you when it&apos;s signed.</div>
                    {driveError && <div className="text-rose-300">Couldn&apos;t check Drive: {driveError.split(". ")[0].slice(0, 160)}</div>}
                    <div className="flex flex-wrap items-center gap-3">
                      {c.driveFileId && (
                        <a href={`https://drive.google.com/file/d/${c.driveFileId}/view`} target="_blank" rel="noreferrer" className="text-accent-300 hover:underline">
                          Open in Drive ↗
                        </a>
                      )}
                      <CheckSignatureButton id={c.id} />
                    </div>
                  </div>
                )}
                {agreed ? (
                  <div className="rounded-md bg-emerald-500/10 p-3 text-xs text-emerald-200 ring-1 ring-emerald-500/30">
                    <div className="font-semibold">They replied: “{agreed.snippet.slice(0, 160)}”</div>
                    <div className="mt-1 text-emerald-300/70">{agreed.from}</div>
                  </div>
                ) : replies.length ? (
                  <div className="rounded-md bg-ink-850 p-3 text-xs text-zinc-300 ring-1 ring-ink-700">
                    Latest reply: “{replies[0].snippet.slice(0, 160)}”
                  </div>
                ) : c.status === "sent" && viaGoogle ? null : c.status === "sent" ? (
                  <p className="text-xs text-zinc-500">No reply yet. When they reply &quot;I agree&quot; it shows up here.</p>
                ) : (
                  <p className="text-xs text-zinc-500">Got it signed another way (Google eSignature with the PDF, or on paper)? Record it here.</p>
                )}
                <form action={markContractSigned.bind(null, c.id)} className="space-y-3">
                  <Field label="Signed by (their full name)">
                    <Input name="signedName" defaultValue={f.clientName ?? ""} />
                  </Field>
                  <Field label="Date signed">
                    <Input name="signedAt" type="date" defaultValue={toDateInput(agreed?.at ?? new Date())} />
                  </Field>
                  <label className="flex items-center gap-2 text-xs text-zinc-300">
                    <input type="checkbox" name="makeClient" defaultChecked className="accent-[var(--color-accent-500)]" /> Mark them a client (and the deal won)
                  </label>
                  <label className="flex items-center gap-2 text-xs text-zinc-300">
                    <input type="checkbox" name="addBilling" defaultChecked className="accent-[var(--color-accent-500)]" /> Add their plan to Billing
                  </label>
                  <Button variant="success" className="w-full">
                    Mark signed ✓
                  </Button>
                </form>
              </div>
            </Card>
          )}

          {c.status === "signed" && (
            <Card title="Signed">
              <div className="space-y-2 p-4 text-sm text-zinc-300">
                <p>
                  Signed by <span className="text-white">{c.signedName}</span> on {date(c.signedAt)}
                  {viaGoogle ? " with Google eSignature." : ". The PDF now shows their electronic signature."}
                </p>
                {hasSignedCopy && (
                  <a href={`/api/contracts/${c.id}/pdf?signed=1`} download className="inline-block text-sm text-accent-300 hover:underline">
                    Download the signed copy ↓
                  </a>
                )}
                <p className="text-xs text-zinc-500">Next: send the Stripe payment link from Billing, then kick off the build in Delivery.</p>
                <div className="flex gap-2 pt-1">
                  <Link href="/billing" className="text-xs text-accent-300 hover:underline">
                    Billing →
                  </Link>
                  <Link href="/delivery" className="text-xs text-accent-300 hover:underline">
                    Delivery →
                  </Link>
                </div>
              </div>
            </Card>
          )}

          <Card title="More">
            <div className="flex flex-wrap gap-2 p-4">
              {c.status !== "draft" ? (
                <form action={setContractStatus.bind(null, c.id, "draft")}>
                  <Button size="sm" title="Back to a draft you can edit">
                    Reopen as draft
                  </Button>
                </form>
              ) : (
                <form action={setContractStatus.bind(null, c.id, "void")}>
                  <Button size="sm" variant="ghost">
                    Void
                  </Button>
                </form>
              )}
              <form action={deleteContract.bind(null, c.id)}>
                <Button size="sm" variant="danger">
                  Delete
                </Button>
              </form>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
