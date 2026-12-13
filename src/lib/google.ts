import "server-only";
import crypto from "node:crypto";
import { readConfig, writeConfig, type GoogleTokens } from "./config";

// Google sign-in for a desktop app: OAuth 2.0 with PKCE and a loopback redirect
// (http://127.0.0.1:<port>/api/google/callback). Tokens are stored only in the local data folder.

export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/calendar.events",
  // Contracts: upload the PDF for Google eSignature and read back the signed copy Google saves next to it.
  "https://www.googleapis.com/auth/drive",
];

/** True when the saved Google sign-in already allows this scope (older sign-ins predate Drive). */
export function hasGoogleScope(scope: string) {
  const s = googleAccount()?.scope;
  return Boolean(s && s.split(/\s+/).includes(scope));
}
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

export function googleClient() {
  const c = readConfig();
  const id = c.googleClientId || process.env.GOOGLE_CLIENT_ID;
  const secret = c.googleClientSecret || process.env.GOOGLE_CLIENT_SECRET;
  return id && secret ? { id, secret } : null;
}

export function googleAccount() {
  return readConfig().google ?? null;
}

const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function buildAuthUrl(origin: string) {
  const client = googleClient();
  if (!client) throw new Error("Add your Google client ID and secret first.");
  const redirectUri = `${origin.replace(/\/$/, "")}/api/google/callback`;
  const verifier = b64url(crypto.randomBytes(48));
  const state = b64url(crypto.randomBytes(24));
  writeConfig({ googlePending: { state, verifier, redirectUri, createdAt: Date.now() } });
  const p = new URLSearchParams({
    client_id: client.id,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
    code_challenge: b64url(crypto.createHash("sha256").update(verifier).digest()),
    code_challenge_method: "S256",
  });
  return `${AUTH_URL}?${p.toString()}`;
}

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(json.error_description ?? json.error ?? `Google sign-in failed (${res.status})`));
  return json as { access_token: string; refresh_token?: string; expires_in: number; scope?: string; id_token?: string };
}

function emailFromIdToken(idToken?: string) {
  if (!idToken) return undefined;
  try {
    const payload = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString("utf8")) as { email?: string };
    return payload.email;
  } catch {
    return undefined;
  }
}

export async function finishSignIn(code: string, state: string) {
  const client = googleClient();
  const pending = readConfig().googlePending;
  if (!client) throw new Error("Google client ID and secret are missing.");
  if (!pending || pending.state !== state) throw new Error("This sign-in link is out of date. Start again from Settings.");
  if (Date.now() - pending.createdAt > 15 * 60_000) throw new Error("The sign-in took too long. Start again from Settings.");
  const t = await tokenRequest({
    code,
    client_id: client.id,
    client_secret: client.secret,
    redirect_uri: pending.redirectUri,
    grant_type: "authorization_code",
    code_verifier: pending.verifier,
  });
  if (!t.refresh_token) throw new Error("Google didn't return a refresh token. Remove Rapport's access in your Google account and try again.");
  const tokens: GoogleTokens = {
    accessToken: t.access_token,
    refreshToken: t.refresh_token,
    expiresAt: Date.now() + (t.expires_in - 60) * 1000,
    email: emailFromIdToken(t.id_token),
    scope: t.scope,
  };
  writeConfig({ google: tokens, googlePending: undefined });
  return tokens;
}

export async function accessToken(): Promise<string> {
  const client = googleClient();
  const tokens = googleAccount();
  if (!client || !tokens) throw new Error("Google isn't connected. Connect it in Settings.");
  if (tokens.expiresAt > Date.now()) return tokens.accessToken;
  try {
    const t = await tokenRequest({
      client_id: client.id,
      client_secret: client.secret,
      refresh_token: tokens.refreshToken,
      grant_type: "refresh_token",
    });
    const next = { ...tokens, accessToken: t.access_token, expiresAt: Date.now() + (t.expires_in - 60) * 1000 };
    writeConfig({ google: next });
    return next.accessToken;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/invalid_grant|expired|revoked/i.test(msg)) {
      throw new Error("Google sign-in expired. Click Reconnect in Settings.");
    }
    throw e;
  }
}

