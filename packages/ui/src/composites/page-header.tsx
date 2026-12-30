import * as React from "react";
import { cn } from "../lib/cn";

export interface PageHeaderProps {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  className?: string;
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <div
      className={cn(
        "flex flex-col justify-between gap-4 border-b border-[var(--xt-border)] pb-5 sm:flex-row sm:items-end",
        className
      )}
    >
      <div className="min-w-0">
        {eyebrow && <div className="xt-eyebrow mb-2.5">{eyebrow}</div>}
        <h1 className="xt-page-title">{title}</h1>
        {subtitle && (
          <p className="mt-1.5 max-w-2xl text-[14px] leading-relaxed text-[var(--xt-ink-secondary)]">
            {subtitle}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </div>
  );
}
