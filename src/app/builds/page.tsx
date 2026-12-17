import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { db } from "@/db";
import { projects, type Build } from "@/db/schema";
import { aiConfigured, BUILD_FALLBACK_MODEL } from "@/lib/ai";
import { ASTRA_MODEL, buildFiles, buildsRoot, recentBuilds, resumeBuilds } from "@/lib/builds";
import { checkAstraNow, deleteBuild, openBuildFolder, retryBuild, reviseBuild, saveBuildsRoot, startBuild, stopBuild } from "@/lib/build-actions";
import { readConfig } from "@/lib/config";
import { isLocalRequest } from "@/lib/phone-access";
import { relative } from "@/lib/format";
import { AutoRefresh } from "@/components/auto-refresh";
import { Badge, Button, Card, cx, Empty, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";

export const metadata = { title: "Builds" };
export const dynamic = "force-dynamic";

const STATUS: Record<Build["status"], { label: string; cls: string }> = {
  queued: { label: "Waiting", cls: "text-zinc-300" },
  running: { label: "Building", cls: "text-accent-400" },
  done: { label: "Ready to review", cls: "text-lime-300" },
  failed: { label: "Failed", cls: "text-red-400" },
  cancelled: { label: "Stopped", cls: "text-zinc-500" },
};

function kb(n: number) {
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export default async function BuildsPage({ searchParams }: PageProps<"/builds">) {
  await resumeBuilds();
  const sp = await searchParams;
  const projectId = Number(Array.isArray(sp.projectId) ? sp.projectId[0] : sp.projectId) || null;
  const [rows, projectList] = await Promise.all([recentBuilds(), db.select({ id: projects.id, name: projects.name }).from(projects).orderBy(desc(projects.createdAt)).limit(50)]);
  const project = projectId ? await db.query.projects.findFirst({ where: eq(projects.id, projectId) }) : null;
  const cfg = readConfig();
  const astra = cfg.astraStatus;
  const local = isLocalRequest(await headers(), "GET");
  const busy = rows.some((r) => r.status === "running" || r.status === "queued");

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <AutoRefresh active={busy} />
      <PageHeader
        title="Builds"
        subtitle="Website and 3D builds. GPT Astra 6.3 builds them on this PC through Codex (your ChatGPT plan, no per-use bill). If Astra can't run, Claude builds it instead. Every build waits for your review; nothing goes live from here."
      />

      <Card
        title="Builder status"
        action={
          <form action={checkAstraNow}>
            <Button size="sm">Check Astra</Button>
          </form>
        }
      >
        <div className="grid gap-3 px-4 py-3 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs text-zinc-500">Astra ({ASTRA_MODEL} via Codex)</p>
            <p className={cx("mt-0.5", astra ? (astra.ok ? "text-lime-300" : "text-amber-300") : "text-zinc-400")}>
              {astra ? (astra.ok ? "Ready: signed in with ChatGPT" : astra.detail) : "Not checked yet. Press Check Astra."}
            </p>
            {astra && <p className="text-xs text-zinc-500">Checked {relative(new Date(astra.at))}. Runs only while this PC is on. ChatGPT plan ends around mid-January.</p>}
          </div>
          <div>
            <p className="text-xs text-zinc-500">Fallback (Claude)</p>
            <p className={cx("mt-0.5", aiConfigured() ? "text-lime-300" : "text-amber-300")}>
              {aiConfigured() ? <>Ready: {BUILD_FALLBACK_MODEL}</> : "No Anthropic key. Add one in Settings."}
            </p>
            <p className="text-xs text-zinc-500">Writes one index.html. Other AI jobs in Rapport stay on Sonnet and Haiku.</p>
          </div>
        </div>
        {local && (
          <form action={saveBuildsRoot} className="flex flex-wrap items-end gap-2 border-t border-ink-700 px-4 py-3">
            <Field label="Builds are saved in" className="min-w-0 flex-1">
              <Input name="buildsRoot" defaultValue={cfg.buildsRoot ?? ""} placeholder={buildsRoot()} />
            </Field>
            <Button size="sm">Save</Button>
          </form>
        )}
      </Card>

      <Card title="New build">
        <form action={startBuild} className="space-y-3 p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Name" className="sm:col-span-2">
              <Input name="title" required maxLength={120} defaultValue={project ? `${project.name} site` : ""} placeholder="Harbor Pine Plumbing preview" />
            </Field>
            <Field label="Client project (optional)">
              <Select name="projectId" defaultValue={project?.id ?? ""}>
                <option value="">None</option>
                {projectList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Brief">
            <Textarea
              name="brief"
              required
              rows={10}
              placeholder={
                "Business name, trade, town, owner's name, phone, services, service area, Google rating and real review quotes, colors or style you want, and the one interactive or 3D piece it should have.\nOnly facts here end up on the site."
              }
            />
          </Field>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Builder">
              <Select name="prefer" defaultValue="auto">
                <option value="auto">Astra (Claude if Astra can&apos;t run)</option>
                <option value="claude">Claude only</option>
              </Select>
            </Field>
            <Field label="Effort">
              <Select name="effort" defaultValue="high">
                <option value="high">High: site builds and 3D</option>
                <option value="medium">Medium: small changes</option>
                <option value="low">Low: quick fixes</option>
              </Select>
            </Field>
            <Button variant="primary" className="ml-auto">
              Start build
            </Button>
          </div>
          <p className="text-xs text-zinc-500">A site build usually takes 5 to 30 minutes. You can keep using Rapport; this page updates on its own.</p>
        </form>
      </Card>

      <Card title="Builds">
        {rows.length === 0 ? (
          <Empty title="No builds yet">Start one above.</Empty>
        ) : (
          <ul className="divide-y divide-ink-700">
            {rows.map((b) => {
              const files = b.status === "done" ? buildFiles(b.folder) : [];
              const page = files.find((f) => f.name === "index.html") ?? files.find((f) => f.name.endsWith(".html"));
              const st = STATUS[b.status];
              return (
                <li key={b.id} id={`b${b.id}`} className="scroll-mt-6 space-y-2 px-4 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-white">{b.title}</p>
                      <p className="text-xs text-zinc-500">
                        {relative(b.createdAt)}
                        {b.engine && <> · built by {b.engine === "astra" ? "Astra" : "Claude"}</>}
                        {b.prefer === "auto" && !b.engine && <> · Astra first</>}
                        {b.prefer === "claude" && <> · Claude only</>} · effort {b.effort}
                      </p>
                      <p className="mt-0.5 break-all font-mono text-[11px] text-zinc-500">{b.folder}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cx("text-sm font-medium", st.cls)}>{st.label}</span>
                      {page && (
                        <a href={`/api/builds/${b.id}/${encodeURIComponent(page.name)}`} target="_blank" rel="noreferrer">
                          <Button size="sm" variant="primary">
                            Open preview
                          </Button>
                        </a>
                      )}
                      {local && (
                        <form action={openBuildFolder.bind(null, b.id)}>
                          <Button size="sm">Open folder</Button>
                        </form>
                      )}
                      {(b.status === "running" || b.status === "queued") && (
                        <form action={stopBuild.bind(null, b.id)}>
                          <Button size="sm" variant="danger">
                            Stop
                          </Button>
                        </form>
                      )}
                      {(b.status === "failed" || b.status === "cancelled" || b.status === "done") && (
                        <form action={retryBuild.bind(null, b.id)}>
                          <Button size="sm">{b.status === "done" ? "Build again" : "Retry"}</Button>
                        </form>
                      )}
                      {b.status !== "running" && b.status !== "queued" && (
                        <form action={deleteBuild.bind(null, b.id)}>
                          <Button size="sm" variant="ghost" title="Removes it from this list. The folder stays on your PC.">
                            Remove
                          </Button>
                        </form>
                      )}
                    </div>
                  </div>
                  {b.status === "done" && (
                    <details className="rounded-lg ring-1 ring-ink-700">
                      <summary className="cursor-pointer px-3 py-2 text-sm text-zinc-300 hover:text-white">Revise this build</summary>
                      <form action={reviseBuild.bind(null, b.id)} className="space-y-2 border-t border-ink-700 p-3">
                        <Textarea name="brief" required rows={6} placeholder="Paste the revision brief. Astra edits this same site in place and changes only what it asks for." />
                        <div className="flex flex-wrap items-end gap-3">
                          <Field label="Effort">
                            <Select name="effort" defaultValue="medium">
                              <option value="high">High</option>
                              <option value="medium">Medium: small changes</option>
                              <option value="low">Low: quick fixes</option>
                            </Select>
                          </Field>
                          <Button variant="primary" className="ml-auto">
                            Start revision
                          </Button>
                        </div>
                      </form>
                    </details>
                  )}
                  {b.progress && <p className="text-sm text-accent-300">{b.progress}</p>}
                  {b.error && <p className="text-sm text-red-400">{b.error}</p>}
                  {b.fallbackReason && b.engine === "claude" && <Badge>Astra not used: {b.fallbackReason}</Badge>}
                  {b.result && <p className="whitespace-pre-wrap rounded-lg bg-ink-900/60 p-3 text-sm text-zinc-300 ring-1 ring-ink-700">{b.result.slice(0, 1500)}</p>}
                  {files.length > 0 && (
                    <p className="text-xs text-zinc-500">
                      Files:{" "}
                      {files.map((f, i) => (
                        <span key={f.name}>
                          {i > 0 && ", "}
                          <a className="hover:text-accent-400" href={`/api/builds/${b.id}/${encodeURIComponent(f.name)}`} target="_blank" rel="noreferrer">
                            {f.name}
                          </a>{" "}
                          ({kb(f.size)})
                        </span>
                      ))}
                    </p>
                  )}
                  {b.log && (b.status === "failed" || b.status === "running") && (
                    <details className="text-xs">
                      <summary className="cursor-pointer text-zinc-500 hover:text-zinc-300">Builder output</summary>
                      <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-black/40 p-3 text-zinc-400">{b.log.slice(-4000)}</pre>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <p className="text-center text-xs text-zinc-500">
        Builds show up on the <Link href="/#activity" className="hover:text-white">Dashboard team feed</Link> under Delivery.
      </p>
    </div>
  );
}
