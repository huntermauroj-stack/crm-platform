import "./setup";
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import BillingPage from "@/app/billing/page";
import { db } from "@/db";
import { payments } from "@/db/schema";

test("billing totals all payments since month start but lists only the latest 15", async () => {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  await db.insert(payments).values({ amount: 100, paidAt: new Date(monthStart.getTime() - 1000) });

  const before = renderToStaticMarkup(await BillingPage());
  assert.match(before.replace(/<[^>]*>/g, ""), /Collected this month\$0(?!\d)/);

  await db.insert(payments).values([
    { amount: 25, kind: "late_fee", paidAt: monthStart },
    ...Array.from({ length: 15 }, (_, i) => ({
      amount: 10,
      paidAt: new Date(monthStart.getTime() + (i + 1) * 1000),
    })),
  ]);

  const html = renderToStaticMarkup(await BillingPage());
  assert.match(html.replace(/<[^>]*>/g, ""), /Collected this month\$175(?!\d)/);
  const recent = html.split("Recent payments")[1].split("</section>")[0];
  assert.equal(recent.match(/<li\b/g)?.length, 15);
  assert.equal(recent.match(/\$10\b/g)?.length, 15);
});
