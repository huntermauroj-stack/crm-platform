import { ingestFormLead } from "@/lib/form-intake";

/**
 * Local intake endpoint (http://127.0.0.1:3000/api/intake) for tools on this computer. Website form leads normally
 * arrive through Gmail sync instead, because Rapport isn't reachable from the internet.
 */
export async function POST(req: Request) {
  // A custom header can't be sent cross-site without a CORS preflight, which this route never approves,
  // so web pages open in a browser can't add contacts behind your back.
  if (req.headers.get("x-rapport-intake") !== "1") return Response.json({ ok: false, error: "Send the X-Rapport-Intake: 1 header" }, { status: 403 });
  const ct = req.headers.get("content-type") ?? "";
  const raw = ct.includes("application/json") ? ((await req.json()) as Record<string, unknown>) : Object.fromEntries(await req.formData());
  const s = (k: string) => (typeof raw[k] === "string" && (raw[k] as string).trim() ? (raw[k] as string).trim() : undefined);
  const lead = { name: s("name"), business: s("business"), phone: s("phone"), email: s("email"), trade: s("trade"), website: s("website"), message: s("message") };
  if (!lead.email && !lead.phone) return Response.json({ ok: false, error: "Need an email or phone" }, { status: 400 });
  const id = await ingestFormLead(lead, `form:api:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`);
  return Response.json({ ok: true, contactId: id });
}
