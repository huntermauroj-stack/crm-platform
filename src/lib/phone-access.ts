// Phone access: lets Hunter's phone reach Rapport on his PC through Tailscale ("tailscale serve"),
// behind a PIN. Kept free of the database so the request proxy can use it.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** Rapport's fixed local port when it runs as the desktop app, so "tailscale serve" always points at it. */
export const PHONE_PORT = 47821;
export const SESSION_COOKIE = "rapport_phone";
const SESSION_DAYS = 90;
const MAX_TRIES = 5;
const LOCK_MINUTES = 15;

export type PhoneSession = { id: string; hash: string; createdAt: number; lastSeen: number; device: string };
export type PhoneAccess = {
  enabled?: boolean;
  /** scrypt hash of the PIN, "salt:hash" in hex. */
  pin?: string;
  sessions?: PhoneSession[];
  failed?: { count: number; until: number };
  /** Start Rapport hidden when Windows starts, and keep it running in the tray when the window closes. */
  keepRunning?: boolean;
  /** The https://<pc>.<tailnet>.ts.net address found by the last setup. */
  url?: string;
  setupError?: string;
};

const dataDir = () => path.resolve(/*turbopackIgnore: true*/ process.env.CRM_DATA_DIR ?? path.join(process.cwd(), "data"));
const configFile = () => path.join(dataDir(), "config.json");

function readAll(): Record<string, unknown> {
  for (const f of [configFile(), `${configFile()}.bak`]) {
    try {
      return JSON.parse(fs.readFileSync(f, "utf8"));
    } catch {}
  }
  return {};
}

export function readPhoneAccess(): PhoneAccess {
  return (readAll().phoneAccess as PhoneAccess) ?? {};
}

export function writePhoneAccess(patch: Partial<PhoneAccess>) {
  const all = readAll();
  all.phoneAccess = { ...((all.phoneAccess as PhoneAccess) ?? {}), ...patch };
  // Same safe write as writeConfig in config.ts: keep a .bak and swap in a complete file.
  const f = configFile();
  fs.mkdirSync(dataDir(), { recursive: true });
  try {
    JSON.parse(fs.readFileSync(f, "utf8"));
    fs.copyFileSync(f, `${f}.bak`);
  } catch {}
  const tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2), { mode: 0o600 });
  try {
    fs.renameSync(tmp, f);
  } catch {
    // Windows can refuse the swap while another process has the file open; fall back to a plain copy.
    fs.copyFileSync(tmp, f);
    fs.rmSync(tmp, { force: true });
  }
}

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

export function hashPin(pin: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  return `${salt}:${crypto.scryptSync(pin, salt, 32).toString("hex")}`;
}

function pinMatches(pin: string, stored: string) {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const got = crypto.scryptSync(pin, salt, 32);
  const want = Buffer.from(hash, "hex");
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1", "::ffff:127.0.0.1"]);
const hostOnly = (h: string) => h.trim().toLowerCase().replace(/:\d+$/, "");

/**
 * A request is from the PC itself only when it comes straight to 127.0.0.1 with no proxy in between and no other site behind it.
 * Next.js adds x-forwarded-* headers to every request itself, so those count only when they point somewhere other than this PC.
 * "tailscale serve" sends the phone's 100.x address in x-forwarded-for and the ts.net name in x-forwarded-host.
 */
export function isLocalRequest(h: Headers, method = "POST") {
  const host = (h.get("host") ?? "").toLowerCase();
  if (!LOOPBACK.has(hostOnly(host))) return false;
  const fwdHost = h.get("x-forwarded-host");
  if (fwdHost && fwdHost.split(",").some((x) => !LOOPBACK.has(hostOnly(x)))) return false;
  const fwdFor = h.get("x-forwarded-for");
  if (fwdFor && fwdFor.split(",").some((x) => !LOOPBACK.has(x.trim().toLowerCase()))) return false;
  if (h.get("forwarded") || h.get("tailscale-user-login") || h.get("x-real-ip")) return false;
  // Opening a Rapport page from another site is fine (Google's sign-in sends the browser back to /api/google/callback);
  // only a change sent from another site (a POST, a server action) is refused.
  if (method === "GET" || method === "HEAD") return true;
  const site = h.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = h.get("origin");
  if (origin && origin !== "null") {
    try {
      if (new URL(origin).host.toLowerCase() !== host) return false;
    } catch {
      return false;
    }
  }
  return true;
}

/** A redirect with a relative Location, so it lands on whatever address the phone used (Tailscale may rewrite the Host header). */
export function relativeRedirect(location: string, status = 303) {
  return new Response(null, { status, headers: { location } });
}

/** True when the cookie holds a live phone session. */
export function validSession(token: string | undefined): boolean {
  if (!token) return false;
  const pa = readPhoneAccess();
  if (!pa.enabled || !pa.pin) return false;
  const h = sha(token);
  const now = Date.now();
  const s = pa.sessions?.find((x) => x.hash === h && now - x.createdAt < SESSION_DAYS * 864e5);
  if (!s) return false;
  if (now - s.lastSeen > 6 * 3600e3) {
    writePhoneAccess({ sessions: pa.sessions!.map((x) => (x.id === s.id ? { ...x, lastSeen: now } : x)) });
  }
  return true;
}

export type LoginResult = { ok: true; token: string; maxAge: number } | { ok: false; error: string };

export function tryPin(pin: string, device: string): LoginResult {
  const pa = readPhoneAccess();
  const now = Date.now();
  if (!pa.enabled || !pa.pin) return { ok: false, error: "Phone access is off. Turn it on in Settings on your PC." };
  if (pa.failed && pa.failed.until > now) {
    const mins = Math.ceil((pa.failed.until - now) / 60000);
    return { ok: false, error: `Too many wrong PINs. Try again in ${mins} minute${mins === 1 ? "" : "s"}.` };
  }
  if (!pinMatches(pin, pa.pin)) {
    const count = (pa.failed && pa.failed.until <= now && pa.failed.count >= MAX_TRIES ? 0 : (pa.failed?.count ?? 0)) + 1;
    const locked = count >= MAX_TRIES;
    writePhoneAccess({ failed: { count, until: locked ? now + LOCK_MINUTES * 60000 : 0 } });
    return {
      ok: false,
      error: locked ? `Too many wrong PINs. Locked for ${LOCK_MINUTES} minutes.` : `Wrong PIN. ${MAX_TRIES - count} tries left.`,
    };
  }
  const token = crypto.randomBytes(32).toString("base64url");
  const live = (pa.sessions ?? []).filter((x) => now - x.createdAt < SESSION_DAYS * 864e5).slice(-9);
  writePhoneAccess({
    failed: { count: 0, until: 0 },
    sessions: [...live, { id: crypto.randomUUID(), hash: sha(token), createdAt: now, lastSeen: now, device: device.slice(0, 80) }],
  });
  return { ok: true, token, maxAge: SESSION_DAYS * 86400 };
}

export function endSession(token: string | undefined) {
  if (!token) return;
  const pa = readPhoneAccess();
  writePhoneAccess({ sessions: (pa.sessions ?? []).filter((x) => x.hash !== sha(token)) });
}

/** Short device label from a user agent, for the "Phones signed in" list. */
export function deviceLabel(ua: string) {
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua)) return "iPad";
  if (/Android/i.test(ua)) return "Android phone";
  return "Browser";
}
