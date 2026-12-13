/** Last 10 digits of a US phone number, for matching "(704) 555-1234" against "704.555.1234". */
export function phoneKey(v: string | null | undefined) {
  const d = (v ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : null;
}

export function formatPhone(v: string | null | undefined) {
  const k = phoneKey(v);
  return k ? `(${k.slice(0, 3)}) ${k.slice(3, 6)}-${k.slice(6)}` : (v ?? "");
}
