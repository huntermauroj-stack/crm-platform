"use client";

import { useRef } from "react";
import { useFormStatus } from "react-dom";
import { Arrow } from "./bits";
import { cx, inputCls } from "@/components/ui";

function SendButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      disabled={disabled || pending}
      className="os-pill inline-flex items-center gap-3 rounded-full bg-accent-500 py-2.5 pl-6 pr-4 text-[15px] font-semibold text-[#030d11] transition-colors hover:bg-accent-400 disabled:pointer-events-none disabled:opacity-50"
    >
      {pending ? "Sending…" : "Send to Claude"}
      <Arrow className="text-[#030d11]" />
    </button>
  );
}

/** Message box on the Team page: pick who it's for, type, send. Ctrl+Enter sends. */
export function DirectForm({
  action,
  recipients,
  defaultTo,
  linked,
}: {
  action: (fd: FormData) => Promise<void>;
  recipients: { name: string; color: string; hint: string }[];
  defaultTo: string;
  linked: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  return (
    <form
      ref={formRef}
      action={async (fd) => {
        await action(fd);
        formRef.current?.reset();
      }}
      className="space-y-3"
    >
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Who is this for">
        {recipients.map((r) => (
          <label key={r.name} title={r.hint} className="cursor-pointer">
            <input type="radio" name="to" value={r.name} defaultChecked={r.name === defaultTo} className="peer sr-only" />
            <span
              className={cx(
                "flex items-center gap-1.5 rounded-full px-3 py-1 text-xs text-zinc-400 ring-1 ring-ink-600 transition-colors hover:text-white",
                "peer-checked:bg-white peer-checked:text-[#030d11] peer-checked:ring-white peer-focus-visible:ring-accent-500",
              )}
            >
              <span className="inline-block size-1.5" style={{ background: r.color }} />
              {r.name}
            </span>
          </label>
        ))}
      </div>
      <textarea
        name="text"
        required
        rows={3}
        disabled={!linked}
        placeholder={
          linked
            ? "Tell Claude or a department what to do. Example: Find 20 no-website roofers around Gastonia and add them to my call list."
            : "Link Claude in Settings first, then you can message your team from here."
        }
        className={cx(inputCls, "min-h-24 resize-y text-[15px]")}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            formRef.current?.requestSubmit();
          }
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-zinc-500">Ctrl+Enter sends. Spending, first contact, contracts and sites going live still wait for your OK.</p>
        <SendButton disabled={!linked} />
      </div>
    </form>
  );
}
