/** Last 10 digits of a US phone number, for matching "(704) 555-1234" against "704.555.1234". */
export function phoneKey(v: string | null | undefined) {
  const d = (v ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : null;
}

/** North Carolina area codes. Numbers outside these on a Charlotte listing are usually out-of-state lead-gen call centers. */
export const NC_AREA_CODES = ["252", "336", "472", "704", "743", "828", "910", "919", "980", "984"];

export function formatPhone(v: string | null | undefined) {
  const k = phoneKey(v);
  return k ? `(${k.slice(0, 3)}) ${k.slice(3, 6)}-${k.slice(6)}` : (v ?? "");
}
