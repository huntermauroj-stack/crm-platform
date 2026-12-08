import { NextResponse, type NextRequest } from "next/server";
import { isLocalRequest, readPhoneAccess, SESSION_COOKIE, validSession } from "@/lib/phone-access";

// Everything on the PC itself passes straight through. Anything arriving another way (the phone, through
// "tailscale serve") needs Phone access turned on in Settings and a PIN sign-in.
const OPEN_FILES = /^\/(manifest\.webmanifest|icon-\d+\.png|icon-maskable\.png|apple-touch-icon\.png|icon\.svg|favicon\.ico|sw\.js)$/;

const OFF_PAGE = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Rapport</title></head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#000;color:#cbd5d9;font:16px system-ui,sans-serif;text-align:center;padding:24px">
<div><div style="font-size:22px;font-weight:700;color:#fff;margin-bottom:8px">Phone access is off</div>Turn it on in Rapport on your PC: Settings, Phone access.</div></body></html>`;

export function proxy(req: NextRequest) {
  if (isLocalRequest(req.headers, req.method)) return NextResponse.next();

  if (!readPhoneAccess().enabled) {
    return new NextResponse(OFF_PAGE, { status: 403, headers: { "content-type": "text/html; charset=utf-8" } });
  }

  const p = req.nextUrl.pathname;
  const isAction = req.headers.has("next-action");
  const readOnly = req.method === "GET" || req.method === "HEAD";

  if (validSession(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();

  // Signed out: only the sign-in page, its form post and the app icons. Never a server action.
  if (!isAction && readOnly && (p === "/phone-login" || p.startsWith("/_next/static/") || OPEN_FILES.test(p))) return NextResponse.next();
  if (!isAction && req.method === "POST" && p === "/api/phone-login") return NextResponse.next();

  if (p.startsWith("/api/") || isAction || !readOnly) return NextResponse.json({ error: "Sign in on your phone first." }, { status: 401 });
  const next = p === "/" ? "" : `?next=${encodeURIComponent(p + req.nextUrl.search)}`;
  // Build the address the phone actually used: Tailscale passes it in x-forwarded-host.
  const host = req.headers.get("x-forwarded-host")?.split(",")[0].trim() || req.headers.get("host") || req.nextUrl.host;
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0].trim() || "https";
  return NextResponse.redirect(`${proto}://${host}/phone-login${next}`, 307);
}

export const config = {
  matcher: ["/((?!_next/image).*)"],
};
