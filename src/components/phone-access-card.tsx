import QRCode from "qrcode";
import { Badge, Button, Card, Input } from "./ui";
import { PHONE_PORT, readPhoneAccess } from "@/lib/phone-access";
import { saveKeepRunning, savePhoneAccess, setUpTailscale, signOutPhones } from "@/lib/phone-actions";
import { dateTime } from "@/lib/format";

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-500/15 font-mono text-xs font-semibold text-accent-300">{n}</span>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="font-medium text-zinc-100">{title}</div>
        {children}
      </div>
    </li>
  );
}

/** Settings card (PC only): PIN, Tailscale link and QR code, signed-in phones. */
export async function PhoneAccessCard() {
  const pa = readPhoneAccess();
  const qr = pa.url
    ? await QRCode.toString(pa.url, { type: "svg", margin: 1, color: { dark: "#e6e8ee", light: "#0000" } })
    : null;
  const port = process.env.RAPPORT_PORT;
  const wrongPort = port && Number(port) !== PHONE_PORT;
  const errLink = pa.setupError?.match(/https:\/\/\S+/)?.[0];
  return (
    <Card
      title="Phone access"
      action={pa.enabled ? <Badge className="bg-emerald-500/15 text-emerald-300">On</Badge> : <Badge className="bg-zinc-500/15 text-zinc-400">Off</Badge>}
    >
      <div className="space-y-4 p-4 text-sm text-zinc-300">
        <p>
          Use Rapport on your phone, at home or away. Your phone connects to this PC through Tailscale (free, private to your own devices), so your data never
          leaves this computer. This PC needs to be on with Rapport running.
        </p>
        {wrongPort && (
          <p className="rounded-lg bg-amber-500/10 p-3 text-amber-200 ring-1 ring-amber-500/20">
            Another program is using port {PHONE_PORT}, so Rapport started on port {port} and your phone can&apos;t reach it. Close that program and restart Rapport.
          </p>
        )}
        <ol className="space-y-5">
          <Step n={1} title="Install Tailscale on this PC and your phone">
            <p className="text-zinc-400">
              Get it at{" "}
              <a href="https://tailscale.com/download" target="_blank" rel="noreferrer" className="text-accent-300 underline">
                tailscale.com/download
              </a>{" "}
              (App Store or Google Play on the phone). Sign in with the same account on both, for example your Google account.
            </p>
          </Step>
          <Step n={2} title="Pick a PIN for your phone">
            <form action={savePhoneAccess} className="flex flex-wrap gap-2">
              <Input
                name="pin"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                placeholder={pa.pin ? "PIN saved. Type a new one to change it" : "6 to 12 digits"}
                className="min-w-0 flex-1"
              />
              <Button type="submit" variant="primary">
                {pa.enabled ? "Save PIN" : "Turn on"}
              </Button>
              {pa.enabled && (
                <Button type="submit" name="turnOff" value="1" variant="danger">
                  Turn off
                </Button>
              )}
            </form>
            <p className="text-xs text-zinc-500">A new PIN signs every phone out. 5 wrong tries locks sign-in for 15 minutes.</p>
          </Step>
          <Step n={3} title="Link Rapport to Tailscale">
            <form action={setUpTailscale}>
              <Button type="submit" variant={pa.url ? "secondary" : "primary"}>
                {pa.url ? "Set up again" : "Set up phone link"}
              </Button>
            </form>
            {pa.setupError && (
              <p className="rounded-lg bg-rose-500/10 p-3 text-rose-200 ring-1 ring-rose-500/20">
                {pa.setupError}
                {errLink && (
                  <a href={errLink} target="_blank" rel="noreferrer" className="mt-2 block font-medium text-white underline">
                    Open Tailscale to turn it on
                  </a>
                )}
              </p>
            )}
            {pa.url && (
              <div className="flex flex-wrap items-center gap-4 rounded-lg bg-ink-850/70 p-3 ring-1 ring-ink-700">
                {qr && <div className="size-32 shrink-0 rounded-lg bg-ink-900 p-1.5 ring-1 ring-ink-600" dangerouslySetInnerHTML={{ __html: qr }} />}
                <div className="min-w-0 space-y-1">
                  <div className="text-xs text-zinc-500">Your phone address</div>
                  <div className="break-all font-mono text-[13px] text-white">{pa.url}</div>
                  <div className="text-xs text-zinc-500">Scan with your phone&apos;s camera (Tailscale must be on there).</div>
                </div>
              </div>
            )}
            <p className="text-xs text-zinc-500">
              If the button can&apos;t run Tailscale, open Command Prompt and run: <code className="font-mono text-zinc-300">tailscale serve --bg {PHONE_PORT}</code>
            </p>
          </Step>
          <Step n={4} title="Add it to your home screen">
            <p className="text-zinc-400">
              Open the address on your phone and enter your PIN. Then on iPhone (Safari): Share → <b className="text-zinc-200">Add to Home Screen</b>. On Android
              (Chrome): ⋮ → <b className="text-zinc-200">Install app</b>. Rapport opens full screen like any other app.
            </p>
          </Step>
        </ol>

        <form action={saveKeepRunning} className="flex items-start gap-2.5 border-t border-ink-700 pt-4">
          <input type="checkbox" name="keepRunning" defaultChecked={pa.keepRunning ?? false} className="mt-0.5 size-4 accent-accent-500" id="keepRunning" />
          <label htmlFor="keepRunning" className="flex-1">
            <span className="block text-zinc-100">Keep Rapport running for my phone</span>
            <span className="block text-xs text-zinc-500">
              Closing the window keeps Rapport in the tray, and it starts quietly when Windows starts. Quit from the tray icon.
            </span>
          </label>
          <Button type="submit" size="sm">
            Save
          </Button>
        </form>

        {(pa.sessions?.length ?? 0) > 0 && (
          <div className="border-t border-ink-700 pt-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-zinc-100">Phones signed in</span>
              <form action={signOutPhones}>
                <Button type="submit" size="sm" variant="danger">
                  Sign out all
                </Button>
              </form>
            </div>
            <ul className="divide-y divide-ink-700/60">
              {pa.sessions!.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <span>
                    <span className="text-zinc-200">{s.device}</span>
                    <span className="text-zinc-500"> · signed in {dateTime(new Date(s.createdAt))} · last used {dateTime(new Date(s.lastSeen))}</span>
                  </span>
                  <form action={signOutPhones}>
                    <input type="hidden" name="id" value={s.id} />
                    <Button type="submit" size="sm" variant="ghost">
                      Sign out
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  );
}
