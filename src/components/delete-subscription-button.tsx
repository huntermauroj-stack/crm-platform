"use client";

import { useTransition } from "react";
import { deleteSubscription } from "@/lib/billing-actions";
import { Button } from "./ui";

export function DeleteSubscriptionButton({ id, name, hasPayments }: { id: number; name: string; hasPayments: boolean }) {
  const [pending, start] = useTransition();
  const message = hasPayments
    ? `Mark "${name}" as cancelled? The billing row and its payment history will be kept.`
    : `Permanently delete the billing row for "${name}"? It has no payments.`;
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      title={hasPayments ? "Cancel this plan and keep payment history" : "Delete this billing row"}
      disabled={pending}
      onClick={() => {
        if (confirm(message)) start(() => deleteSubscription(id));
      }}
    >
      ✕
    </Button>
  );
}
