import "server-only";
import { db } from "@/db";
import { PROJECT_STAGES, projects, projectSteps } from "@/db/schema";
import { DEFAULT_STEPS } from "./delivery-defs";

/** Creates a delivery project with the standard checklist. */
export async function createProjectWithSteps(input: { name: string; contactId: number | null; companyId: number | null; dealId: number | null; previewUrl?: string | null }) {
  const due = new Date();
  due.setDate(due.getDate() + 14);
  const [p] = await db
    .insert(projects)
    .values({ name: input.name, contactId: input.contactId, companyId: input.companyId, dealId: input.dealId, previewUrl: input.previewUrl ?? null, dueAt: due })
    .returning({ id: projects.id });
  const steps = PROJECT_STAGES.flatMap((stage) => DEFAULT_STEPS[stage].map((title, i) => ({ projectId: p.id, stage, title, position: i })));
  await db.insert(projectSteps).values(steps);
  return p.id;
}
