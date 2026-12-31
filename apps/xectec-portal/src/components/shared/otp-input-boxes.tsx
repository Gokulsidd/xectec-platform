"use client";

import * as React from "react";
import { cn } from "@xectec/ui";

export interface OtpInputBoxesProps {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  hasError?: boolean;
  size?: "md" | "sm";
}

export function OtpInputBoxes({
  value,
  onChange,
  disabled = false,
  hasError = false,
  size = "md",
}: OtpInputBoxesProps) {
  const inputRefs = React.useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? "");

  const updateAt = (index: number, char: string) => {
    const clean = char.replace(/\D/g, "");
    if (!clean) {
      const next = digits.slice();
      next[index] = "";
      onChange(next.join(""));
      return;
    }

    if (clean.length > 1) {
      const next = clean.slice(0, 6);
      onChange(next);
      const focusIdx = Math.min(5, next.length);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    const next = digits.slice();
    next[index] = clean;
    onChange(next.join(""));
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
    if (e.key === "ArrowLeft" && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
    if (e.key === "ArrowRight" && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  return (
    <div
      className={cn("flex items-center", size === "sm" ? "gap-1 sm:gap-1.5" : "gap-2")}
      role="group"
      aria-label="6-digit verification code"
    >
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(el) => {
            inputRefs.current[index] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          maxLength={6}
          disabled={disabled}
          value={digit}
          aria-label={`Digit ${index + 1}`}
          aria-invalid={hasError}
          onChange={(e) => updateAt(index, e.target.value)}
          onKeyDown={(e) => handleKeyDown(index, e)}
          onFocus={(e) => e.currentTarget.select()}
          className={cn(
            "rounded-md border bg-white text-center font-mono font-semibold text-[var(--xt-ink)] tabular-nums transition-colors",
            size === "sm"
              ? "h-10 w-8.5 text-[14.5px] sm:w-10"
              : "h-11 w-11 text-lg font-bold",
            hasError
              ? "border-[var(--xt-danger)] bg-[var(--xt-danger-soft)]/30"
              : "border-[var(--xt-border-strong)] focus:border-[var(--xt-cobalt)]"
          )}
        />
      ))}
    </div>
  );
}
