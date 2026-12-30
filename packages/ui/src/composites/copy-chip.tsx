"use client";

import * as React from "react";
import { Check, Copy } from "lucide-react";
import { copyTextSafely } from "../lib/copy";
import { cn } from "../lib/cn";

export interface CopyChipProps {
  value: string;
  label?: string;
  className?: string;
}

export function CopyChip({ value, label, className }: CopyChipProps) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async () => {
    const ok = await copyTextSafely(value);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={`Copy ${value}`}
      className={cn(
        "xt-mono-pill transition-colors hover:border-[var(--xt-brand-border)] hover:bg-[var(--xt-brand-soft)] hover:text-[var(--xt-brand-deep)]",
        className
      )}
    >
      <span>{label ?? value}</span>
      {copied ? (
        <Check
          className="h-3 w-3 text-[var(--xt-success)]"
          aria-hidden="true"
        />
      ) : (
        <Copy className="h-3 w-3 opacity-65" aria-hidden="true" />
      )}
    </button>
  );
}