export async function disconnectGoogle() {
  const tokens = googleAccount();
  writeConfig({ google: undefined, googlePending: undefined });
  if (tokens) {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tokens.refreshToken)}`, { method: "POST" }).catch(() => {});
  }
}

export class GoogleRequestNotSent extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}

const CONNECT_ERRORS = new Set([
  "ENOTFOUND", "EAI_AGAIN", "EAI_FAIL", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH", "ENETDOWN", "EHOSTDOWN", "UND_ERR_CONNECT_TIMEOUT",
]);

/** Authenticated call to a Google REST API. */
export async function gfetch<T>(url: string, init?: RequestInit): Promise<T> {
  const token = await accessToken().catch((err) => {
    throw new GoogleRequestNotSent(err);
  });
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init?.headers ?? {}) },
  }).catch((err: unknown) => {
    // Node fetch wraps DNS and connect failures in cause. A generic timeout or reset may follow a send.
    const failure = err as { code?: string; cause?: { code?: string } };
    const code = failure?.cause?.code ?? failure?.code;
    if (code && CONNECT_ERRORS.has(code)) throw new GoogleRequestNotSent(err);
    throw err;
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let msg = text;
    try {
      msg = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? text;
    } catch {}
    throw new Error(`Google ${res.status}: ${msg.slice(0, 300)}`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const MAX_PAGES_PER_QUERY = 5;

/** Advance only after the caller has processed a whole page, including empty pages. */
export async function* googleItems<T>(
  url: string,
  key: "messages" | "items",
  cursor: { pageToken?: string },
  get: <R>(url: string) => Promise<R> = gfetch,
) {
  const request = new URL(url);
  const seen = new Set<string>();
  for (let page = 0; page < MAX_PAGES_PER_QUERY; page++) {
    if (cursor.pageToken) {
      seen.add(cursor.pageToken);
      request.searchParams.set("pageToken", cursor.pageToken);
    }
    const list = await get<{ messages?: T[]; items?: T[]; nextPageToken?: string }>(request.href).catch((e) => {
      // An expired token must not trap subsequent retries on the same request.
      if (e instanceof Error && /^Google (400|410):/.test(e.message)) delete cursor.pageToken;
      throw e;
    });
    yield* (list[key] ?? []);
    cursor.pageToken = list.nextPageToken;
    if (!cursor.pageToken) return;
    if (seen.has(cursor.pageToken)) {
      delete cursor.pageToken;
      throw new Error("Google returned a repeated page token");
    }
  }
  throw new Error("Page limit reached, more results pending");
}

// ---------- Gmail sending ----------

function encodeHeader(v: string) {
  return /[^\x20-\x7e]/.test(v) ? `=?UTF-8?B?${Buffer.from(v, "utf8").toString("base64")}?=` : v;
}

export async function sendGmail({ to, subject, body }: { to: string; subject: string; body: string }) {
  const from = googleAccount()?.email;
  const mime = [
    from ? `From: ${from}` : null,
    `To: ${to}`,
    `Subject: ${encodeHeader(subject)}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(body.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64"),
  ]
    .filter((l) => l !== null)
    .join("\r\n");
  return gfetch<{ id: string; threadId: string }>("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    body: JSON.stringify({ raw: Buffer.from(mime, "utf8").toString("base64url") }),
  });
}

/** Sends a plain-text email with one file attached (e.g. a contract PDF). */
export async function sendGmailWithAttachment(input: {
  to: string;
  subject: string;
  body: string;
  file: { name: string; type: string; data: Buffer };
}) {
  const from = googleAccount()?.email;
  const boundary = `rapport_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
  const b64 = (buf: Buffer) => buf.toString("base64").replace(/.{76}/g, "$&\r\n");
  const safeName = input.file.name.replace(/["\r\n]/g, "");
  const mime = [
    from ? `From: ${from}` : null,
    `To: ${input.to}`,
    `Subject: ${encodeHeader(input.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    b64(Buffer.from(input.body.replace(/\r?\n/g, "\r\n"), "utf8")),
    `--${boundary}`,
    `Content-Type: ${input.file.type}; name="${safeName}"`,
    `Content-Disposition: attachment; filename="${safeName}"`,
    "Content-Transfer-Encoding: base64",
    "",
    b64(input.file.data),
    `--${boundary}--`,
    "",
  ]
    .filter((l) => l !== null)
    .join("\r\n");
  return gfetch<{ id: string; threadId: string }>("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    body: JSON.stringify({ raw: Buffer.from(mime, "utf8").toString("base64url") }),
  });
}

