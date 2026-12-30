import type { Metadata } from "next";
import { headers } from "next/headers";
import { SignupWorkbench } from "@/features/onboarding/signup-workbench";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Start Free Trial",
  description:
    "Register for a XecTec Enterprise Workspace free trial. Verify your email via OTP and our onboarding team will set up your workspace.",
};

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{
    plan?: string;
    track?: string;
  }>;
}) {
  const params = await searchParams;
  const reqHeaders = await headers();
  const serverCountryHint =
    reqHeaders.get("cf-ipcountry") ??
    reqHeaders.get("x-country-code") ??
    reqHeaders.get("x-vercel-ip-country") ??
    null;

  const rawPlan = (params.plan ?? "").toLowerCase();
  const requestedPlan: "individual" | "bronze" | "silver" | "gold" | undefined =
    rawPlan === "individual" ||
    rawPlan === "bronze" ||
    rawPlan === "silver" ||
    rawPlan === "gold"
      ? rawPlan
      : rawPlan === "free"
        ? "individual"
        : undefined;

  const initialAccountType: "individual" | "organization" =
    params.track === "individual" || requestedPlan === "individual"
      ? "individual"
      : params.track === "organization" ||
          requestedPlan === "bronze" ||
          requestedPlan === "silver" ||
          requestedPlan === "gold"
        ? "organization"
        : "individual";

  return (
    <SignupWorkbench
      initialAccountType={initialAccountType}
      requestedPlan={requestedPlan}
      serverCountryHint={serverCountryHint}
    />
  );
}
