import type { Metadata } from "next";
import { getPlanCatalog, normalizeCurrency } from "@/lib/catalog-loader";
import { SignupWorkbench } from "@/features/onboarding/signup-workbench";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Sign Up",
  description: "Create your XecTec Enterprise Workspace account and subscription.",
};

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{
    plan?: string;
    billing?: string;
    seats?: string;
    currency?: string;
  }>;
}) {
  const params = await searchParams;
  const currency = normalizeCurrency(params.currency);
  const { catalog } = await getPlanCatalog(currency);
  const rawPlan = (params.plan ?? "silver").toLowerCase();
  const plan: "free" | "bronze" | "silver" =
    rawPlan === "free" || rawPlan === "bronze" || rawPlan === "silver"
      ? rawPlan
      : "silver";
  const billing = params.billing === "monthly" ? "monthly" : "yearly";
  const seats = Math.max(1, Number.parseInt(params.seats ?? "10", 10) || 10);

  return (
    <SignupWorkbench
      initialCatalog={catalog}
      initialPlan={plan}
      initialBilling={billing}
      initialSeats={seats}
      initialCurrency={currency}
    />
  );
}
