"use client";

import { useId, useState } from "react";

interface FeatureTooltipProps {
  label: string;
  tooltip?: string;
}

export function FeatureTooltip({ label, tooltip }: FeatureTooltipProps) {
  const [open, setOpen] = useState(false);
  const tooltipId = useId();

  if (!tooltip) {
    return (
      <span className="text-[13px] font-medium text-[var(--xt-ink)]">
        {label}
      </span>
    );
  }

  return (
    <span
      className="relative inline-block"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen((v) => !v)}
        aria-describedby={open ? tooltipId : undefined}
        className="xt-dotted-underline text-left text-[13px] font-medium text-[var(--xt-ink)] transition-colors hover:text-[var(--xt-brand)]"
      >
        {label}
      </button>

      {open && (
        <span
          id={tooltipId}
          role="tooltip"
          className="pointer-events-none absolute bottom-full left-0 z-30 mb-2 w-64 rounded-md border border-black/10 bg-[#111827] px-3 py-2 text-xs leading-relaxed text-white shadow-lg"
        >
          {tooltip}
        </span>
      )}
    </span>
  );
}
