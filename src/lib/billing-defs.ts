import type { Plan } from "@/db/schema";

/** Prices from the service agreement. Included minutes = edit time each month before $75/hr applies. */
export const PLAN_INFO: Record<Plan, { label: string; amount: number; interval: "monthly" | "one_time"; includedMinutes: number }> = {
  care: { label: "Care", amount: 150, interval: "monthly", includedMinutes: 60 },
  care_plus: { label: "Care Plus", amount: 250, interval: "monthly", includedMinutes: 120 },
  ai_visibility: { label: "AI Visibility", amount: 150, interval: "monthly", includedMinutes: 0 },
  own_it: { label: "Own It", amount: 1800, interval: "one_time", includedMinutes: 0 },
  custom: { label: "Custom", amount: 0, interval: "monthly", includedMinutes: 0 },
};

/** Cancel-and-keep-the-site price: $1,800 minus monthly fees already paid. */
export const BUYOUT = 1800;
export const LATE_FEE = 25;
export const LATE_AFTER_DAYS = 10;
export const HOURLY_RATE = 75;
