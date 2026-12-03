import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { anthropicApiKey, writeConfig } from "./config";

export const ANALYSIS_MODEL = process.env.ANALYSIS_MODEL ?? "claude-opus-5-5";

export function aiConfigured() {
  return Boolean(anthropicApiKey() || process.env.ANTHROPIC_AUTH_TOKEN);
}

export function anthropic() {
  const key = anthropicApiKey();
  // This SDK sends any key as a bearer token, so every key type (sk-ant-api, sk-ant-usr, sk-ant-oat) works the same way.
  return key ? new Anthropic({ apiKey: key }) : new Anthropic();
}

export type KeyCheck = { ok: true } | { ok: false; error: string };

/** Makes one cheap call with the saved key and remembers whether it worked, for the Settings page. */
export async function checkAnthropicKey(): Promise<KeyCheck> {
  if (!anthropicApiKey()) return { ok: false, error: "No key saved." };
  try {
    await anthropic().models.retrieve(ANALYSIS_MODEL);
    writeConfig({ anthropicKeyStatus: { at: Date.now(), ok: true } });
    return { ok: true };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    writeConfig({ anthropicKeyStatus: { at: Date.now(), ok: false, error } });
    return { ok: false, error };
  }
}
