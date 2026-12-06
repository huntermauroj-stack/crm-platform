import type { NextRequest } from "next/server";
import { deviceLabel, relativeRedirect, SESSION_COOKIE, tryPin } from "@/lib/phone-access";

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const pin = String(form.get("pin") ?? "").replace(/\D/g, "");
  const nextRaw = String(form.get("next") ?? "/");
  const next = nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw : "/";
  const result = tryPin(pin, deviceLabel(req.headers.get("user-agent") ?? ""));
  if (!result.ok) {
    const back = new URLSearchParams({ e: result.error });
    if (next !== "/") back.set("next", next);
    return relativeRedirect(`/phone-login?${back}`);
  }
  const secure = req.headers.get("x-forwarded-proto") === "https" || req.nextUrl.protocol === "https:";
  const res = relativeRedirect(next);
  res.headers.append(
    "set-cookie",
    `${SESSION_COOKIE}=${result.token}; Path=/; Max-Age=${result.maxAge}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`,
  );
  return res;
}
