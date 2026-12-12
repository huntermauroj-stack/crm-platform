import type { Metadata, Viewport } from "next";
import "@fontsource/hanken-grotesk/400.css";
import "@fontsource/hanken-grotesk/500.css";
import "@fontsource/hanken-grotesk/600.css";
import "@fontsource/hanken-grotesk/700.css";
import "@fontsource/hanken-grotesk/900.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import { Sidebar } from "@/components/sidebar";
import { MobileNav } from "@/components/mobile-nav";
import { ChiefPanel } from "@/components/os/chief-panel";
import { SpaceBackground } from "@/components/os/space-background";
import { APP_NAME, dueTaskCount } from "@/lib/queries";
import { waitingApprovalCount } from "@/lib/agent-feed";
import { appVersion, isNewer, latestVersion } from "@/lib/app-version";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: "Rapport OS: your CRM and business operating system",
  applicationName: "Rapport OS",
  appleWebApp: { capable: true, title: "Rapport", statusBarStyle: "black-translucent" },
  icons: { apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#070e11",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [due, latest, needsOk] = await Promise.all([dueTaskCount(), latestVersion(), waitingApprovalCount()]);
  const version = appVersion();
  const update = latest && version !== "dev" && isNewer(latest, version) ? latest : null;
  return (
    <html lang="en" className="antialiased">
      <body className="relative isolate min-h-screen font-sans md:flex">
        <SpaceBackground />
        <Sidebar dueCount={due} needsOk={needsOk} appName={APP_NAME} version={version} update={update} />
        <MobileNav dueCount={due} needsOk={needsOk} version={version} />
        <ChiefPanel />
        <main className="min-w-0 flex-1 px-4 pb-28 pt-5 md:px-8 md:py-7">{children}</main>
      </body>
    </html>
  );
}
