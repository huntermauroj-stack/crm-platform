"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "./icons";
import { cx } from "./ui";
import { BridgeLogo } from "./os/logo";
import { HUBS } from "@/lib/nav";

/** The five things Hunter reaches for most on the phone; everything else lives under More. */
const TABS: { href: string; label: string; icon: IconName }[] = [
  { href: "/", label: "Home", icon: "dashboard" },
  { href: "/lists", label: "Call", icon: "phone" },
  { href: "/contacts", label: "Contacts", icon: "users" },
  { href: "/tasks", label: "Tasks", icon: "check" },
];

const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

/** Phone-only chrome: a slim top bar, a bottom tab bar and a full-menu drawer. Hidden from md up, where the sidebar shows. */
export function MobileNav({ dueCount, needsOk, version }: { dueCount: number; needsOk: number; version: string }) {
  const pathname = usePathname();
  const router = useRouter();
  // Remembers which page the menu was opened on, so it closes itself after navigating.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (v: boolean) => setOpenOn(v ? pathname : null);
  const [q, setQ] = useState("");

  useEffect(() => {
    // Only on the phone (served over https by Tailscale): shows "Can't reach your PC" instead of a browser error.
    if (location.protocol === "https:" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  useEffect(() => {
    document.documentElement.style.overflow = open ? "hidden" : "";
  }, [open]);

  return (
    <>
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-ink-700 bg-ink-900/85 px-4 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] backdrop-blur-md md:hidden">
        <Link href="/" aria-label="Rapport OS dashboard">
          <BridgeLogo />
        </Link>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          className="relative grid size-10 place-items-center rounded-full text-zinc-200 ring-1 ring-ink-600 active:bg-ink-800"
        >
          <Icon name="menu" className="size-5" />
          {needsOk > 0 && <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-accent-500" />}
        </button>
      </header>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-ink-700 bg-ink-900/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
      >
        {TABS.map((t) => {
          const active = isActive(pathname, t.href);
          return (
            <Link
              key={t.href}
              href={t.href}
              className={cx(
                "relative flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium",
                active ? "text-white" : "text-zinc-500",
              )}
            >
              <Icon name={t.icon} className={cx("size-5", active && "text-accent-400")} />
              {t.label}
              {t.href === "/" && needsOk > 0 && (
                <span className="absolute left-1/2 top-1.5 ml-2 rounded-full bg-accent-500 px-1.5 text-[10px] font-bold text-[#030d11]">{needsOk}</span>
              )}
              {t.href === "/tasks" && dueCount > 0 && (
                <span className="absolute left-1/2 top-1.5 ml-2 rounded-full bg-accent-500/25 px-1.5 text-[10px] font-semibold text-accent-200">{dueCount}</span>
              )}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={cx("flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium", open ? "text-white" : "text-zinc-500")}
        >
          <Icon name="menu" className="size-5" />
          More
        </button>
      </nav>

      {open && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
          <div className="os-rise absolute inset-y-0 right-0 flex w-[86%] max-w-sm flex-col border-l border-ink-700 bg-ink-900/95 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] backdrop-blur-md">
            <div className="flex items-center justify-between px-4 py-3">
              <BridgeLogo />
              <button type="button" onClick={() => setOpen(false)} aria-label="Close menu" className="grid size-10 place-items-center rounded-full text-zinc-300 ring-1 ring-ink-600">
                <Icon name="x" className="size-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                router.push(q.trim() ? `/contacts?q=${encodeURIComponent(q.trim())}` : "/contacts");
                setOpen(false);
              }}
              className="relative mx-4 mb-2"
            >
              <Icon name="search" className="pointer-events-none absolute left-3 top-3 size-4 text-zinc-500" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                type="search"
                enterKeyHint="search"
                placeholder="Search contacts…"
                className="w-full rounded-full bg-ink-850/80 py-2.5 pl-9 pr-4 text-base text-zinc-100 ring-1 ring-inset ring-ink-700 placeholder:text-zinc-500 focus:outline-none focus:ring-accent-500"
              />
            </form>
            <div className="os-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-4">
              {[{ href: "/", label: "Dashboard", icon: "dashboard" as IconName }, { href: "/tasks", label: "Tasks", icon: "check" as IconName }].map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cx("flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px]", isActive(pathname, item.href) ? "bg-accent-500/15 text-white" : "text-zinc-300 active:bg-ink-800")}
                >
                  <Icon name={item.icon} className="size-5 text-zinc-500" />
                  <span className="flex-1">{item.label}</span>
                </Link>
              ))}
              {HUBS.map((h) => (
                <div key={h.id}>
                  <Link href={`/hub/${h.id}`} className="os-label mb-1 mt-5 flex items-center gap-2 px-3 text-zinc-400">
                    <span className="size-2.5 rounded-[3px]" style={{ background: h.color }} /> {h.label}
                  </Link>
                  {h.pages.map((item) => {
                    const active = isActive(pathname, item.href);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={cx("flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px]", active ? "bg-accent-500/15 text-white" : "text-zinc-300 active:bg-ink-800")}
                      >
                        <Icon name={item.icon} className={cx("size-5", active ? "text-accent-400" : "text-zinc-500")} />
                        <span className="flex-1">{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
              ))}
              <p className="px-3 pt-5 text-[11px] text-zinc-600">Rapport OS · Version {version} · data lives on your PC</p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
