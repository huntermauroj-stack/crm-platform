"use client";

import { useState, useTransition } from "react";
import { sendContract } from "@/lib/contract-actions";
import { Button, Field, Input, Textarea } from "@/components/ui";

export function SendContractForm({
  id,
  to: initialTo,
  subject: initialSubject,
  message: initialMessage,
  blocked,
  resend,
}: {
  id: number;
  to: string;
  subject: string;
  message: string;
  blocked: string | null;
  resend: boolean;
}) {
  const [to, setTo] = useState(initialTo);
  const [subject, setSubject] = useState(initialSubject);
  const [message, setMessage] = useState(initialMessage);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();

  return (
    <div className="space-y-3 p-4">
      <Field label="To">
        <Input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="owner@business.com" />
      </Field>
      <Field label="Subject">
        <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
      </Field>
      <Field label="Message (the PDF is attached)">
        <Textarea value={message} onChange={(e) => setMessage(e.target.value)} className="min-h-56 text-[13px]" />
      </Field>
      {blocked && <p className="text-xs text-amber-300">{blocked}</p>}
      {err && <p className="text-xs text-rose-300">{err}</p>}
      {ok && <p className="text-xs text-emerald-300">Sent from your Gmail. It&apos;s on the contact&apos;s timeline.</p>}
      {!confirm ? (
        <Button type="button" variant="primary" className="w-full" disabled={!!blocked || pending} onClick={() => (setErr(null), setConfirm(true))}>
          {resend ? "Send again →" : "Send contract →"}
        </Button>
      ) : (
        <div className="flex gap-2">
          <Button
            type="button"
            variant="primary"
            className="flex-1"
            disabled={pending}
            onClick={() =>
              start(async () => {
                try {
                  const result = await sendContract(id, { to, subject, message });
                  if (result?.error) setErr(result.error);
                  setOk(!result?.error);
                  setConfirm(false);
                } catch (e) {
                  setErr(e instanceof Error ? e.message : "Could not send");
                  setConfirm(false);
                }
              })
            }
          >
            {pending ? "Sending…" : `Yes, email ${to || "it"} →`}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setConfirm(false)} disabled={pending}>
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}
