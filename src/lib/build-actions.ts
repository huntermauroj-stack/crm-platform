"use server";

import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { and, desc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { builds, projects } from "@/db/schema";
import { cancelBuild, checkAstra, enqueueBuild, newBuildFolder, waitForBuildStop } from "./builds";
import { writeConfig } from "./config";
import { isLocalRequest } from "./phone-access";

function refresh() {
  revalidatePath("/builds");
}

export async function startBuild(fd: FormData) {
  const title = String(fd.get("title") ?? "").trim().slice(0, 120);
  const brief = String(fd.get("brief") ?? "").trim();
  if (!title || !brief) return;
  const prefer = fd.get("prefer") === "claude" ? "claude" : "auto";
  const e = String(fd.get("effort"));
  const effort = e === "low" || e === "medium" ? e : "high";
  const projectId = Number(fd.get("projectId")) || null;
  // A double click (or a resent form) shouldn't start the same build twice.
  const [last] = await db.select().from(builds).orderBy(desc(builds.id)).limit(1);
  if (last && last.title === title && last.brief === brief && Date.now() - last.createdAt.getTime() < 60_000) return;
  const project = projectId ? await db.query.projects.findFirst({ where: eq(projects.id, projectId) }) : null;
  const folder = newBuildFolder(title);
  const [b] = await db
    .insert(builds)
    .values({ title, brief, prefer, effort, folder, projectId: project?.id ?? null })
    .returning({ id: builds.id })
    .catch((e) => {
      // Release the reservation only if the folder is still empty.
      try {
        fs.rmdirSync(folder);
      } catch {}
      throw e;
    });
  enqueueBuild(b.id);
  refresh();
}

export async function retryBuild(id: number) {
  const [b] = await db.select().from(builds).where(eq(builds.id, id));
  if (!b || b.status === "queued" || b.status === "running") return;
  if (b.status === "cancelled") await waitForBuildStop(id);
  const [queued] = await db.update(builds).set({ status: "queued", progress: null, error: null, finishedAt: null })
    .where(and(eq(builds.id, id), eq(builds.status, b.status))).returning({ id: builds.id });
  if (!queued) return;
  enqueueBuild(id);
  refresh();
}

/** Runs a revision brief on an existing build, in the same folder. */
export async function reviseBuild(id: number, fd: FormData) {
  const brief = String(fd.get("brief") ?? "").trim();
  if (!brief) return;
  const [b] = await db.select().from(builds).where(eq(builds.id, id));
  if (!b || b.status === "queued" || b.status === "running" || !fs.existsSync(b.folder)) return;
  const [last] = await db.select().from(builds).orderBy(desc(builds.id)).limit(1);
  if (last && last.revisionOf === id && last.brief === brief && Date.now() - last.createdAt.getTime() < 60_000) return;
  const base = b.title.replace(/ · revision \d+$/, "");
  const count = await db.select({ id: builds.id }).from(builds).where(eq(builds.folder, b.folder));
  const e = String(fd.get("effort"));
  const effort = e === "low" || e === "high" ? e : "medium";
  const [r] = await db
    .insert(builds)
    .values({ title: `${base} · revision ${count.length}`, brief, prefer: b.prefer, effort, folder: b.folder, projectId: b.projectId, revisionOf: id })
    .returning({ id: builds.id });
  enqueueBuild(r.id);
  refresh();
}

export async function stopBuild(id: number) {
  await cancelBuild(id);
  refresh();
}

export async function deleteBuild(id: number) {
  const [b] = await db.select().from(builds).where(eq(builds.id, id));
  if (!b || b.status === "running" || b.status === "queued") return;
  await db.delete(builds).where(eq(builds.id, id)); // the folder on disk is kept
  refresh();
}

/** Opens the build folder in File Explorer. Only from this PC, never from the phone. */
export async function openBuildFolder(id: number) {
  if (!isLocalRequest(await headers())) return;
  const [b] = await db.select().from(builds).where(eq(builds.id, id));
  if (!b || !fs.existsSync(b.folder)) return;
  const opener = process.platform === "win32" ? "explorer.exe" : process.platform === "darwin" ? "open" : "xdg-open";
  execFile(opener, [path.resolve(b.folder)], { windowsHide: false }, () => {});
}

export async function checkAstraNow() {
  await checkAstra();
  refresh();
}

export async function saveBuildsRoot(fd: FormData) {
  if (!isLocalRequest(await headers())) return;
  const v = String(fd.get("buildsRoot") ?? "").trim();
  writeConfig({ buildsRoot: v || undefined });
  refresh();
}
