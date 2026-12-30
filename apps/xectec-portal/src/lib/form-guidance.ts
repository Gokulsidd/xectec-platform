"use client";

import { useCallback, useState } from "react";
import { toast } from "@xectec/ui";

export interface FieldErrorEntry {
  field: string;
  label: string;
  message: string;
}

/**
 * Guided enterprise form validation:
 * - Orders errors top-to-bottom by declared fieldOrder
 * - Smoothly scrolls & focuses the first invalid field
 * - Drives <ValidationSummaryBanner /> + concise summary toast
 */
export function useFormGuidance(
  fieldOrder: readonly string[],
  fieldLabels: Record<string, string>
) {
  const [errors, setErrors] = useState<Record<string, string>>({});

  const clearFieldError = useCallback((field: string) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }, []);

  const clearAllErrors = useCallback(() => {
    setErrors({});
  }, []);

  const focusField = useCallback((field: string) => {
    if (typeof document === "undefined") return;
    const container = document.querySelector<HTMLElement>(
      `[data-field="${CSS.escape(field)}"]`
    );
    const target =
      container?.querySelector<HTMLElement>("input, select, textarea, button") ??
      document.getElementById(field);
    if (container) {
      container.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    target?.focus({ preventScroll: true });
  }, []);

  const reportErrors = useCallback(
    (nextErrors: Record<string, string>) => {
      setErrors(nextErrors);
      const orderedKeys = [
        ...fieldOrder.filter((k) => Boolean(nextErrors[k])),
        ...Object.keys(nextErrors).filter(
          (k) => !fieldOrder.includes(k) && Boolean(nextErrors[k])
        ),
      ];
      if (orderedKeys.length > 0) {
        focusField(orderedKeys[0]);
        const names = orderedKeys
          .slice(0, 3)
          .map((k) => fieldLabels[k] ?? k)
          .join(", ");
        const suffix =
          orderedKeys.length > 3 ? ` (+${orderedKeys.length - 3} more)` : "";
        toast.error(`Please check: ${names}${suffix}`);
      }
    },
    [fieldOrder, fieldLabels, focusField]
  );

  const summaryList: FieldErrorEntry[] = [
    ...fieldOrder.filter((k) => Boolean(errors[k])),
    ...Object.keys(errors).filter(
      (k) => !fieldOrder.includes(k) && Boolean(errors[k])
    ),
  ].map((field) => ({
    field,
    label: fieldLabels[field] ?? field,
    message: errors[field],
  }));

  return {
    errors,
    summaryList,
    clearFieldError,
    clearAllErrors,
    focusField,
    reportErrors,
  };
}
