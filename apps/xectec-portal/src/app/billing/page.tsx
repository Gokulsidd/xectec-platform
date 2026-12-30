import type { Metadata } from "next";
import { CustomerConsole } from "@/features/console/customer-console";

export const metadata: Metadata = {
  title: "Billing & Account Recovery",
  description: "View open invoices and submit payment references to activate or unlock your XecTec workspace.",
};

export default function BillingRecoveryPage() {
  return <CustomerConsole initialTab="billing" />;
}
