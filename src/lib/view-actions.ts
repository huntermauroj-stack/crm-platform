"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { savedViews } from "@/db/schema";

const KEYS = ["q", "status", "list", "sort", "town", "trade", "minScore"];

export async function saveView(page: string, fd: FormData) {
  const name = String(fd.get("viewName") ?? "").trim();
  if (!name) return;
  const p = new URLSearchParams();
  for (const k of KEYS) {
    const v = String(fd.get(k) ?? "").trim();
    if (v && !(k === "sort" && v === "recent")) p.set(k, v);
  }
  await db.insert(savedViews).values({ page, name, query: p.toString() });
  revalidatePath(`/${page}`);
}

export async function deleteView(id: number) {
  const v = await db.query.savedViews.findFirst({ where: eq(savedViews.id, id) });
  await db.delete(savedViews).where(eq(savedViews.id, id));
  if (v) revalidatePath(`/${v.page}`);
}
