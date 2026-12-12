"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { loadChief, resetChief, sendToChief, type ChiefRow } from "@/lib/chief-actions";
import { cx } from "@/components/ui";

/** Floating chat with the Chief of staff, on every page. Typed only. Enter sends, Shift+Enter is a new line. */
export function ChiefPanel() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<ChiefRow[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) loadChief().then(setRows).catch(() => {});
  }, [open]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if ((e.ctrlKey || e.metaKey) && e.key === "/") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [rows, pending, open]);

  function send() {
    const t = text.trim();
    if (!t || pending) return;
    setError(null);
    setText("");
    setRows((r) => [...r, { id: -Date.now(), role: "user", text: t, delegations: [], at: Date.now() }]);
    start(async () => {
      const res = await sendToChief(t, pathname);
      if (!res.ok) setError(res.error ?? "Something went wrong.");
      setRows(await loadChief());
    });
  }

  return (
    <>
      {!open && (
        <button
          onClick={() => setOpen(true)}
          title="Chief of staff (Ctrl+/)"
          className="os-pill fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-accent-500 px-4 py-2.5 text-sm font-semibold text-[#030d11] shadow-[0_10px_30px_-8px_rgba(255,121,27,0.8)] transition-colors hover:bg-accent-400 max-md:bottom-20"
        >
          <span className="inline-block size-2 rounded-full bg-[#030d11]" />
          Chief of staff
        </button>
      )}
      {open && (
        <section className="fixed bottom-5 right-5 z-40 flex h-[min(640px,calc(100vh-2.5rem))] w-[min(420px,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-xl bg-ink-900/95 ring-1 ring-accent-500/30 backdrop-blur-md shadow-[0_20px_60px_-20px_rgba(255,121,27,0.5)] max-md:bottom-20">
          <header className="flex items-center justify-between gap-2 border-b border-ink-700 px-4 py-3">
            <div>
              <p className="os-label text-accent-400">/ Chief of staff</p>
              <p className="text-xs text-zinc-500">Duet · hands work to your project manager and departments</p>
            </div>
            <div className="flex items-center gap-1 text-xs text-zinc-500">
              {rows.length > 0 && (
                <button
                  onClick={() => {
                    setRows([]);
                    void resetChief();
                  }}
                  className="rounded px-2 py-1 hover:text-white"
                >
                  Clear
                </button>
              )}
              <button onClick={() => setOpen(false)} className="whitespace-nowrap rounded px-2 py-1 hover:text-white" aria-label="Close">
                Close ✕
              </button>
            </div>
          </header>

          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm">
            {rows.length === 0 && !pending && (
              <div className="space-y-2 text-zinc-400">
                <p>Ask what needs your OK, how today is going, or tell me what to get done. I&apos;ll hand it to the right department.</p>
                <p className="text-xs text-zinc-500">Try: &ldquo;Have Lead Finder pull 20 no-website roofers around Gastonia.&rdquo;</p>
              </div>
            )}
            {rows.map((m) => (
              <div key={m.id} className={cx("flex flex-col", m.role === "user" ? "items-end" : "items-start")}>
                <div
                  className={cx(
                    "max-w-[90%] whitespace-pre-wrap rounded-2xl px-3 py-2",
                    m.role === "user" ? "bg-accent-500 text-[#030d11]" : "bg-ink-800 text-zinc-100 ring-1 ring-ink-700",
                  )}
                >
                  {m.text}
                </div>
                {m.delegations.map((d, i) => (
                  <div key={i} className={cx("mt-1 max-w-[90%] rounded-lg px-2.5 py-1.5 text-xs ring-1", d.ok ? "text-lime-300 ring-lime-400/30" : "text-red-300 ring-red-400/30")}>
                    {d.ok ? `Sent to ${d.to}. Answers show in your project chat.` : `Not sent to ${d.to}: ${d.error}`}
                    <div className="mt-0.5 text-zinc-400">{d.task.length > 160 ? `${d.task.slice(0, 160)}…` : d.task}</div>
                  </div>
                ))}
              </div>
            ))}
            {pending && <p className="text-xs text-zinc-500">Duet is thinking…</p>}
            {error && (
              <p className="text-xs text-red-400">
                {error}{" "}
                {/key|Settings/i.test(error) && (
                  <Link href="/settings" className="underline">
                    Open Settings
                  </Link>
                )}
              </p>
            )}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
            className="border-t border-ink-700 p-3"
          >
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              rows={2}
              autoFocus
              placeholder="Type to your chief of staff…"
              className="w-full resize-none rounded-lg bg-ink-900/80 px-3 py-2 text-sm text-zinc-100 ring-1 ring-inset ring-ink-600 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-accent-500"
            />
            <div className="mt-2 flex items-center justify-between">
              <span className="text-[11px] text-zinc-500">Enter sends · Ctrl+/ opens or closes</span>
              <button disabled={pending || !text.trim()} className="rounded-full bg-accent-500 px-4 py-1.5 text-sm font-semibold text-[#030d11] hover:bg-accent-400 disabled:opacity-50">
                Send
              </button>
            </div>
          </form>
        </section>
      )}
    </>
  );
}
