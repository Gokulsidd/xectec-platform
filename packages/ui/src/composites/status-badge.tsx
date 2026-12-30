import * as React from "react";
import { Badge, type BadgeProps } from "../primitives/badge";
import { cn } from "../lib/cn";

type BadgeVariant = NonNullable<BadgeProps["variant"]>;

interface StatusMeta {
  label: string;
  variant: BadgeVariant;
  dotColor: string;
}

const STATUS_MAP: Record<string, StatusMeta> = {
  // Subscription & Workspace statuses
  queued_registration: {
    label: "Queued Registration",
    variant: "info",
    dotColor: "bg-[var(--xt-brand)]",
  },
  active: { label: "Active", variant: "success", dotColor: "bg-[var(--xt-success)]" },
  trialing: { label: "Free Trial", variant: "info", dotColor: "bg-[var(--xt-brand)]" },
  trial_expired: {
    label: "Trial Expired",
    variant: "warning",
    dotColor: "bg-[var(--xt-warning)]",
  },
  pending_payment: {
    label: "Pending payment",
    variant: "warning",
    dotColor: "bg-[var(--xt-warning)]",
  },
  past_due: { label: "Past due", variant: "warning", dotColor: "bg-[var(--xt-warning)]" },
  grace_read_only: {
    label: "Grace (Read-only)",
    variant: "info",
    dotColor: "bg-[var(--xt-brand)]",
  },
  suspended: { label: "Suspended", variant: "danger", dotColor: "bg-[var(--xt-danger)]" },
  cancelled: { label: "Cancelled", variant: "neutral", dotColor: "bg-[var(--xt-neutral)]" },
  expired: { label: "Expired", variant: "neutral", dotColor: "bg-[var(--xt-neutral)]" },
  archived: { label: "Archived", variant: "neutral", dotColor: "bg-[var(--xt-neutral)]" },

  // Invoice & Payment statuses
  open: { label: "Open", variant: "warning", dotColor: "bg-[var(--xt-warning)]" },
  overdue: { label: "Overdue", variant: "danger", dotColor: "bg-[var(--xt-danger)]" },
  partially_paid: {
    label: "Partially paid",
    variant: "warning",
    dotColor: "bg-[var(--xt-warning)]",
  },
  paid: { label: "Paid / Settled", variant: "success", dotColor: "bg-[var(--xt-success)]" },
  voided: { label: "Voided", variant: "neutral", dotColor: "bg-[var(--xt-neutral)]" },
  pending_verification: {
    label: "Pending verification",
    variant: "warning",
    dotColor: "bg-[var(--xt-warning)]",
  },
  settled: { label: "Settled", variant: "success", dotColor: "bg-[var(--xt-success)]" },
  short_paid: { label: "Short-paid", variant: "warning", dotColor: "bg-[var(--xt-warning)]" },
  info_requested: {
    label: "Info requested",
    variant: "info",
    dotColor: "bg-[var(--xt-brand)]",
  },
  rejected: { label: "Rejected", variant: "danger", dotColor: "bg-[var(--xt-danger)]" },

  // App Nodes & Outbox statuses
  full: { label: "Full", variant: "warning", dotColor: "bg-[var(--xt-warning)]" },
  draining: { label: "Draining", variant: "neutral", dotColor: "bg-[var(--xt-neutral)]" },
  offline: { label: "Offline", variant: "danger", dotColor: "bg-[var(--xt-danger)]" },
  delivered: { label: "Delivered", variant: "success", dotColor: "bg-[var(--xt-success)]" },
  pending: { label: "Pending", variant: "warning", dotColor: "bg-[var(--xt-warning)]" },
  failed: { label: "Failed", variant: "danger", dotColor: "bg-[var(--xt-danger)]" },
  dead_letter: { label: "Dead letter", variant: "danger", dotColor: "bg-[var(--xt-danger)]" },

  // Inquiries & Invites
  new: { label: "New", variant: "info", dotColor: "bg-[var(--xt-brand)]" },
  contacted: { label: "Contacted", variant: "warning", dotColor: "bg-[var(--xt-warning)]" },
  converted: { label: "Converted", variant: "success", dotColor: "bg-[var(--xt-success)]" },
  closed: { label: "Closed", variant: "neutral", dotColor: "bg-[var(--xt-neutral)]" },
  accepted: { label: "Accepted", variant: "success", dotColor: "bg-[var(--xt-success)]" },
  revoked: { label: "Revoked", variant: "danger", dotColor: "bg-[var(--xt-danger)]" },
};

export interface StatusBadgeProps {
  status: string;
  labelOverride?: string;
  showDot?: boolean;
  className?: string;
}

export function StatusBadge({
  status,
  labelOverride,
  showDot = true,
  className,
}: StatusBadgeProps) {
  const key = status.trim().toLowerCase();
  const meta = STATUS_MAP[key] ?? {
    label: status.replace(/_/g, " "),
    variant: "neutral" as BadgeVariant,
    dotColor: "bg-[var(--xt-neutral)]",
  };

  return (
    <Badge variant={meta.variant} shape="pill" className={className}>
      {showDot && (
        <span
          className={cn("h-1.5 w-1.5 rounded-full", meta.dotColor)}
          aria-hidden="true"
        />
      )}
      <span>{labelOverride ?? meta.label}</span>
    </Badge>
  );
}
