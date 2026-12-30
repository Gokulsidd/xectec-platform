"use client";

import { Toaster as SonnerToaster, toast } from "sonner";

export function XecTecToaster() {
  return (
    <SonnerToaster
      position="top-right"
      richColors
      closeButton
      toastOptions={{
        style: {
          fontFamily: "var(--font-sans)",
          borderRadius: "var(--xt-radius-card)",
          border: "1px solid var(--xt-border)",
        },
      }}
    />
  );
}

export { toast };
