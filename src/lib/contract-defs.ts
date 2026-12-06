import type { Plan } from "@/db/schema";

/** Every {{field}} the standard agreement uses, in the order the editor shows them. */
export const CONTRACT_FIELDS = [
  { key: "effectiveDate", label: "Effective date", group: "Agreement" },
  { key: "launchDate", label: "Target launch date", group: "Agreement" },
  { key: "setupFee", label: "Setup fee", group: "Agreement", hint: "$0 if none" },
  { key: "pages", label: "Pages included", group: "Agreement" },
  { key: "domain", label: "Website domain", group: "Agreement" },
  { key: "plan", label: "Plan (as written in the contract)", group: "Agreement" },
  { key: "clientBusiness", label: "Client legal business name", group: "Client" },
  { key: "clientName", label: "Owner / signer name", group: "Client" },
  { key: "clientTitle", label: "Signer title", group: "Client", hint: "Owner" },
  { key: "clientEmail", label: "Client email", group: "Client" },
  { key: "clientPhone", label: "Client phone", group: "Client" },
  { key: "clientAddress", label: "Client address", group: "Client" },
  { key: "industry", label: "Industry", group: "Client" },
  { key: "providerName", label: "Your legal business name", group: "You (saved for next time)", hint: "e.g. Mauro Web & AI LLC" },
  { key: "providerAddress", label: "Your business address", group: "You (saved for next time)" },
  { key: "providerSigner", label: "Your full legal name", group: "You (saved for next time)" },
] as const;

export type ContractFieldKey = (typeof CONTRACT_FIELDS)[number]["key"];
export type ContractFields = Partial<Record<ContractFieldKey, string>>;

export const PLAN_CONTRACT_TEXT: Record<Plan, string> = {
  care: "Care, $150 per month",
  care_plus: "Care Plus, $250 per month",
  ai_visibility: "AI Visibility, $150 per month",
  own_it: "Own It, $1,800 one-time ($900 due at signing, $900 before handoff)",
  custom: "",
};

export const CONTRACT_STATUS_LABELS = { draft: "Draft", sent: "Sent, waiting to sign", signed: "Signed", void: "Void" } as const;
export const CONTRACT_STATUS_COLORS = {
  draft: "bg-ink-800 text-zinc-300 ring-ink-600",
  sent: "bg-amber-500/10 text-amber-300 ring-amber-500/30",
  signed: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30",
  void: "bg-ink-800 text-zinc-500 ring-ink-600",
} as const;

export function parseFields(json: string | null | undefined): ContractFields {
  try {
    const v = JSON.parse(json || "{}");
    return v && typeof v === "object" ? (v as ContractFields) : {};
  } catch {
    return {};
  }
}

// ---------- Rendering: the same blocks feed the on-screen preview and the PDF ----------

export type Run = { text: string; bold?: boolean; field?: string; missing?: boolean };
export type Block = { type: "h1" | "h2" | "p" | "li"; runs: Run[] } | { type: "signatures" };

/** Keys used in the text that have no value yet. */
export function missingFields(body: string, fields: ContractFields): string[] {
  const keys = new Set<string>();
  for (const m of body.matchAll(/\{\{(\w+)\}\}/g)) if (!fields[m[1] as ContractFieldKey]?.trim()) keys.add(m[1]);
  return [...keys];
}

export function fieldLabel(key: string) {
  return CONTRACT_FIELDS.find((f) => f.key === key)?.label ?? key;
}

function runsFor(line: string, fields: ContractFields): Run[] {
  const runs: Run[] = [];
  line.split("**").forEach((part, i) => {
    const bold = i % 2 === 1;
    part.split(/(\{\{\w+\}\})/).forEach((piece) => {
      if (!piece) return;
      const m = piece.match(/^\{\{(\w+)\}\}$/);
      if (m) {
        const v = fields[m[1] as ContractFieldKey]?.trim();
        runs.push(v ? { text: v, bold, field: m[1] } : { text: `[${fieldLabel(m[1])}]`, bold, field: m[1], missing: true });
      } else runs.push({ text: piece, bold });
    });
  });
  return runs;
}

export function renderBlocks(body: string, fields: ContractFields): Block[] {
  return body
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b): Block => {
      const flat = b.replace(/\s*\n\s*/g, " ");
      if (flat === "[[signatures]]") return { type: "signatures" };
      if (flat.startsWith("## ")) return { type: "h2", runs: runsFor(flat.slice(3), fields) };
      if (flat.startsWith("# ")) return { type: "h1", runs: runsFor(flat.slice(2), fields) };
      if (flat.startsWith("- ")) return { type: "li", runs: runsFor(flat.slice(2), fields) };
      return { type: "p", runs: runsFor(flat, fields) };
    });
}

export type SignatureInfo = {
  providerName: string;
  providerSigner: string;
  providerSigned: string | null;
  providerDate: string | null;
  clientBusiness: string;
  clientName: string;
  clientTitle: string;
  clientSigned: string | null;
  clientDate: string | null;
};

export function signatureInfo(
  c: { status: string; sentAt: Date | null; signedAt: Date | null; signedName: string | null },
  f: ContractFields,
): SignatureInfo {
  const d = (x: Date | null) => (x ? x.toLocaleDateString("en-US", { dateStyle: "long" }) : null);
  const providerSigner = f.providerSigner?.trim() || "";
  return {
    providerName: `${f.providerName?.trim() || "[Your legal business name]"} d/b/a Mauro Web & AI`,
    providerSigner: providerSigner || "[Your full legal name]",
    providerSigned: c.sentAt || c.signedAt ? (providerSigner ? `/s/ ${providerSigner}` : null) : null,
    providerDate: d(c.sentAt ?? c.signedAt),
    clientBusiness: f.clientBusiness?.trim() || "[Client legal business name]",
    clientName: c.signedName || f.clientName?.trim() || "[Owner / signer name]",
    clientTitle: f.clientTitle?.trim() || "",
    clientSigned: c.status === "signed" && c.signedName ? `/s/ ${c.signedName}` : null,
    clientDate: c.status === "signed" ? d(c.signedAt) : null,
  };
}
