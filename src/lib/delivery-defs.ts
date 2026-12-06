import type { ProjectStage } from "@/db/schema";

export const PROJECT_STAGE_LABELS: Record<ProjectStage, string> = {
  kickoff: "Kickoff",
  content: "Content",
  build: "Build",
  review: "Review",
  live: "Live",
};

/** The same steps for every new client site. Edit per project after it's created. */
export const DEFAULT_STEPS: Record<ProjectStage, string[]> = {
  kickoff: ["Service agreement signed", "First payment received", "Domain: client's name, registrar access", "Kickoff call booked"],
  content: ["Logo and brand colors", "Photos of their work", "Service list and service area", "Reviews to feature", "Google Business Profile access"],
  build: ["Build from the preview site", "Mobile check", "Contact form tested", "SEO basics: titles, schema, sitemap", "Speed check"],
  review: ["Client walkthrough", "Revisions done", "Your OK to launch"],
  live: ["DNS pointed and SSL on", "Added to the site monitor", "Google Business Profile link updated", "Ask for a review"],
};
