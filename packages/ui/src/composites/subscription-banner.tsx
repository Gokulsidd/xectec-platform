import * as React from "react";
import { AlertTriangle, Info, ShieldAlert } from "lucide-react";
import { cn } from "../lib/cn";

export interface SubscriptionBannerProps {
  tone: "info" | "warning" | "danger";
  message: string;
  actionLabel?: string;
  actionHref?: string;
  onActionClick?: () => void;
  className?: string;
}

export function SubscriptionBanner({
  tone,
  message,
  actionLabel,
  actionHref,
  onActionClick,
  className,
}: SubscriptionBannerProps) {
  const Icon =
    tone === "danger"
      ? ShieldAlert
      : tone === "warning"
        ? AlertTriangle
        : Info;

  return (
    <div
      role="status"
      className={cn(
        "w-full px-4 py-2.5 text-xs font-medium",
        tone === "danger"
          ? "xt-banner-danger"
          : tone === "warning"
            ? "xt-banner-warning"
            : "xt-banner-info",
        className
      )}
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{message}</span>
        </div>
        {actionLabel &&
          (actionHref ? (
            <a
              href={actionHref}
              className="rounded border border-current/25 bg-white/80 px-2.5 py-1 text-xs font-semibold transition-colors hover:bg-white"
            >
              {actionLabel}
            </a>
          ) : onActionClick ? (
            <button
              type="button"
              onClick={onActionClick}
              className="rounded border border-current/25 bg-white/80 px-2.5 py-1 text-xs font-semibold transition-colors hover:bg-white"
            >
              {actionLabel}
            </button>
          ) : null)}
      </div>
    </div>
  );
}
