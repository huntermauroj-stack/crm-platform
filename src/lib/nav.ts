import type { IconName } from "@/components/icons";

export type NavPage = { href: string; label: string; icon: IconName; hint: string };
export type Hub = { id: string; label: string; icon: IconName; color: string; blurb: string; pages: NavPage[] };

/** The five hubs that replace the long sidebar. Every page in the app lives in exactly one hub (plus Dashboard and Tasks at the top). */
export const HUBS: Hub[] = [
  {
    id: "sell",
    label: "Sell",
    icon: "phone",
    color: "#ff791b",
    blurb: "Find leads, call, email, follow up",
    pages: [
      { href: "/leads", label: "Lead Finder", icon: "search", hint: "Search Google Maps, add to a call list" },
      { href: "/lists", label: "Call lists", icon: "phone", hint: "Who to call today" },
      { href: "/sequences", label: "Sequences", icon: "send", hint: "Start calling, email steps" },
      { href: "/texts", label: "Texts", icon: "send", hint: "Old-network texts to send by hand" },
      { href: "/emails", label: "Emails", icon: "mail", hint: "Sent, replies, templates, campaigns" },
      { href: "/scorecards", label: "Scorecard", icon: "chart", hint: "Google + AI visibility check" },
    ],
  },
  {
    id: "people",
    label: "People",
    icon: "users",
    color: "#8b5cf6",
    blurb: "Everyone you know",
    pages: [
      { href: "/contacts", label: "Contacts", icon: "users", hint: "All owners and leads" },
      { href: "/companies", label: "Companies", icon: "building", hint: "Businesses and clients" },
      { href: "/import", label: "Import", icon: "upload", hint: "Bring in a CSV" },
    ],
  },
  {
    id: "deals",
    label: "Deals",
    icon: "pipeline",
    color: "#ff3ea5",
    blurb: "Pipeline and paperwork",
    pages: [
      { href: "/pipeline", label: "Pipeline", icon: "pipeline", hint: "Deals by stage" },
      { href: "/contracts", label: "Contracts", icon: "contract", hint: "Build, send, sign" },
    ],
  },
  {
    id: "deliver",
    label: "Deliver",
    icon: "target",
    color: "#22c3a6",
    blurb: "Clients you are building for",
    pages: [
      { href: "/clients", label: "Clients", icon: "target", hint: "Active customers" },
      { href: "/delivery", label: "Delivery", icon: "list", hint: "Boards for each build" },
      { href: "/builds", label: "Builds", icon: "sparkles", hint: "Website and 3D builds" },
      { href: "/sites", label: "Client sites", icon: "globe", hint: "Uptime and health" },
    ],
  },
  {
    id: "run",
    label: "Run",
    icon: "bolt",
    color: "#3b9bff",
    blurb: "Money, automation, settings",
    pages: [
      { href: "/billing", label: "Billing", icon: "dollar", hint: "Plans and payments" },
      { href: "/automations", label: "Automations", icon: "bolt", hint: "Rules that run for you" },
      { href: "/time", label: "Time", icon: "clock", hint: "Hours vs plan" },
      { href: "/reports", label: "Reports", icon: "chart", hint: "The numbers" },
      { href: "/changes", label: "Change log", icon: "history", hint: "What changed" },
      { href: "/settings", label: "Settings", icon: "settings", hint: "Google, keys, phone, updates" },
    ],
  },
];

/** Pinned on the Dashboard and in the sidebar. Easy to change later. */
export const PINNED = ["/contacts", "/lists", "/pipeline", "/emails"];

export const ALL_PAGES: (NavPage & { hub: Hub })[] = HUBS.flatMap((h) => h.pages.map((p) => ({ ...p, hub: h })));

export const matches = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/"));

export function hubFor(pathname: string): Hub | undefined {
  if (pathname.startsWith("/hub/")) return HUBS.find((h) => pathname === `/hub/${h.id}`);
  return HUBS.find((h) => h.pages.some((p) => matches(pathname, p.href)));
}
