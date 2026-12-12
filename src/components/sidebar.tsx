"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { Icon } from "./icons";
import { cx } from "./ui";
import { BridgeLogo } from "./os/logo";
import { HUBS, PINNED, ALL_PAGES, hubFor, matches } from "@/lib/nav";

export function Sidebar({
  dueCount,
  needsOk,
  version,
  update,
}: {
  dueCount: number;
  needsOk: number;
  appName: string;
  version: string;
  update: string | null;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchRef = useRef<HTMLInputElement>(null);
  const current = hubFor(pathname);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <aside className="sticky top-0 hidden h-screen md:flex w-60 shrink-0 flex-col border-r border-ink-700 bg-ink-900/75 px-3 py-5 backdrop-blur-md">
      <Link href="/" className="mb-6 px-2" aria-label="Rapport OS dashboard">
        <BridgeLogo />
      </Link>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const q = searchRef.current?.value.trim();
          router.push(q ? `/contacts?q=${encodeURIComponent(q)}` : "/contacts");
        }}
        className="relative mb-4"
      >
        <Icon name="search" className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-zinc-500" />
        <input
          ref={searchRef}
          placeholder="Search contacts…"
          className="w-full rounded-full bg-ink-850/80 py-2 pl-8 pr-10 text-sm text-zinc-100 ring-1 ring-inset ring-ink-700 placeholder:text-zinc-500 focus:outline-none focus:ring-accent-500"
        />
        <kbd className="pointer-events-none absolute right-2 top-2 rounded bg-ink-700 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
          ⌘K
        </kbd>
      </form>

      <nav className="os-scroll -mx-1 min-h-0 flex-1 space-y-px overflow-y-auto px-1">
        <SideLink href="/" label="Dashboard" icon="dashboard" active={pathname === "/"} badge={needsOk > 0 ? { n: needsOk, strong: true } : undefined} />
        <SideLink href="/tasks" label="Tasks" icon="check" active={matches(pathname, "/tasks")} badge={dueCount > 0 ? { n: dueCount } : undefined} />
        <div className="os-label mb-1 mt-4 px-2 text-zinc-500">/ Pinned</div>
        {PINNED.map((href) => {
          const pg = ALL_PAGES.find((p) => p.href === href);
          return pg ? <SideLink key={href} href={href} label={pg.label} icon={pg.icon} active={matches(pathname, href)} /> : null;
        })}
        <div className="os-label mb-1 mt-4 px-2 text-zinc-500">/ Areas</div>
        {HUBS.map((h) => {
          const inHub = current?.id === h.id;
          return (
            <div key={h.id}>
              <Link
                href={`/hub/${h.id}`}
                className={cx(
                  "flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm font-medium transition-colors",
                  inHub ? "text-white" : "text-zinc-300 hover:bg-ink-850 hover:text-white",
                )}
              >
                <span className="size-2.5 rounded-[3px]" style={{ background: h.color }} />
                <span className="flex-1">{h.label}</span>
                <span className="font-mono text-[10px] text-zinc-600">{h.pages.length}</span>
              </Link>
              {inHub && (
                <div className="mb-1 ml-[13px] space-y-px border-l border-ink-700 pl-2">
                  {h.pages.map((p) => (
                    <SideLink key={p.href} href={p.href} label={p.label} icon={p.icon} active={matches(pathname, p.href)} small />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </nav>
      {update && (
        <a
          href={`https://github.com/huntermauroj-stack/crm-platform/releases/download/v${update}/Rapport-Setup-${update}.exe`}
          target="_blank"
          rel="noreferrer"
          className="mx-1 mb-2 rounded-lg bg-accent-500/15 px-3 py-2 text-xs text-accent-200 ring-1 ring-accent-500/30 hover:bg-accent-500/25"
          title="Rapport downloads updates in the background and asks to restart. If it hasn't, click to download the installer."
        >
          <span className="font-medium">Update available: {update}</span>
          <span className="block text-[11px] text-accent-300/80">Restart Rapport to install, or click to download</span>
        </a>
      )}
      <div className="px-2 pt-3 text-[11px] text-zinc-600">
        Rapport OS · data stays on this PC
        <span className="block">
          Version {version} · Alt shows the menu (Help → Check for updates)
        </span>
      </div>
    </aside>
  );
}

function SideLink({
  href,
  label,
  icon,
  active,
  badge,
  small,
}: {
  href: string;
  label: string;
  icon: Parameters<typeof Icon>[0]["name"];
  active: boolean;
  badge?: { n: number; strong?: boolean };
  small?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cx(
        "flex items-center gap-2.5 rounded-lg px-2 text-sm transition-colors",
        small ? "py-1" : "py-[5px]",
        active
          ? "bg-gradient-to-r from-accent-500/15 to-transparent text-white shadow-[inset_2px_0_0_var(--color-accent-500)]"
          : "text-zinc-400 hover:bg-ink-850 hover:text-zinc-100",
      )}
    >
      <Icon name={icon} className={cx("size-4", active ? "text-accent-400" : "text-zinc-500")} />
      <span className="flex-1">{label}</span>
      {badge &&
        (badge.strong ? (
          <span className="rounded-full bg-accent-500 px-2 text-[11px] font-bold text-[#030d11]">{badge.n}</span>
        ) : (
          <span className="rounded-full bg-accent-500/20 px-1.5 text-[11px] font-semibold text-accent-300">{badge.n}</span>
        ))}
    </Link>
  );
}
