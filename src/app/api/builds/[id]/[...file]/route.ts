import fs from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { builds } from "@/db/schema";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

/** Serves a build's files so the preview opens inside Rapport: /api/builds/12/index.html. Stays inside the build folder. */
export async function GET(_req: Request, ctx: RouteContext<"/api/builds/[id]/[...file]">) {
  const { id, file } = await ctx.params;
  const [b] = await db.select().from(builds).where(eq(builds.id, Number(id)));
  if (!b) return new Response("Not found", { status: 404 });
  const root = path.resolve(b.folder);
  const target = path.resolve(root, ...file.map((f) => decodeURIComponent(f)));
  if (target !== root && !target.startsWith(root + path.sep)) return new Response("Not found", { status: 404 });
  try {
    const data = await fs.readFile(target);
    return new Response(new Uint8Array(data), {
      headers: {
        "content-type": TYPES[path.extname(target).toLowerCase()] ?? "application/octet-stream",
        "cache-control": "no-store",
        // A built page runs in its own sandboxed origin, so its scripts can't reach Rapport's data or actions.
        "content-security-policy": "sandbox allow-scripts allow-forms allow-popups allow-modals",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
