import * as React from "react";
import { cn } from "../lib/cn";

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        className={cn(
          "flex min-h-[84px] w-full rounded-md border border-[var(--xt-border-strong)] bg-white px-3 py-2 text-[13.5px] text-[var(--xt-ink)] placeholder:text-[var(--xt-ink-muted)] transition-colors",
          "hover:border-[#9aa6b5] focus-visible:border-[var(--xt-brand)]",
          "disabled:cursor-not-allowed disabled:bg-[var(--xt-surface-subtle)] disabled:opacity-60",
          "aria-[invalid=true]:border-[var(--xt-danger)] aria-[invalid=true]:bg-[var(--xt-danger-soft)]/30",
          className
        )}
        {...props}
      />
    );
  }
);
Textarea.displayName = "Textarea";
