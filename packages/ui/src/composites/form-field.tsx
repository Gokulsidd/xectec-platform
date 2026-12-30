import * as React from "react";
import { AlertCircle } from "lucide-react";
import { Label } from "../primitives/label";
import { cn } from "../lib/cn";

export interface FormFieldProps {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: React.ReactNode;
  className?: string;
}

export function FormField({
  id,
  label,
  required,
  hint,
  error,
  children,
  className,
}: FormFieldProps) {
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;

  return (
    <div data-field={id} className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className="inline-flex items-center gap-1">
        <span>{label}</span>
        {required && (
          <span className="text-[var(--xt-danger)]" aria-hidden="true">
            *
          </span>
        )}
      </Label>
      {children}
      {error ? (
        <p
          id={errorId}
          role="alert"
          className="flex items-center gap-1.5 text-xs font-medium text-[var(--xt-danger)]"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p id={hintId} className="text-xs text-[var(--xt-ink-muted)]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function ValidationSummaryBanner({
  errors,
  onSelectField,
}: {
  errors: Array<{ field: string; label: string; message: string }>;
  onSelectField?: (field: string) => void;
}) {
  if (errors.length === 0) return null;

  return (
    <div
      role="alert"
      className="rounded-lg border border-[var(--xt-danger-border)] bg-[var(--xt-danger-soft)] p-3.5 text-xs text-[var(--xt-danger)]"
    >
      <p className="font-semibold">
        Please review {errors.length}{" "}
        {errors.length === 1 ? "required field" : "required fields"}:
      </p>
      <ul className="mt-1.5 list-disc space-y-1 pl-4">
        {errors.map((err) => (
          <li key={err.field}>
            {onSelectField ? (
              <button
                type="button"
                onClick={() => onSelectField(err.field)}
                className="underline hover:no-underline"
              >
                <strong>{err.label}:</strong> {err.message}
              </button>
            ) : (
              <span>
                <strong>{err.label}:</strong> {err.message}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
