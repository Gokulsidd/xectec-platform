import * as React from "react";
import { cn } from "../lib/cn";

export interface KpiCardProps {
  label: string;
  value: string | number;
  helper?: string;
  icon?: React.ReactNode;
  tone?: "default" | "brand" | "success" | "warning" | "danger";
  onClick?: () => void;
  className?: string;
}

const ACCENT_MAP: Record<NonNullable<KpiCardProps["tone"]>, string> = {
  default: "bg-[var(--xt-surface-tint)]",
  brand: "bg-[var(--xt-brand)]",
  success: "bg-[var(--xt-success)]",
  warning: "bg-[var(--xt-warning)]",
  danger: "bg-[var(--xt-danger)]",
};

export function KpiCard({
  label,
  value,
  helper,
  icon,
  tone = "default",
  onClick,
  className,
}: KpiCardProps) {
  const interactive = Boolean(onClick);
  const Wrapper = interactive ? "button" : "div";

  return (
    <Wrapper
      type={interactive ? "button" : undefined}
      onClick={onClick}
      className={cn(
        "relative flex flex-col overflow-hidden text-left",
        interactive ? "xt-surface-card-interactive" : "xt-surface-card",
        className
      )}
    >
      <div className={cn("h-1 w-full", ACCENT_MAP[tone])} aria-hidden="true" />
      <div className="flex flex-1 flex-col justify-between p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="xt-label-micro">{label}</span>
          {icon && (
            <span className="text-[var(--xt-ink-muted)]" aria-hidden="true">
              {icon}
            </span>
          )}
        </div>
        <div className="mt-3 xt-kpi-number">{value}</div>
        {helper && (
          <p className="mt-1.5 text-xs text-[var(--xt-ink-secondary)]">
            {helper}
          </p>
        )}
      </div>
    </Wrapper>
  );
}

export function KpiStrip({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4",
        className
      )}
    >
      {children}
    </div>
  );
}
