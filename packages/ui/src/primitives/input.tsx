import * as React from "react";
import { cn } from "../lib/cn";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = "text", ...props }, ref) => {
    return (
      <input
        ref={ref}
        type={type}
        className={cn(
          "flex h-9 w-full rounded-md border border-[var(--xt-border-strong)] bg-white px-3 py-1.5 text-[13.5px] text-[var(--xt-ink)] placeholder:text-[var(--xt-ink-muted)] transition-colors",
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
Input.displayName = "Input";
