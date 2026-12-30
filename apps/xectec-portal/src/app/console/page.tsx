import type { Metadata } from "next";
import { CustomerConsole } from "@/features/console/customer-console";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Customer Console",
  description:
    "Track your XecTec subscription, storage quotas, invoices, and team seats.",
};

type ConsoleTab = "overview" | "billing" | "team" | "settings";

const VALID_TABS: readonly ConsoleTab[] = [
  "overview",
  "billing",
  "team",
  "settings",
];

export default async function ConsolePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const sp = await searchParams;
  const requested = (sp.tab ?? "overview") as ConsoleTab;
  const initialTab: ConsoleTab = VALID_TABS.includes(requested)
    ? requested
    : "overview";

  return <CustomerConsole initialTab={initialTab} />;
}
