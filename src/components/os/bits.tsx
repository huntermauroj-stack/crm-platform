import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/components/ui";

/** Arrow used on Rapport OS pill buttons; it nudges forward on hover. */
export function Arrow({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className={cx("os-arrow size-4", className)}>
      <path d="M4 12h15m-6-6 6 6-6 6" />
    </svg>
  );
}

/** Big rounded button in the Darktrace-inspired style: label, then an arrow. */
export function PillLink({
  href,
  children,
  tone = "orange",
  className,
}: {
  href: string;
  children: ReactNode;
  tone?: "orange" | "white" | "dark";
  className?: string;
}) {
  const tones = {
    orange: "bg-accent-500 text-[#030d11] hover:bg-accent-400",
    white: "bg-white text-[#030d11] hover:bg-zinc-200",
    dark: "bg-[#030d11] text-white hover:bg-black",
  };
  return (
    <Link href={href} className={cx("os-pill inline-flex items-center gap-3 rounded-full py-2.5 pl-6 pr-4 text-[15px] font-medium transition-colors", tones[tone], className)}>
      {children}
      <Arrow className={tone === "orange" ? "text-[#030d11]" : "text-accent-500"} />
    </Link>
  );
}

/** Small pulsing dot that shows something is live. */
export function LiveDot({ color = "#b6f23a", live = true, className }: { color?: string; live?: boolean; className?: string }) {
  return (
    <span
      className={cx("inline-block size-2 shrink-0", live && "os-live", className)}
      style={{ background: live ? color : "#4b5a61", color: `${color}99` }}
    />
  );
}

/** Square department marker. */
export function DeptDot({ color }: { color: string }) {
  return <span className="inline-block size-2 shrink-0" style={{ background: color }} />;
}

/** Panel with a "/ LABEL" header, translucent so the globe shows through. */
export function Panel({
  label,
  count,
  right,
  children,
  className,
  glow,
  id,
}: {
  label: string;
  count?: number;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
  glow?: boolean;
  id?: string;
}) {
  return (
    <section
      id={id}
      className={cx(
        "min-w-0 rounded-lg bg-ink-900/70 ring-1 backdrop-blur-md",
        glow ? "ring-accent-500/30 shadow-[0_20px_60px_-30px_rgba(255,121,27,0.45)]" : "ring-ink-700",
        className,
      )}
    >
      <header className="flex items-center justify-between gap-3 border-b border-ink-700 px-5 py-3.5">
        <h2 className="os-label font-medium text-white">
          / {label}
          {count != null && <span className="ml-1 text-accent-500">({count})</span>}
        </h2>
        {right}
      </header>
      {children}
    </section>
  );
}
