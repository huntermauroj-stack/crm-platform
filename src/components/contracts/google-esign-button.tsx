"use client";

import { useState, useTransition } from "react";
import { checkSignatureNow, startGoogleESign } from "@/lib/contract-actions";
import { Button } from "@/components/ui";

export function GoogleESignButton({ id, blocked, again }: { id: number; blocked: string | null; again: boolean }) {
  const [err, setErr] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="primary"
        className="w-full"
        disabled={!!blocked || pending}
        onClick={() =>
          start(async () => {
            setErr(null);
            try {
              const { url } = await startGoogleESign(id);
              window.open(url, "_blank");
              setOpened(true);
            } catch (e) {
              setErr(e instanceof Error ? e.message : "Could not upload to Drive");
            }
          })
        }
      >
        {pending ? "Uploading to Drive…" : again ? "Upload again and open in Drive →" : "Send with Google eSignature →"}
      </Button>
      {err && <p className="text-xs text-rose-300">{err}</p>}
      {opened && <p className="text-xs text-emerald-300">Opened in your browser. Finish the steps below in Drive.</p>}
    </div>
  );
}

export function CheckSignatureButton({ id }: { id: number }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div>
      <Button
        type="button"
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await checkSignatureNow(id);
            setMsg(r.signed ? "Signed copy found." : r.error ?? "Not signed yet.");
          })
        }
      >
        {pending ? "Checking Drive…" : "Check now"}
      </Button>
      {msg && <span className="ml-2 text-xs text-zinc-400">{msg}</span>}
    </div>
  );
}
