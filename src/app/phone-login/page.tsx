import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { BridgeLogo } from "@/components/os/logo";
import { isLocalRequest } from "@/lib/phone-access";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function PhoneLogin({ searchParams }: PageProps<"/phone-login">) {
  if (isLocalRequest(await headers(), "GET")) redirect("/");
  const sp = await searchParams;
  const error = typeof sp.e === "string" ? sp.e : null;
  const next = typeof sp.next === "string" ? sp.next : "/";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 px-6 backdrop-blur-md">
      <form method="post" action="/api/phone-login" className="w-full max-w-xs space-y-5 text-center">
        <div className="flex justify-center">
          <BridgeLogo />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-white">Enter your PIN</h1>
          <p className="mt-1 text-sm text-zinc-400">The PIN you set in Rapport on your PC.</p>
        </div>
        <input type="hidden" name="next" value={next} />
        <input
          name="pin"
          type="password"
          inputMode="numeric"
          autoComplete="current-password"
          pattern="[0-9]*"
          minLength={6}
          maxLength={12}
          required
          autoFocus
          className="w-full rounded-xl bg-ink-900 px-4 py-3.5 text-center text-2xl tracking-[0.5em] text-white ring-1 ring-ink-600 focus:outline-none focus:ring-2 focus:ring-accent-500"
          aria-label="PIN"
        />
        {error && <p className="text-sm text-rose-300">{error}</p>}
        <button type="submit" className="w-full rounded-full bg-accent-500 py-3 text-base font-semibold text-[#030d11] active:bg-accent-400">
          Unlock Rapport
        </button>
        <p className="text-xs text-zinc-500">Stays signed in on this phone for 90 days.</p>
      </form>
    </div>
  );
}
