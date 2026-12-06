import fs from "node:fs";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { contracts } from "@/db/schema";
import { contractFileName, contractPdf } from "@/lib/contract-pdf";
import { signedCopyPath } from "@/lib/contract-esign";

export async function GET(req: Request, ctx: RouteContext<"/api/contracts/[id]/pdf">) {
  const { id } = await ctx.params;
  const c = await db.query.contracts.findFirst({ where: eq(contracts.id, Number(id)) });
  if (!c) return new Response("Not found", { status: 404 });
  const wantSigned = new URL(req.url).searchParams.has("signed");
  const signedFile = signedCopyPath(c.id);
  const useSigned = wantSigned && fs.existsSync(signedFile);
  const pdf = useSigned ? fs.readFileSync(signedFile) : await contractPdf(c);
  const name = useSigned ? contractFileName(c).replace(/\.pdf$/, "-SIGNED.pdf") : contractFileName(c);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
