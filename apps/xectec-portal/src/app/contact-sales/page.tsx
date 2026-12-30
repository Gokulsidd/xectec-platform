import type { Metadata } from "next";
import { Suspense } from "react";
import { ContactSalesForm } from "@/features/onboarding/contact-sales-form";

export const metadata: Metadata = {
  title: "Contact Enterprise Sales",
  description: "Request a Gold Enterprise XecTec deployment with LMS, Knowledge Pack, and onsite support.",
};

export default function ContactSalesPage() {
  return (
    <Suspense fallback={null}>
      <ContactSalesForm />
    </Suspense>
  );
}
