"use server";

import { askChief, chiefHistory, clearChief, type Delegation } from "./chief-of-staff";

export type ChiefRow = { id: number; role: "user" | "assistant"; text: string; delegations: Delegation[]; at: number };

export async function loadChief(): Promise<ChiefRow[]> {
  const rows = await chiefHistory();
  return rows.map((m) => ({
    id: m.id,
    role: m.role,
    text: m.text,
    delegations: m.delegations ? (JSON.parse(m.delegations) as Delegation[]) : [],
    at: m.createdAt.getTime(),
  }));
}

export async function sendToChief(text: string, page: string): Promise<{ ok: boolean; error?: string }> {
  const t = text.trim();
  if (!t) return { ok: false };
  return askChief(t.slice(0, 4000), page.slice(0, 200));
}

export async function resetChief() {
  await clearChief();
}