/** Messages in a Gmail thread, newest last, with sender and a short snippet. */
export async function gmailThreadSnippets(threadId: string) {
  const t = await gfetch<{ messages?: { id: string; snippet?: string; internalDate?: string; payload?: { headers?: { name: string; value: string }[] } }[] }>(
    `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?format=metadata&metadataHeaders=From`,
  );
  return (t.messages ?? []).map((m) => ({
    id: m.id,
    from: m.payload?.headers?.find((h) => h.name.toLowerCase() === "from")?.value ?? "",
    snippet: m.snippet ?? "",
    at: m.internalDate ? new Date(Number(m.internalDate)) : null,
  }));
}

// ---------- Drive (contracts) ----------

type DriveFile = { id: string; name: string; mimeType: string; createdTime: string; webViewLink?: string };

function driveError(e: unknown): never {
  const msg = e instanceof Error ? e.message : String(e);
  if (/has not been used|is disabled|accessNotConfigured/i.test(msg))
    throw new Error("Turn on the Google Drive API for your Google Cloud project (console.cloud.google.com/apis/library/drive.googleapis.com), then try again.");
  if (/insufficient|scope/i.test(msg)) throw new Error("Reconnect Google in Settings so Rapport can use Drive.");
  throw e instanceof Error ? e : new Error(msg);
}

/** Finds (or makes) a top-level folder in My Drive by name. */
export async function driveFolder(name: string): Promise<string> {
  try {
    const q = `name = '${name.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and 'root' in parents and trashed = false`;
    const found = await gfetch<{ files: DriveFile[] }>(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)`);
    if (found.files[0]) return found.files[0].id;
    const made = await gfetch<{ id: string }>("https://www.googleapis.com/drive/v3/files?fields=id", {
      method: "POST",
      body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder" }),
    });
    return made.id;
  } catch (e) {
    driveError(e);
  }
}

export async function driveUploadPdf(folderId: string, name: string, data: Buffer): Promise<DriveFile> {
  const boundary = `rapport_${Date.now().toString(36)}`;
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folderId], mimeType: "application/pdf" })}\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`),
    data,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  try {
    return await gfetch<DriveFile>("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,createdTime,webViewLink", {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    });
  } catch (e) {
    driveError(e);
  }
}

export async function driveFilesIn(folderId: string): Promise<DriveFile[]> {
  const q = `'${folderId}' in parents and trashed = false and mimeType = 'application/pdf'`;
  const r = await gfetch<{ files: DriveFile[] }>(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType,createdTime,webViewLink)&orderBy=createdTime desc&pageSize=100`,
  );
  return r.files;
}

export async function driveDownload(fileId: string): Promise<Buffer> {
  const token = await accessToken();
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Google ${res.status}: could not download the signed copy`);
  return Buffer.from(await res.arrayBuffer());
}

// ---------- Calendar ----------

export async function createCalendarEvent(input: {
  title: string;
  start: Date;
  durationMin: number;
  details?: string;
  location?: string;
  guests?: string[];
  timeZone?: string;
}) {
  const end = new Date(input.start.getTime() + input.durationMin * 60_000);
  const guests = (input.guests ?? []).map((g) => g.trim()).filter(Boolean);
  return gfetch<{ id: string; htmlLink: string }>(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=${guests.length ? "all" : "none"}`,
    {
      method: "POST",
      body: JSON.stringify({
        summary: input.title,
        description: input.details,
        location: input.location,
        start: { dateTime: input.start.toISOString(), timeZone: input.timeZone },
        end: { dateTime: end.toISOString(), timeZone: input.timeZone },
        attendees: guests.map((email) => ({ email })),
      }),
    },
  );
}
