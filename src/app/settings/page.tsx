import { DATA_DIR } from "@/db";
import { aiConfigured } from "@/lib/analyze";
import { AI_JOBS } from "@/lib/ai";
import { WHISPER_MODEL } from "@/lib/transcribe";
import { Badge, Button, Card, Input, PageHeader } from "@/components/ui";
import { readConfig } from "@/lib/config";
import { saveApiKey, saveGoogleClient } from "@/lib/settings-actions";
import { googleAccount, googleClient } from "@/lib/google";
import { GoogleConnectButtons } from "@/components/google-connect";
import { dateTime } from "@/lib/format";
import { saveAgentFeed, saveClaudeLink, syncFeedNow } from "@/lib/agent-actions";
import { MotionToggle } from "@/components/os/motion-toggle";
import { PhoneAccessCard } from "@/components/phone-access-card";
import { headers } from "next/headers";
import { isLocalRequest } from "@/lib/phone-access";

export const metadata = { title: "Settings" };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 px-4 py-3 text-sm sm:grid-cols-3 sm:gap-4">
      <div className="text-zinc-400">{label}</div>
      <div className="break-words text-zinc-200 sm:col-span-2">{children}</div>
    </div>
  );
}

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const onPc = isLocalRequest(await headers(), "GET");
  const ai = aiConfigured();
  const cfg = readConfig();
  const saved = cfg.anthropicApiKey;
  const gClient = googleClient();
  const gAccount = googleAccount();
  const lastSync = cfg.googleLastSync;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="Settings" />

      {onPc ? (
        <PhoneAccessCard />
      ) : (
        <Card title="This phone">
          <form method="post" action="/api/phone-logout" className="flex items-center justify-between gap-3 p-4 text-sm text-zinc-300">
            <span>Phone access is managed from Rapport on your PC.</span>
            <Button type="submit" variant="danger">
              Sign out
            </Button>
          </form>
        </Card>
      )}

      <Card title="Anthropic API key">
        <form action={saveApiKey} className="space-y-3 p-4">
          <p className="text-sm text-zinc-400">
            Used to summarize recorded calls, read your call notes, and suggest what you could sell or build (Opportunities). Create a key at console.anthropic.com → API keys. It&apos;s stored only on this
            computer, in your data folder.
          </p>
          <div className="flex gap-2">
            <Input
              name="anthropicApiKey"
              type="password"
              autoComplete="off"
              placeholder={saved ? `Saved: ${saved.slice(0, 10)}…${saved.slice(-4)}` : "sk-ant-…"}
              className="flex-1"
            />
            <Button type="submit" variant="primary">
              Save
            </Button>
          </div>
          {saved && cfg.anthropicKeyStatus && (
            <p className={`text-xs ${cfg.anthropicKeyStatus.ok ? "text-emerald-300" : "text-rose-300"}`}>
              {cfg.anthropicKeyStatus.ok ? "Key works. Claude is reading your calls." : `Key didn't work: ${cfg.anthropicKeyStatus.error}`}
            </p>
          )}
          {saved && (
            <div className="flex items-center gap-4">
              <button name="test" value="1" className="text-xs text-accent-300 hover:text-accent-400">
                Test key
              </button>
              <button name="remove" value="1" className="text-xs text-zinc-500 hover:text-rose-300">
                Remove saved key
              </button>
            </div>
          )}
        </form>
      </Card>

      <Card title="Gmail and Google Calendar">
        <div className="space-y-4 p-4 text-sm">
          <p className="text-zinc-400">
            Once connected, emails with your contacts and meetings they&apos;re invited to show up on their timelines (synced every 15 minutes), and the Email
            and Book meeting buttons send and create events directly. Email blasts send from your Gmail. Everything stays on this computer.
          </p>
          <form action={saveGoogleClient} className="space-y-2">
            <div className="text-xs font-medium text-zinc-500">Step 1: your Google OAuth client (one-time setup; see the guide in the README)</div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input name="googleClientId" autoComplete="off" placeholder={gClient ? `Saved: ${gClient.id.slice(0, 14)}…` : "Client ID (…apps.googleusercontent.com)"} />
              <Input name="googleClientSecret" type="password" autoComplete="off" placeholder={gClient ? "Secret saved" : "Client secret (GOCSPX-…)"} />
            </div>
            <div className="flex items-center gap-3">
              <Button type="submit">Save</Button>
              {gClient && (
                <button name="remove" value="1" className="text-xs text-zinc-500 hover:text-rose-300">
                  Remove client
                </button>
              )}
            </div>
          </form>
          {gClient && (
            <div className="space-y-2 border-t border-ink-700 pt-4">
              <div className="text-xs font-medium text-zinc-500">Step 2: sign in</div>
              <p className="text-zinc-300">
                {gAccount ? (
                  <>
                    <Badge className="bg-emerald-500/15 text-emerald-300 ring-emerald-500/30">Connected</Badge>{" "}
                    <span className="ml-1">{gAccount.email ?? "Google account"}</span>
                  </>
                ) : (
                  <Badge className="bg-amber-500/15 text-amber-300 ring-amber-500/30">Not connected</Badge>
                )}
              </p>
              {gAccount && lastSync && (
                <p className={lastSync.error ? "text-xs text-rose-300" : "text-xs text-zinc-500"}>
                  {lastSync.error
                    ? `Last sync failed: ${lastSync.error}`
                    : `Last synced ${dateTime(new Date(lastSync.at))}: ${lastSync.emails} new emails, ${lastSync.meetings} new meetings.`}
                </p>
              )}
              <GoogleConnectButtons connected={Boolean(gAccount)} />
            </div>
          )}
        </div>
      </Card>

      <div id="claude-link">
        <Card title="Claude link (talk to your team)">
          <div className="space-y-3 p-4">
            <p className="text-sm text-zinc-400">
              Lets you message Claude, your project manager, or any department from the Team page. Each message goes straight to your Claude project, where the work
              gets done, usually within a minute. It uses your normal Claude plan, and Claude allows up to 30 messages an hour.
            </p>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-zinc-400">
              <li>
                Open{" "}
                <a href="https://claude.ai/code/routines" target="_blank" rel="noreferrer" className="text-accent-400 hover:underline">
                  claude.ai/code/routines
                </a>{" "}
                and open the task named &ldquo;Rapport OS &rarr; Claude (Team page messages)&rdquo;.
              </li>
              <li>Click Edit, then the + next to Trigger, and pick API. Click Generate token.</li>
              <li>Copy the Fire URL and the token (it shows only once) into the boxes below.</li>
            </ol>
            <form action={saveClaudeLink} className="space-y-3">
              <Input name="claudeFireUrl" placeholder="https://api.anthropic.com/v1/claude_code/routines/trig_.../fire" defaultValue={cfg.claudeFireUrl ?? ""} />
              <Input
                name="claudeFireToken"
                type="password"
                placeholder={cfg.claudeFireToken ? "Token saved (type to replace)" : "Token (sk-ant-oat01-...)"}
                autoComplete="off"
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary">Save</Button>
                <Button name="test" value="1">
                  Save and send a test message
                </Button>
                {cfg.claudeFireUrl && (
                  <Button name="remove" value="1" variant="ghost">
                    Disconnect
                  </Button>
                )}
              </div>
            </form>
            {cfg.claudeLastCheck && (
              <p className={cfg.claudeLastCheck.ok ? "text-xs text-lime-300" : "text-xs text-red-400"}>
                {cfg.claudeLastCheck.ok
                  ? `Test sent ${dateTime(new Date(cfg.claudeLastCheck.at))}. Claude will answer in your project chat.`
                  : `Test failed ${dateTime(new Date(cfg.claudeLastCheck.at))}: ${cfg.claudeLastCheck.error}`}
              </p>
            )}
          </div>
        </Card>
      </div>

      <div id="agent-feed">
        <Card title="Agent feed (n8n)">
          <div className="space-y-3 p-4">
            <p className="text-sm text-zinc-400">
              Your AI team reports here. Rapport checks this n8n address every 15 minutes for new activity and approvals, and sends back your OKs and the Pause / Stop all
              switches. Rapport always calls out; nothing on the internet can reach into this PC.
            </p>
            <form action={saveAgentFeed} className="space-y-3">
              <Input name="agentFeedUrl" placeholder="https://your-n8n/webhook/rapport-feed" defaultValue={cfg.agentFeedUrl ?? ""} />
              <Input name="agentFeedToken" type="password" placeholder={cfg.agentFeedToken ? "Secret saved (type to replace)" : "Shared secret (optional)"} autoComplete="off" />
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary">Save and sync</Button>
                {cfg.agentFeedUrl && (
                  <Button name="remove" value="1" variant="ghost">
                    Disconnect
                  </Button>
                )}
              </div>
            </form>
            {cfg.agentFeedUrl && (
              <div className="flex items-center gap-3 text-xs text-zinc-500">
                {cfg.agentFeedLastSync ? (
                  cfg.agentFeedLastSync.error ? (
                    <span className="text-red-400">Last try {dateTime(new Date(cfg.agentFeedLastSync.at))}: {cfg.agentFeedLastSync.error}</span>
                  ) : (
                    <span>
                      Last synced {dateTime(new Date(cfg.agentFeedLastSync.at))}: {cfg.agentFeedLastSync.activity} updates, {cfg.agentFeedLastSync.approvals} approvals
                    </span>
                  )
                ) : (
                  <span>Not synced yet</span>
                )}
                <form action={syncFeedNow}>
                  <Button size="sm">Sync now</Button>
                </form>
              </div>
            )}
          </div>
        </Card>
      </div>

      <Card title="Look">
        <div className="p-4">
          <MotionToggle />
        </div>
      </Card>

      <Card title="Status">
        <div className="divide-y divide-ink-700/60">
          <Row label="AI call analysis">
            {ai ? (
              <Badge className="bg-emerald-500/15 text-emerald-300 ring-emerald-500/30">Connected</Badge>
            ) : (
              <span>
                <Badge className="bg-amber-500/15 text-amber-300 ring-amber-500/30">Not set up</Badge>
                <span className="ml-2 text-zinc-400">
                  Paste your API key above.
                </span>
              </span>
            )}
          </Row>
          <Row label="AI models">
            <ul className="space-y-0.5">
              {AI_JOBS.map((j) => (
                <li key={j.job}>
                  {j.job}: <code>{j.model}</code>
                </li>
              ))}
            </ul>
            <div className="mt-1 text-xs text-zinc-500">Each job uses the lightest model that does it well. Scorecard web checks use Sonnet.</div>
          </Row>
          <Row label="Speech-to-text">
            <code>{WHISPER_MODEL}</code> <span className="text-zinc-500">runs locally and free; override with WHISPER_MODEL</span>
          </Row>
          <Row label="Data folder">
            <code className="break-all">{DATA_DIR}</code>
            <div className="mt-1 text-xs text-zinc-500">Database (crm.db), recordings, and the speech model live here. Back up this folder to keep your data safe.</div>
          </Row>
          <Row label="Export">
            <a href="/api/export" className="text-accent-300 hover:text-accent-400">
              Download all contacts as CSV
            </a>
          </Row>
        </div>
      </Card>

      <Card title="Recording calls on your phone">
        <div className="space-y-3 p-4 text-sm leading-relaxed text-zinc-300">
          <p>
            <b className="text-zinc-100">iPhone (iOS 18.1 or later):</b> during a call, tap the record button at the top left. Everyone on the call hears an
            announcement. The recording and a transcript are saved in the Notes app. To bring it here, open the note, tap the recording, share or save the audio
            file, and upload it. You can also copy Apple&apos;s transcript and use &quot;Paste a transcript&quot; on the Recordings page.
          </p>
          <p>
            <b className="text-zinc-100">Android:</b> many phones (Pixel, Samsung, and others) have call recording built into the Phone app under Settings → Call
            recording. Recordings are saved as audio files you can move to your PC and upload.
          </p>
          <p>
            <b className="text-zinc-100">Getting files to your PC:</b> AirDrop (Mac), Phone Link (Windows), Google Drive or iCloud Drive, or email them to yourself.
            MP3, M4A, WAV, AAC, and OGG all work.
          </p>
          <p className="rounded-lg bg-amber-500/10 p-3 text-amber-200 ring-1 ring-amber-500/20">
            Recording laws differ by location. Several US states (including California, Florida, Illinois, Pennsylvania, and Washington) require every party to
            consent. A simple &quot;I record my calls so I can take good notes, is that alright?&quot; at the start covers you.
          </p>
        </div>
      </Card>
    </div>
  );
}
