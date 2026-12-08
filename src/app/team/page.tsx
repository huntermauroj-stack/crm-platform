import { redirect } from "next/navigation";

/** The Team page now lives on the Dashboard. Old links (and filters) still land in the right place. */
export default async function TeamPage({ searchParams }: PageProps<"/team">) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string") q.set(k, v);
  const s = q.toString();
  redirect(s ? `/?${s}` : "/");
}
