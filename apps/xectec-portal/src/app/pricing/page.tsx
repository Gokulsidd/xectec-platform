import type { Metadata } from "next";
import { getPlanCatalog } from "@/lib/catalog-loader";
import { PricingShell } from "@/components/pricing/pricing-shell";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "Compare XecTec Free, Bronze, Silver, and Gold plans — document workspace, AI document chat, reporting, and automated classification.",
};

export default async function PricingPage({
  searchParams,
}: {
  searchParams: Promise<{ currency?: string }>;
}) {
  const params = await searchParams;
  const { catalog } = await getPlanCatalog(params.currency);
  return <PricingShell initialCatalog={catalog} />;
}
