"use server";

import { and, eq, notInArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { companies, contacts, deals, PROJECT_STAGES, projects, projectSteps, type ProjectStage } from "@/db/schema";
import { logChange } from "./change-log";
import { createProjectWithSteps } from "./delivery";
import { findPreviewLink } from "./google-links";
import { fullName } from "./format";

function refresh() {
  revalidatePath("/", "layout");
}

export async function newProject(fd: FormData) {
  const contactId = Number(fd.get("contactId")) || null;
  const c = contactId ? await db.query.contacts.findFirst({ where: eq(contacts.id, contactId) }) : null;
  const co = c?.companyId ? await db.query.companies.findFirst({ where: eq(companies.id, c.companyId) }) : null;
  const name = String(fd.get("name") ?? "").trim() || co?.name || (c ? fullName(c) : "New site");
  const id = await createProjectWithSteps({ name, contactId: c?.id ?? null, companyId: c?.companyId ?? null, dealId: null, previewUrl: findPreviewLink(c?.notes) || null });
  await logChange({ entity: "project", entityId: id, label: name, field: "created" });
  refresh();
}

export async function toggleStep(id: number) {
  const s = await db.query.projectSteps.findFirst({ where: eq(projectSteps.id, id) });
  if (!s) return;
  await db.update(projectSteps).set({ doneAt: s.doneAt ? null : new Date() }).where(eq(projectSteps.id, id));
  refresh();
}

export async function addStep(projectId: number, stage: ProjectStage, fd: FormData) {
  const title = String(fd.get("title") ?? "").trim();
  if (!title || !PROJECT_STAGES.includes(stage)) return;
  await db.insert(projectSteps).values({ projectId, stage, title, position: 99 });
  refresh();
}

export async function removeStep(id: number) {
  await db.delete(projectSteps).where(eq(projectSteps.id, id));
  refresh();
}

/** Moves a project to another stage. Going live needs your OK first. */
export async function moveProject(id: number, stage: ProjectStage) {
  const p = await db.query.projects.findFirst({ where: eq(projects.id, id) });
  if (!p || !PROJECT_STAGES.includes(stage)) return;
  if (stage === "live" && !p.approvedAt) return;
  await db.update(projects).set({ stage, updatedAt: new Date() }).where(eq(projects.id, id));
  await logChange({ entity: "project", entityId: id, label: p.name, field: "stage", before: p.stage, after: stage });
  refresh();
}

export async function approveGoLive(id: number) {
  const p = await db.query.projects.findFirst({ where: eq(projects.id, id) });
  if (!p) return;
  const approvedAt = p.approvedAt ? null : new Date();
  await db.update(projects).set({ approvedAt, updatedAt: new Date() }).where(eq(projects.id, id));
  if (approvedAt) await db.update(projectSteps).set({ doneAt: approvedAt }).where(and(eq(projectSteps.projectId, id), eq(projectSteps.title, "Your OK to launch")));
  await logChange({ entity: "project", entityId: id, label: p.name, field: approvedAt ? "approved to go live" : "approval removed" });
  refresh();
}

export async function saveProjectLinks(id: number, fd: FormData) {
  const v = (k: string) => String(fd.get(k) ?? "").trim() || null;
  await db.update(projects).set({ previewUrl: v("previewUrl"), liveUrl: v("liveUrl"), notes: v("notes"), updatedAt: new Date() }).where(eq(projects.id, id));
  refresh();
}

export async function deleteProject(id: number) {
  await db.delete(projects).where(eq(projects.id, id));
  refresh();
}

/** Starts a project for every won deal that doesn't have one yet. */
export async function projectsFromWonDeals() {
  const have = (await db.select({ d: projects.dealId }).from(projects)).map((r) => r.d).filter((d): d is number => d != null);
  const won = await db
    .select({ d: deals, company: companies.name, notes: contacts.notes })
    .from(deals)
    .leftJoin(companies, eq(companies.id, deals.companyId))
    .leftJoin(contacts, eq(contacts.id, deals.contactId))
    .where(and(eq(deals.stage, "won"), have.length ? notInArray(deals.id, have) : undefined));
  for (const { d, company, notes } of won) {
    await createProjectWithSteps({ name: company ?? d.name, contactId: d.contactId, companyId: d.companyId, dealId: d.id, previewUrl: findPreviewLink(notes) || null });
  }
  refresh();
}
