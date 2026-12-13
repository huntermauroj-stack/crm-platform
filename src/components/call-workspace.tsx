"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { logCall } from "@/lib/actions";
import { aiCallDraft, sendCallEmail } from "@/lib/call-email-actions";
import { callDraft } from "@/lib/call-email-defs";
import { CALL_OUTCOMES, type CallOutcome } from "@/lib/constants";
import { OUTCOME_FOLLOW_UP_DAYS, OUTCOME_LABELS } from "@/lib/labels";
import { addDays, toDateInput } from "@/lib/format";
import { Button, Card, Field, Input, Textarea, cx } from "./ui";
import { Icon } from "./icons";

const OUTCOME_ON: Record<CallOutcome, string> = {
  connected: "bg-sky-500/20 ring-sky-400 text-sky-200",
  meeting_booked: "bg-emerald-500/20 ring-emerald-400 text-emerald-200",
  not_interested: "bg-rose-500/20 ring-rose-400 text-rose-200",
  call_back: "bg-amber-500/20 ring-amber-400 text-amber-200",
  voicemail: "bg-slate-500/25 ring-slate-400 text-slate-100",
  no_answer: "bg-slate-500/25 ring-slate-400 text-slate-100",
  gatekeeper: "bg-orange-500/20 ring-orange-400 text-orange-200",
  wrong_number: "bg-rose-500/20 ring-rose-400 text-rose-200",
};

export type WorkspaceLead = {
  contactId: number;
  email: string | null;
  first: string;
  company: string;
  preview: string;
  issue: string;
};

