/** Pulls the structured lines that lead imports put in a contact's notes (Lead type, Google, Opening line, Call angle…). */
export function parseLeadNotes(notes: string | null | undefined) {
  const text = notes ?? "";
  const line = (re: RegExp) => text.match(re)?.[1]?.trim() ?? "";
  const g = text.match(/Google:\s*([\d.]+)\s*stars?,\s*([\d,]+)\s*reviews?(?:,\s*last review\s*([^\n]+))?/i);
  const known = /^(lead type|free preview site built|opening line|call angle|angle|google|years in business|current website|sources?):/i;
  return {
    leadType: line(/^Lead type:\s*([^\n]+)/im),
    callAngle: line(/^(?:Call angle|Angle):\s*([^\n]+)/im),
    openingLine: line(/^Opening line:\s*([^\n]+)/im),
    rating: g ? Number(g[1]) : null,
    reviews: g ? Number(g[2].replace(/,/g, "")) : null,
    lastReview: g?.[3]?.trim() ?? "",
    years: line(/^Years in business:\s*([^\n]+)/im),
    /** Everything else Hunter or an import wrote, minus the lines shown above. */
    rest: text
      .split("\n")
      .filter((l) => !known.test(l.trim()))
      .join("\n")
      .trim(),
  };
}
