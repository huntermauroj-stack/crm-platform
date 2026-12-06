import type { Department } from "@/db/schema";

/** How each Rapport OS department looks and what it runs. Safe to import from client components. */
export const DEPT_INFO: Record<Department, { code: string; color: string; head: string; jobs: string[]; blurb: string }> = {
  "Lead Finder": {
    code: "FIND",
    color: "#ffc93c",
    head: "Head of Lead Finding",
    jobs: ["Google Maps pull", "Website check", "Lead research"],
    blurb: "Finds new businesses and adds them to your lists.",
  },
  "Sales Support": {
    code: "SUPPORT",
    color: "#4cc3ff",
    head: "Head of Sales Support",
    jobs: ["Reply drafts", "Scheduling"],
    blurb: "Drafts replies and books previews. You send every one.",
  },
  Delivery: {
    code: "DELIVER",
    color: "#b6f23a",
    head: "Head of Delivery",
    jobs: ["Preview builder", "Design reviewer", "Onboarding"],
    blurb: "Builds and checks preview sites and client sites.",
  },
  Marketing: {
    code: "GROW",
    color: "#ff3ea5",
    head: "Head of Marketing",
    jobs: ["Google posts", "AI visibility"],
    blurb: "Keeps client Google profiles and AI search standing current.",
  },
  Finance: {
    code: "MONEY",
    color: "#a78bfa",
    head: "Head of Finance",
    jobs: ["Payments watcher", "Spend tracker"],
    blurb: "Watches payments and asks before any spending.",
  },
  Maintenance: {
    code: "MAINTAIN",
    color: "#36e0c2",
    head: "Head of Maintenance",
    jobs: ["Uptime monitor", "Backups", "Security check"],
    blurb: "Keeps every site, workflow and backup healthy.",
  },
};

export function deptColor(name: string): string {
  return (DEPT_INFO as Record<string, { color: string }>)[name]?.color ?? "#9aa7ad";
}

export const GATE_LABELS: Record<string, string> = {
  spending: "spending",
  first_contact: "first contact",
  contract: "contract",
  goes_live: "site going live",
  goes_public: "goes public",
  other: "needs your OK",
};
