import Link from "next/link";
import { notFound } from "next/navigation";
import { Icon } from "@/components/icons";
import { HUBS } from "@/lib/nav";

export async function generateMetadata({ params }: PageProps<"/hub/[id]">) {
  const { id } = await params;
  return { title: HUBS.find((h) => h.id === id)?.label ?? "Area" };
}

export default async function HubPage({ params }: PageProps<"/hub/[id]">) {
  const { id } = await params;
  const hub = HUBS.find((h) => h.id === id);
  if (!hub) notFound();
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <Link href="/" className="os-label text-zinc-400 hover:text-white">← Dashboard</Link>
        <h1 className="mt-2 text-4xl font-black tracking-tight" style={{ color: hub.color }}>{hub.label}</h1>
        <p className="mt-1 text-zinc-400">{hub.blurb}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {hub.pages.map((p) => (
          <Link
            key={p.href}
            href={p.href}
            className="group rounded-2xl bg-ink-900/70 p-5 ring-1 ring-ink-700 backdrop-blur-md transition hover:-translate-y-0.5 hover:bg-ink-850 hover:ring-[var(--c)]"
            style={{ "--c": hub.color } as React.CSSProperties}
          >
            <Icon name={p.icon} className="size-6" style={{ color: hub.color }} />
            <div className="mt-3 text-lg font-bold text-white">{p.label}</div>
            <div className="text-sm text-zinc-400">{p.hint}</div>
          </Link>
        ))}
      </div>
      <div>
        <div className="os-label mb-2 text-zinc-500">/ Other areas</div>
        <div className="flex flex-wrap gap-2">
          {HUBS.filter((h) => h.id !== hub.id).map((h) => (
            <Link key={h.id} href={`/hub/${h.id}`} className="rounded-full px-4 py-2 text-sm text-zinc-300 ring-1 ring-ink-700 hover:ring-ink-600">
              <span className="mr-2 inline-block size-2 rounded-[2px]" style={{ background: h.color }} />
              {h.label}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
