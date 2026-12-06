import { eq } from "drizzle-orm";
import { db } from "@/db";
import { contracts } from "@/db/schema";
import { contractFileName, contractPdf } from "@/lib/contract-pdf";

export async function GET(_req: Request, ctx: RouteContext<"/api/contracts/[id]/pdf">) {
  const { id } = await ctx.params;
  const c = await db.query.contracts.findFirst({ where: eq(contracts.id, Number(id)) });
  if (!c) return new Response("Not found", { status: 404 });
  const pdf = await contractPdf(c);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${contractFileName(c)}"`,
      "Cache-Control": "no-store",
    },
  });
}
