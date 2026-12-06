import type { NextRequest } from "next/server";
import { endSession, relativeRedirect, SESSION_COOKIE } from "@/lib/phone-access";

export async function POST(req: NextRequest) {
  endSession(req.cookies.get(SESSION_COOKIE)?.value);
  const res = relativeRedirect("/phone-login");
  res.headers.append("set-cookie", `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
  return res;
}
