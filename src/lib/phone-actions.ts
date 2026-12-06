"use server";

import { execFile } from "node:child_process";
import fs from "node:fs";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { hashPin, isLocalRequest, PHONE_PORT, readPhoneAccess, writePhoneAccess } from "./phone-access";

async function pcOnly() {
  if (!isLocalRequest(await headers())) throw new Error("Change phone access from Rapport on your PC.");
}

export async function savePhoneAccess(fd: FormData) {
  await pcOnly();
  const pin = String(fd.get("pin") ?? "").trim();
  const pa = readPhoneAccess();
  if (fd.get("turnOff")) {
    writePhoneAccess({ enabled: false });
  } else if (pin) {
    if (!/^\d{6,12}$/.test(pin)) {
      writePhoneAccess({ setupError: "The PIN needs 6 to 12 digits." });
      revalidatePath("/settings");
      return;
    }
    // A new PIN signs every phone out.
    writePhoneAccess({ enabled: true, pin: hashPin(pin), sessions: [], failed: { count: 0, until: 0 }, setupError: undefined, keepRunning: pa.keepRunning ?? true });
  } else if (pa.pin) {
    writePhoneAccess({ enabled: true, setupError: undefined });
  } else {
    writePhoneAccess({ setupError: "Pick a PIN first (6 to 12 digits)." });
  }
  revalidatePath("/settings");
}

export async function saveKeepRunning(fd: FormData) {
  await pcOnly();
  writePhoneAccess({ keepRunning: fd.get("keepRunning") === "on" });
  revalidatePath("/settings");
}

export async function signOutPhones(fd: FormData) {
  await pcOnly();
  const id = String(fd.get("id") ?? "");
  const pa = readPhoneAccess();
  writePhoneAccess({ sessions: id ? (pa.sessions ?? []).filter((s) => s.id !== id) : [] });
  revalidatePath("/settings");
}

function tailscaleBin() {
  const win = "C:\\Program Files\\Tailscale\\tailscale.exe";
  return process.platform === "win32" && fs.existsSync(win) ? win : "tailscale";
}

function run(args: string[], timeoutMs: number): Promise<{ out: string; code: number | null; missing?: boolean }> {
  return new Promise((resolve) => {
    execFile(tailscaleBin(), args, { timeout: timeoutMs, windowsHide: true }, (err, stdout, stderr) => {
      const out = `${stdout ?? ""}\n${stderr ?? ""}`.trim();
      if (err && (err as NodeJS.ErrnoException).code === "ENOENT") return resolve({ out, code: null, missing: true });
      resolve({ out, code: err ? ((err as { code?: number }).code ?? 1) : 0 });
    });
  });
}

/** Points "tailscale serve" at Rapport and saves the phone address. */
export async function setUpTailscale() {
  await pcOnly();
  const status = await run(["status", "--json"], 10000);
  if (status.missing) {
    writePhoneAccess({ setupError: "Tailscale isn't installed on this PC yet. Install it (step 1), sign in, then press Set up again." });
    return revalidatePath("/settings");
  }
  let dns = "";
  try {
    const j = JSON.parse(status.out.slice(status.out.indexOf("{")));
    if (j.BackendState !== "Running") {
      writePhoneAccess({ setupError: "Tailscale is installed but not signed in. Open Tailscale from the tray, sign in, then press Set up again." });
      return revalidatePath("/settings");
    }
    dns = String(j.Self?.DNSName ?? "").replace(/\.$/, "");
  } catch {
    writePhoneAccess({ setupError: `Couldn't read Tailscale's status: ${status.out.slice(0, 200)}` });
    return revalidatePath("/settings");
  }
  const serve = await run(["serve", "--bg", `http://127.0.0.1:${PHONE_PORT}`], 20000);
  const enableLink = serve.out.match(/https:\/\/login\.tailscale\.com\/\S+/)?.[0];
  if (enableLink) {
    writePhoneAccess({ setupError: `Tailscale needs HTTPS turned on for your account (one click): ${enableLink} . Then press Set up again.` });
    return revalidatePath("/settings");
  }
  if (serve.code !== 0) {
    writePhoneAccess({ setupError: `Tailscale said: ${serve.out.slice(0, 300)}` });
    return revalidatePath("/settings");
  }
  writePhoneAccess({ url: dns ? `https://${dns}` : undefined, setupError: undefined });
  revalidatePath("/settings");
}
