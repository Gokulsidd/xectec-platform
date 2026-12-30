import * as React from "react";
import { Progress } from "../primitives/progress";
import { cn } from "../lib/cn";

export interface UsageMeterProps {
  label: string;
  usedLabel: string;
  limitLabel: string;
  percent: number;
  className?: string;
}

export function UsageMeter({
  label,
  usedLabel,
  limitLabel,
  percent,
  className,
}: UsageMeterProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const tone = clamped >= 100 ? "danger" : clamped >= 85 ? "warn" : "ok";

  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-semibold text-[var(--xt-ink)]">{label}</span>
        <span className="font-mono text-[11.5px] text-[var(--xt-ink-secondary)] tabular-nums">
          <strong className="font-semibold text-[var(--xt-ink)]">
            {usedLabel}
          </strong>{" "}
          / {limitLabel} ({clamped}%)
        </span>
      </div>
      <Progress value={clamped} tone={tone} aria-label={`${label} usage`} />
    </div>
  );
}