/** The right side of the call workspace: log the call, edit and send the email, then move to the next lead. */
export function CallWorkspaceBox({ lead, listId, skipHref, aiReady }: { lead: WorkspaceLead; listId: number | null; skipHref: string; aiReady: boolean }) {
  const router = useRouter();
  const [outcome, setOutcome] = useState<CallOutcome | null>(null);
  const [notes, setNotes] = useState("");
  const [minutes, setMinutes] = useState("");
  const [followUp, setFollowUp] = useState("");
  const first = callDraft({ ...lead, outcome: null });
  const [to, setTo] = useState(lead.email ?? "");
  const [subject, setSubject] = useState(first.subject);
  const [body, setBody] = useState(first.body);
  const [draftNote, setDraftNote] = useState<string | undefined>(first.note);
  const [edited, setEdited] = useState(false);
  const [sent, setSent] = useState(false);
  const [warnUnsent, setWarnUnsent] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [saving, startSave] = useTransition();
  const [sending, startSend] = useTransition();
  const [drafting, startDraft] = useTransition();

  const pick = (o: CallOutcome) => {
    setOutcome(o);
    const d = OUTCOME_FOLLOW_UP_DAYS[o];
    setFollowUp(d == null ? "" : toDateInput(addDays(new Date(), d)));
    setWarnUnsent(false);
    if (!edited && !sent) {
      const next = callDraft({ ...lead, outcome: o });
      setSubject(next.subject);
      setBody(next.body);
      setDraftNote(next.note);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.tagName === "TEXTAREA" || el.tagName === "INPUT";
      const digit = e.code.startsWith("Digit") ? Number(e.code.slice(5)) : 0;
      if (digit >= 1 && digit <= 8 && (e.altKey || !typing)) {
        e.preventDefault();
        pick(CALL_OUTCOMES[digit - 1]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const unsentEmail = !sent && edited && body.trim().length > 0;

  const save = () => {
    if (!outcome) return;
    if (unsentEmail && !warnUnsent) {
      setWarnUnsent(true);
      return;
    }
    setMsg(null);
    startSave(async () => {
      try {
        await logCall({ contactId: lead.contactId, outcome, notes, durationMin: minutes ? Number(minutes) : null, followUpAt: followUp, listId });
        router.refresh();
      } catch (e) {
        setMsg({ tone: "err", text: e instanceof Error ? e.message : String(e) });
      }
    });
  };

  const send = () => {
    setMsg(null);
    startSend(async () => {
      const r = await sendCallEmail({ contactId: lead.contactId, to, subject, body });
      if (r.error) setMsg({ tone: "err", text: r.error });
      else {
        setSent(true);
        setWarnUnsent(false);
        setMsg({ tone: "ok", text: `Sent to ${to} from your Gmail.` });
      }
    });
  };

  const aiDraft = () => {
    setMsg(null);
    startDraft(async () => {
      const r = await aiCallDraft({ contactId: lead.contactId, outcome, notes, subject, body });
      if (r.error) setMsg({ tone: "err", text: r.error });
      else {
        setSubject(r.subject ?? subject);
        setBody(r.body ?? body);
        setDraftNote(undefined);
        setEdited(true);
      }
    });
  };

  return (
    <div className="space-y-6">
      <Card title="1 · How did the call go?">
        <div className="space-y-3 p-4">
          <div className="grid grid-cols-2 gap-1.5">
            {CALL_OUTCOMES.map((o, i) => (
              <button
                key={o}
                type="button"
                onClick={() => pick(o)}
                className={cx(
                  "flex items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium ring-1 ring-inset transition-colors",
                  outcome === o ? OUTCOME_ON[o] : "bg-ink-850 text-zinc-300 ring-ink-600 hover:bg-ink-800",
                )}
              >
                {OUTCOME_LABELS[o]}
                <kbd className="ml-1 font-mono text-[10px] text-zinc-500">{i + 1}</kbd>
              </button>
            ))}
          </div>
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                save();
              }
            }}
            placeholder="Call notes: what they said, pain points, who decides, next step…"
            className="min-h-24"
          />
          <div className="grid grid-cols-2 gap-2">
            <Field label="Duration (min)">
              <Input type="number" min="0" step="0.5" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            </Field>
            <Field label="Follow up on">
              <Input type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
            </Field>
          </div>
        </div>
      </Card>

      <Card
        title="2 · Email (optional)"
        action={
          <Button
            size="sm"
            variant="ghost"
            onClick={aiDraft}
            disabled={drafting || sent || !aiReady}
            title={aiReady ? "Claude rewrites the draft using your call notes. Nothing is sent." : "Add your Anthropic key in Settings to use AI drafts"}
          >
            <Icon name="sparkles" className="size-3.5" /> {drafting ? "Writing…" : "Redo with my notes"}
          </Button>
        }
      >
        <div className="space-y-2 p-4">
          <p className="text-xs text-zinc-500">The draft changes with the outcome you pick until you edit it. Nothing sends until you press Send.</p>
          <Field label="To">
            <Input value={to} onChange={(e) => setTo(e.target.value)} placeholder="No email on file, type one to send" disabled={sent} />
          </Field>
          <Field label="Subject">
            <Input
              value={subject}
              onChange={(e) => {
                setSubject(e.target.value);
                setEdited(true);
              }}
              disabled={sent}
            />
          </Field>
          <Textarea
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
              setEdited(true);
              setDraftNote(undefined);
            }}
            placeholder={draftNote ?? "Write your email…"}
            className="min-h-56 font-[inherit] text-sm leading-relaxed"
            disabled={sent}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-500">{sent ? "Sent ✓" : draftNote ?? "Sends from your Gmail and logs it here."}</span>
            <Button size="sm" onClick={send} disabled={sending || sent || !body.trim() || !to.trim()}>
              <Icon name="send" className="size-3.5" /> {sending ? "Sending…" : sent ? "Sent" : "Send email"}
            </Button>
          </div>
        </div>
      </Card>

      <div className="sticky bottom-3 z-10 space-y-2 rounded-xl bg-ink-900/90 p-3 ring-1 ring-ink-600 backdrop-blur">
        {warnUnsent && <p className="text-xs text-amber-300">You edited an email you haven&apos;t sent. Press Save &amp; next again to skip it, or send it first.</p>}
        {msg && <p className={cx("text-xs", msg.tone === "ok" ? "text-emerald-300" : "text-rose-300")}>{msg.text}</p>}
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => router.push(skipHref)} disabled={saving}>
            <Icon name="skip" className="size-3.5" /> Skip
          </Button>
          <span className="flex-1 text-right text-xs text-zinc-500">{outcome ? "Ctrl+Enter in notes saves" : "Pick an outcome (keys 1–8)"}</span>
          <Button variant="primary" onClick={save} disabled={!outcome || saving}>
            {saving ? "Saving…" : "Save & next lead →"}
          </Button>
        </div>
      </div>
    </div>
  );
}
