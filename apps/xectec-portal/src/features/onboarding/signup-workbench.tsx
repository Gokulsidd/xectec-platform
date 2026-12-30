"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ExternalLink,
  Mail,
  ReceiptText,
  RefreshCw,
  Server,
  ShieldCheck,
  User,
} from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CopyChip,
  FormField,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  ValidationSummaryBanner,
  cn,
  toast,
} from "@xectec/ui";
import { OtpInputBoxes } from "@/components/shared/otp-input-boxes";
import { getErrorMessage } from "@/lib/api-error";
import type { BillingCycle, CurrencyCode, PlanCatalog } from "@/lib/catalog-types";
import { useFormGuidance } from "@/lib/form-guidance";
import { formatMinorCurrency, safeExternalUrl } from "@/lib/money-helpers";
import { portalQueryKeys } from "@/lib/query-keys";
import { broadcastSessionEvent, runAllSessionCleanups } from "@/lib/session-sync";
import {
  portalApi,
  type RegisterWorkspaceResult,
} from "@/services/domains/portal.api";
import { usePortalAuthStore } from "@/store/portal-auth-store";

interface SignupWorkbenchProps {
  initialCatalog: PlanCatalog;
  initialPlan: "free" | "bronze" | "silver";
  initialBilling: BillingCycle;
  initialSeats: number;
  initialCurrency: CurrencyCode;
}

type AccountTrack = "individual" | "organization";

const ORG_FIELD_ORDER = ["organizationName", "fullName", "seatCount"] as const;
const ORG_FIELD_LABELS: Record<string, string> = {
  organizationName: "Organization name",
  fullName: "Your full name",
  seatCount: "Licensed seats",
};

const PAY_FIELD_ORDER = ["transactionRef", "amountMajor", "transferDate"] as const;
const PAY_FIELD_LABELS: Record<string, string> = {
  transactionRef: "Bank / PromptPay / PO reference",
  amountMajor: "Amount transferred",
  transferDate: "Transfer date",
};

function generateClientIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `reg-${crypto.randomUUID()}`;
  }
  return `reg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function defaultSeatsForPlan(plan: "free" | "bronze" | "silver", requested: number): number {
  if (plan === "free") return Math.min(2, Math.max(1, requested));
  if (plan === "bronze") return Math.max(10, requested);
  return Math.max(7, requested);
}

export function SignupWorkbench({
  initialCatalog,
  initialPlan,
  initialBilling,
  initialSeats,
  initialCurrency,
}: SignupWorkbenchProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const authStatus = usePortalAuthStore((s) => s.status);
  const currentUser = usePortalAuthStore((s) => s.user);
  const setAuthenticated = usePortalAuthStore((s) => s.setAuthenticated);
  const setActiveWorkspaceId = usePortalAuthStore((s) => s.setActiveWorkspaceId);

  // Explicit separation: Personal/Individual (instant free app access) vs School/Business Team
  const [accountTrack, setAccountTrack] = React.useState<AccountTrack>(
    initialPlan === "free" ? "individual" : "organization"
  );

  // Step 1: Identity verification state
  const [authMode, setAuthMode] = React.useState<"microsoft" | "otp">("microsoft");
  const [email, setEmail] = React.useState("");
  const [fullName, setFullName] = React.useState("");
  const [otpSent, setOtpSent] = React.useState(false);
  const [otpCode, setOtpCode] = React.useState("");
  const [devOtpHint, setDevOtpHint] = React.useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = React.useState(0);

  // Step 2: Plan & Org configuration
  const [planCode, setPlanCode] = React.useState<"free" | "bronze" | "silver">(initialPlan);
  const [billingCycle, setBillingCycle] = React.useState<BillingCycle>(initialBilling);
  const [currencyCode, setCurrencyCode] = React.useState<CurrencyCode>(initialCurrency);
  const [seats, setSeats] = React.useState<number>(
    defaultSeatsForPlan(initialPlan, initialSeats)
  );
  const [bronzeActivation, setBronzeActivation] = React.useState<"trial" | "manual_invoice">(
    "trial"
  );
  const [organizationName, setOrganizationName] = React.useState("");
  const [orgType, setOrgType] = React.useState<"school" | "business">("school");
  const [countryCode, setCountryCode] = React.useState<string>(
    initialCurrency === "INR" ? "IN" : initialCurrency === "USD" ? "US" : "TH"
  );
  const [taxId, setTaxId] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [idempotencyKey, setIdempotencyKey] = React.useState(() =>
    generateClientIdempotencyKey()
  );

  // Step 3: Result & inline reference submission (Business/Paid only)
  const [createdResult, setCreatedResult] = React.useState<RegisterWorkspaceResult | null>(
    null
  );
  const [payMethod, setPayMethod] = React.useState<
    "bank_transfer" | "promptpay" | "corporate_po"
  >("bank_transfer");
  const [transactionRef, setTransactionRef] = React.useState("");
  const [amountMajor, setAmountMajor] = React.useState("");
  const [transferDate, setTransferDate] = React.useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [payerNote, setPayerNote] = React.useState("");
  const [paymentSubmitted, setPaymentSubmitted] = React.useState(false);

  const orgGuidance = useFormGuidance(ORG_FIELD_ORDER, ORG_FIELD_LABELS);
  const payGuidance = useFormGuidance(PAY_FIELD_ORDER, PAY_FIELD_LABELS);

  const isIndividual = accountTrack === "individual";
  const effectivePlanCode: "free" | "bronze" | "silver" = isIndividual ? "free" : planCode;

  // Sync user's name/email when already signed in
  React.useEffect(() => {
    if (currentUser) {
      if (!email) setEmail(currentUser.email);
      if (!fullName && currentUser.fullName) setFullName(currentUser.fullName);
    }
  }, [currentUser, email, fullName]);

  // Countdown timer for OTP resend
  React.useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setInterval(() => setResendCooldown((v) => Math.max(0, v - 1)), 1000);
    return () => window.clearInterval(t);
  }, [resendCooldown]);

  const catalogQuery = useQuery({
    queryKey: portalQueryKeys.catalog(currencyCode),
    queryFn: () => portalApi.getPublicCatalog(currencyCode),
    initialData: currencyCode === initialCatalog.currency.code ? initialCatalog : undefined,
    staleTime: 60_000,
  });

  const activeCatalog = catalogQuery.data ?? initialCatalog;
  const selectedPlanTier =
    activeCatalog.plans.find((p) => p.id === effectivePlanCode) ?? activeCatalog.plans[0];

  const quoteQuery = useQuery({
    queryKey: portalQueryKeys.quotePreview(
      effectivePlanCode,
      billingCycle,
      isIndividual ? 1 : seats,
      currencyCode
    ),
    queryFn: () =>
      portalApi.getQuotePreview({
        plan: effectivePlanCode,
        cycle: billingCycle,
        seats: isIndividual ? 1 : seats,
        currency: currencyCode,
      }),
    enabled:
      !isIndividual &&
      seats >= selectedPlanTier.seatConstraints.minUsers &&
      (selectedPlanTier.seatConstraints.maxUsers === null ||
        seats <= selectedPlanTier.seatConstraints.maxUsers),
    retry: false,
  });

  const sendOtpMutation = useMutation({
    mutationFn: (targetEmail: string) => portalApi.sendOtp(targetEmail),
    onSuccess: (res) => {
      setOtpSent(true);
      setDevOtpHint(res.devOtp ?? null);
      setResendCooldown(60);
      toast.success(`6-digit verification code sent to ${res.email}`);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const verifyOtpMutation = useMutation({
    mutationFn: () =>
      portalApi.verifyOtp({
        email: email.trim(),
        code: otpCode.trim(),
        fullName: fullName.trim() || undefined,
      }),
    onSuccess: (res) => {
      setAuthenticated(res.user);
      void queryClient.invalidateQueries({ queryKey: portalQueryKeys.me });
      toast.success("Email verified! Complete setup to open your workspace.");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const verifyMsMutation = useMutation({
    mutationFn: () => {
      const cleanEmail = email.trim().toLowerCase();
      return portalApi.verifyMicrosoft({
        email: cleanEmail,
        fullName: fullName.trim() || cleanEmail.split("@")[0],
        msOid: `ms-oid-${cleanEmail}`,
        msTid:
          cleanEmail.endsWith("@gmail.com") || cleanEmail.endsWith("@hotmail.com")
            ? "9188040d-6c67-4c5b-b112-36a304b66dad"
            : `ms-tid-${cleanEmail.split("@")[1] ?? "org"}`,
      });
    },
    onSuccess: (res) => {
      setAuthenticated(res.user);
      void queryClient.invalidateQueries({ queryKey: portalQueryKeys.me });
      toast.success("Microsoft account verified!");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const registerMutation = useMutation({
    mutationFn: () => {
      if (isIndividual) {
        return portalApi.registerWorkspace(
          {
            orgType: "individual",
            countryCode,
            fullName: fullName.trim(),
            planCode: "free",
            billingCycle: "yearly",
            currencyCode,
            seatCount: 1,
            activationChoice: "instant",
          },
          idempotencyKey
        );
      }

      return portalApi.registerWorkspace(
        {
          organizationName: organizationName.trim(),
          orgType,
          countryCode,
          taxId: taxId.trim() || undefined,
          fullName: fullName.trim(),
          phone: phone.trim() || undefined,
          planCode,
          billingCycle,
          currencyCode,
          seatCount: seats,
          activationChoice:
            planCode === "free"
              ? "instant"
              : planCode === "bronze"
                ? bronzeActivation
                : "manual_invoice",
        },
        idempotencyKey
      );
    },
    onSuccess: (res) => {
      setCreatedResult(res);
      setActiveWorkspaceId(res.workspace.id);
      if (res.invoice) {
        setAmountMajor((res.invoice.totalMinor / 100).toFixed(2));
      }
      void queryClient.invalidateQueries({ queryKey: ["portal", "console"] });
      toast.success(
        res.invoice
          ? `Invoice ${res.invoice.invoiceNumber} generated! Submit your transfer reference below.`
          : isIndividual
            ? "Your personal workspace is ready to launch!"
            : "Workspace provisioned and ready to open!"
      );
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const submitPaymentMutation = useMutation({
    mutationFn: () => {
      if (!createdResult?.invoice) {
        throw new Error("Invoice reference missing.");
      }
      const parsedAmount = Number.parseFloat(amountMajor);
      return portalApi.submitPaymentReference(
        createdResult.invoice.invoiceNumber,
        {
          method: payMethod,
          transactionRef: transactionRef.trim(),
          amountMinor: Math.round(parsedAmount * 100),
          transferDate,
          payerNote: payerNote.trim() || undefined,
        },
        createdResult.workspace.id
      );
    },
    onSuccess: async () => {
      setPaymentSubmitted(true);
      if (createdResult?.workspace.id) {
        setActiveWorkspaceId(createdResult.workspace.id);
      }
      queryClient.removeQueries({ queryKey: ["portal", "console"] });
      await queryClient.invalidateQueries({ queryKey: ["portal", "console"] });
      toast.success(
        "Payment reference submitted! Opening Customer Console with latest status..."
      );
      router.replace("/console?tab=billing");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const handleTrackSwitch = (nextTrack: AccountTrack) => {
    setAccountTrack(nextTrack);
    orgGuidance.clearAllErrors();
    if (nextTrack === "individual") {
      setPlanCode("free");
      setSeats(1);
    } else if (planCode === "free") {
      setPlanCode("bronze");
      setSeats(10);
    }
  };

  const handlePlanSelect = (nextPlan: "free" | "bronze" | "silver") => {
    setPlanCode(nextPlan);
    setSeats((prev) => defaultSeatsForPlan(nextPlan, prev));
    orgGuidance.clearFieldError("seatCount");
  };

  const handleCurrencySelect = (nextCurr: CurrencyCode) => {
    setCurrencyCode(nextCurr);
    setCountryCode(nextCurr === "INR" ? "IN" : nextCurr === "USD" ? "US" : "TH");
  };

  const handleBackToStep1 = async () => {
    try {
      await portalApi.logout();
    } catch {
      // ignore logout transport error
    }
    runAllSessionCleanups();
    broadcastSessionEvent("LOGOUT");
    setOtpSent(false);
    setOtpCode("");
    setDevOtpHint(null);
    toast.info("Signed out — you can now choose a different account.");
  };

  const handleRegisterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (fullName.trim().length < 2) {
      errs.fullName = "Enter your full name.";
    }
    if (!isIndividual) {
      if (organizationName.trim().length < 2) {
        errs.organizationName = "Enter your school or company name.";
      }
      const { minUsers, maxUsers } = selectedPlanTier.seatConstraints;
      if (seats < minUsers) {
        errs.seatCount = `${selectedPlanTier.name} requires at least ${minUsers} users.`;
      } else if (maxUsers !== null && seats > maxUsers) {
        errs.seatCount = `${selectedPlanTier.name} supports up to ${maxUsers} users.`;
      }
    }
    if (Object.keys(errs).length > 0) {
      orgGuidance.reportErrors(errs);
      return;
    }
    orgGuidance.clearAllErrors();
    registerMutation.mutate();
  };

  const handlePaymentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (transactionRef.trim().length < 4) {
      errs.transactionRef = "Enter your bank transfer, PromptPay, or PO reference ID.";
    }
    const amt = Number.parseFloat(amountMajor);
    if (Number.isNaN(amt) || amt <= 0) {
      errs.amountMajor = "Enter a valid transfer amount.";
    }
    if (!transferDate) {
      errs.transferDate = "Select the transfer date.";
    }
    if (Object.keys(errs).length > 0) {
      payGuidance.reportErrors(errs);
      return;
    }
    payGuidance.clearAllErrors();
    submitPaymentMutation.mutate();
  };

  const currentStep = createdResult
    ? 3
    : authStatus === "authenticated" && currentUser
      ? 2
      : 1;

  const safeLaunchUrl = safeExternalUrl(createdResult?.workspace.launchUrl);

  const stepLabels = isIndividual
    ? [
        { n: 1, label: "Sign In" },
        { n: 2, label: "Personal Setup" },
        { n: 3, label: "Open App" },
      ]
    : [
        { n: 1, label: "Verify Identity" },
        { n: 2, label: "Organization & Plan" },
        { n: 3, label: "Launch / Invoice" },
      ];

  return (
    <section className="xt-page-canvas min-h-[calc(100vh-8rem)] py-8 lg:py-12">
      <div className="xt-page-container">
        {/* Top Navigation + Progress */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/pricing"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--xt-brand)] hover:text-[var(--xt-brand-hover)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to plans &amp; pricing
          </Link>

          <ol className="flex items-center gap-2 text-xs" aria-label="Onboarding progress">
            {stepLabels.map((s) => {
              const done = currentStep > s.n;
              const active = currentStep === s.n;
              return (
                <li
                  key={s.n}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-medium",
                    active
                      ? "border-[var(--xt-brand)] bg-[var(--xt-brand-soft)] text-[var(--xt-brand-deep)]"
                      : done
                        ? "border-[var(--xt-success-border)] bg-[var(--xt-success-soft)] text-[var(--xt-success)]"
                        : "border-[var(--xt-border)] bg-white text-[var(--xt-ink-muted)]"
                  )}
                >
                  <span className="font-mono text-[11px] font-bold">
                    {done ? "✓" : s.n}
                  </span>
                  <span>{s.label}</span>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Account Track Selector (Steps 1 & 2) */}
        {currentStep < 3 && (
          <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => handleTrackSwitch("individual")}
              className={cn(
                "flex items-start gap-3.5 rounded-lg border p-4 text-left transition-all",
                isIndividual
                  ? "border-2 border-[var(--xt-brand)] bg-white shadow-xs"
                  : "border-[var(--xt-border)] bg-white/70 hover:border-[var(--xt-border-strong)]"
              )}
            >
              <div
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-md",
                  isIndividual
                    ? "bg-[var(--xt-brand-soft)] text-[var(--xt-brand)]"
                    : "bg-[var(--xt-surface-subtle)] text-[var(--xt-ink-muted)]"
                )}
              >
                <User className="h-4.5 w-4.5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-heading text-sm font-bold text-[var(--xt-ink)]">
                    Personal / Individual
                  </span>
                  <Badge variant="success">Free · Instant App Access</Badge>
                </div>
                <p className="mt-1 text-xs text-[var(--xt-ink-secondary)]">
                  For solo users. No organization name, tax ID, or invoice — verify your account and open the app immediately.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleTrackSwitch("organization")}
              className={cn(
                "flex items-start gap-3.5 rounded-lg border p-4 text-left transition-all",
                !isIndividual
                  ? "border-2 border-[var(--xt-brand)] bg-white shadow-xs"
                  : "border-[var(--xt-border)] bg-white/70 hover:border-[var(--xt-border-strong)]"
              )}
            >
              <div
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-md",
                  !isIndividual
                    ? "bg-[var(--xt-brand-soft)] text-[var(--xt-brand)]"
                    : "bg-[var(--xt-surface-subtle)] text-[var(--xt-ink-muted)]"
                )}
              >
                <Building2 className="h-4.5 w-4.5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-heading text-sm font-bold text-[var(--xt-ink)]">
                    School / Business Team
                  </span>
                  <Badge variant="info">Bronze Trial · Silver · Gold</Badge>
                </div>
                <p className="mt-1 text-xs text-[var(--xt-ink-secondary)]">
                  For schools, teams, and institutions needing multi-seat management, OCR/AI Chat, VAT/GST invoices, and shared workspaces.
                </p>
              </div>
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* LEFT WORKBENCH COLUMN */}
          <div className="lg:col-span-7">
            {currentStep === 1 && (
              <Card accentStrip>
                <CardHeader>
                  <div className="xt-eyebrow mb-2 w-fit">
                    Step 1 of 3 · {isIndividual ? "Personal Account" : "Team Account"}
                  </div>
                  <CardTitle className="text-[20px]">
                    {isIndividual
                      ? "Sign in with your Microsoft or personal email"
                      : "Verify your work or Microsoft account"}
                  </CardTitle>
                  <CardDescription>
                    Both personal emails (@gmail.com, @hotmail.com) linked to a Microsoft account and Microsoft 365 work/school accounts sign in seamlessly.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  <Tabs
                    value={authMode}
                    onValueChange={(v) => setAuthMode(v as "microsoft" | "otp")}
                  >
                    <TabsList className="w-full sm:w-auto">
                      <TabsTrigger value="microsoft">
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Continue with Microsoft
                      </TabsTrigger>
                      <TabsTrigger value="otp">
                        <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                        Email 6-Digit Code
                      </TabsTrigger>
                    </TabsList>

                    <TabsContent value="microsoft" className="space-y-4">
                      <Alert variant="info">
                        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                        <div>
                          <AlertTitle>Microsoft Account (/common)</AlertTitle>
                          <AlertDescription>
                            Enter the email tied to your Microsoft account to sign directly into your XecTec App Workspace.
                          </AlertDescription>
                        </div>
                      </Alert>

                      <form
                        noValidate
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!email.includes("@")) {
                            toast.error("Please enter a valid Microsoft-linked email address.");
                            return;
                          }
                          verifyMsMutation.mutate();
                        }}
                        className="space-y-4"
                      >
                        <FormField id="ms-fullname" label="Full name" required>
                          <Input
                            id="ms-fullname"
                            placeholder={isIndividual ? "Niran S." : "Dr. Somchai Prasert"}
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                          />
                        </FormField>

                        <FormField
                          id="ms-email"
                          label="Microsoft-linked email"
                          required
                          hint="Personal @gmail.com / @hotmail.com Microsoft account OR work M365 email."
                        >
                          <Input
                            id="ms-email"
                            type="email"
                            placeholder={isIndividual ? "you@gmail.com" : "director@school.ac.th"}
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                          />
                        </FormField>

                        <Button
                          type="submit"
                          className="w-full"
                          disabled={verifyMsMutation.isPending}
                        >
                          {verifyMsMutation.isPending
                            ? "Verifying Microsoft identity..."
                            : "Verify & Continue with Microsoft"}
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </form>
                    </TabsContent>

                    <TabsContent value="otp" className="space-y-4">
                      <form
                        noValidate
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!otpSent) {
                            if (!email.includes("@")) {
                              toast.error("Enter a valid email address.");
                              return;
                            }
                            sendOtpMutation.mutate(email.trim());
                          } else {
                            if (otpCode.length !== 6) {
                              toast.error("Enter all 6 digits from your verification code.");
                              return;
                            }
                            verifyOtpMutation.mutate();
                          }
                        }}
                        className="space-y-4"
                      >
                        <FormField id="otp-fullname" label="Full name" required>
                          <Input
                            id="otp-fullname"
                            placeholder={isIndividual ? "Niran S." : "Dr. Somchai Prasert"}
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            disabled={otpSent}
                          />
                        </FormField>

                        <FormField id="otp-email" label="Email address" required>
                          <Input
                            id="otp-email"
                            type="email"
                            placeholder={isIndividual ? "you@gmail.com" : "director@school.ac.th"}
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            disabled={otpSent}
                          />
                        </FormField>

                        {otpSent && (
                          <div className="space-y-3 rounded-lg border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[var(--xt-ink)]">
                                Enter 6-digit verification code
                              </span>
                              <div className="flex items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOtpSent(false);
                                    setOtpCode("");
                                    setDevOtpHint(null);
                                  }}
                                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--xt-ink-secondary)] hover:text-[var(--xt-ink)]"
                                >
                                  <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                                  Edit email
                                </button>
                                <button
                                  type="button"
                                  disabled={resendCooldown > 0 || sendOtpMutation.isPending}
                                  onClick={() => sendOtpMutation.mutate(email.trim())}
                                  className="text-xs font-semibold text-[var(--xt-brand)] disabled:text-[var(--xt-ink-muted)]"
                                >
                                  {resendCooldown > 0
                                    ? `Resend in ${resendCooldown}s`
                                    : "Resend code"}
                                </button>
                              </div>
                            </div>

                            <OtpInputBoxes
                              value={otpCode}
                              onChange={setOtpCode}
                              disabled={verifyOtpMutation.isPending}
                            />

                            {devOtpHint && (
                              <div className="flex items-center justify-between rounded border border-[var(--xt-brand-border)] bg-[var(--xt-brand-soft)] px-3 py-2 text-xs text-[var(--xt-brand-deep)]">
                                <span>
                                  Dev OTP: <strong className="font-mono">{devOtpHint}</strong>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setOtpCode(devOtpHint)}
                                  className="font-semibold underline"
                                >
                                  Fill code
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        <Button
                          type="submit"
                          className="w-full"
                          disabled={sendOtpMutation.isPending || verifyOtpMutation.isPending}
                        >
                          {!otpSent
                            ? sendOtpMutation.isPending
                              ? "Sending verification code..."
                              : "Send 6-digit code"
                            : verifyOtpMutation.isPending
                              ? "Verifying..."
                              : "Verify code & continue"}
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </form>
                    </TabsContent>
                  </Tabs>

                  <p className="border-t border-[var(--xt-border)] pt-4 text-xs text-[var(--xt-ink-secondary)]">
                    Already have a workspace?{" "}
                    <Link
                      href="/login"
                      className="font-semibold text-[var(--xt-brand)] hover:underline"
                    >
                      Sign in to Customer Console
                    </Link>
                  </p>
                </CardContent>
              </Card>
            )}

            {currentStep === 2 && (
              <Card accentStrip>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="xt-eyebrow">
                      Step 2 of 3 · {isIndividual ? "Personal Free Workspace" : "Organization & Plan"}
                    </div>
                    {currentUser && (
                      <Badge variant="success" shape="pill">
                        Verified: {currentUser.email}
                      </Badge>
                    )}
                  </div>
                  <CardTitle className="mt-1 text-[20px]">
                    {isIndividual
                      ? "Ready to open your personal workspace"
                      : "Configure your organization & subscription"}
                  </CardTitle>
                  <CardDescription>
                    {isIndividual
                      ? "No company details, tax ID, or invoicing needed. Confirm your name and region to start using XecTec immediately."
                      : "No subdomain setup needed — your workspace launches on a managed regional app node assigned automatically or by XecTec Ops."}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form noValidate onSubmit={handleRegisterSubmit} className="space-y-5">
                    <ValidationSummaryBanner
                      errors={orgGuidance.summaryList}
                      onSelectField={orgGuidance.focusField}
                    />

                    {isIndividual ? (
                      /* STREAMLINED INDIVIDUAL REGISTRATION (ZERO ORG/INVOICE FIELDS) */
                      <div className="space-y-4">
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <FormField
                            id="fullName"
                            label="Your display name"
                            required
                            error={orgGuidance.errors.fullName}
                          >
                            <Input
                              id="fullName"
                              placeholder="Niran S."
                              value={fullName}
                              aria-invalid={Boolean(orgGuidance.errors.fullName)}
                              onChange={(e) => {
                                setFullName(e.target.value);
                                orgGuidance.clearFieldError("fullName");
                              }}
                            />
                          </FormField>

                          <FormField
                            id="country-code"
                            label="Preferred region"
                            hint="Selects the closest regional App Workspace node."
                          >
                            <Select value={countryCode} onValueChange={setCountryCode}>
                              <SelectTrigger id="country-code">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="TH">Thailand (TH)</SelectItem>
                                <SelectItem value="IN">India (IN)</SelectItem>
                                <SelectItem value="US">United States (US)</SelectItem>
                                <SelectItem value="SG">Singapore (SG)</SelectItem>
                              </SelectContent>
                            </Select>
                          </FormField>
                        </div>

                        <Alert variant="success">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                          <div>
                            <AlertTitle>Instant Free Activation</AlertTitle>
                            <AlertDescription>
                              Includes 100 GB personal document storage, folders, previews, and metadata search. Upgrade to a team plan anytime later if needed.
                            </AlertDescription>
                          </div>
                        </Alert>
                      </div>
                    ) : (
                      /* FULL SCHOOL / BUSINESS REGISTRATION */
                      <>
                        {/* Plan Selector Grid */}
                        <div className="space-y-2">
                          <span className="xt-label-micro">Select Team Plan Tier</span>
                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                            {(["free", "bronze", "silver"] as const).map((tierId) => {
                              const tier = activeCatalog.plans.find((p) => p.id === tierId);
                              if (!tier) return null;
                              const selected = planCode === tierId;
                              return (
                                <button
                                  key={tierId}
                                  type="button"
                                  onClick={() => handlePlanSelect(tierId)}
                                  className={cn(
                                    "flex flex-col items-start rounded-lg border p-3.5 text-left transition-all",
                                    selected
                                      ? "border-2 border-[var(--xt-brand)] bg-[var(--xt-brand-soft)]/50"
                                      : "border-[var(--xt-border)] bg-white hover:border-[var(--xt-border-strong)]"
                                  )}
                                >
                                  <div className="flex w-full items-center justify-between">
                                    <span className="font-heading text-sm font-bold text-[var(--xt-ink)]">
                                      {tier.name}
                                    </span>
                                    {tier.popular && <Badge variant="brand">Popular</Badge>}
                                  </div>
                                  <span className="mt-1 font-mono text-xs text-[var(--xt-ink-secondary)]">
                                    {tier.storage} · {tier.seatConstraints.label}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                          <p className="text-xs text-[var(--xt-ink-muted)]">
                            Need Gold Enterprise (1–5 TB, LMS, Public Chat, 5-year term)?{" "}
                            <Link
                              href="/contact-sales"
                              className="font-semibold text-[var(--xt-brand)] hover:underline"
                            >
                              Request an Enterprise Gold quote
                            </Link>
                          </p>
                        </div>

                        {/* Billing Cadence & Currency */}
                        {planCode !== "free" && (
                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <FormField id="billing-cycle" label="Billing cycle">
                              <Select
                                value={billingCycle}
                                onValueChange={(v) => setBillingCycle(v as BillingCycle)}
                              >
                                <SelectTrigger id="billing-cycle">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="yearly">
                                    Billed yearly (Save up to 17%)
                                  </SelectItem>
                                  <SelectItem value="monthly">Billed monthly</SelectItem>
                                </SelectContent>
                              </Select>
                            </FormField>

                            <FormField id="currency-code" label="Billing currency">
                              <Select
                                value={currencyCode}
                                onValueChange={(v) => handleCurrencySelect(v as CurrencyCode)}
                              >
                                <SelectTrigger id="currency-code">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="THB">
                                    ฿ THB — Thai Baht (7% VAT)
                                  </SelectItem>
                                  <SelectItem value="INR">
                                    ₹ INR — Indian Rupee (18% GST)
                                  </SelectItem>
                                  <SelectItem value="USD">$ USD — US Dollar</SelectItem>
                                </SelectContent>
                              </Select>
                            </FormField>
                          </div>
                        )}

                        {/* Bronze Trial vs Immediate Invoice Choice */}
                        {planCode === "bronze" && (
                          <div className="space-y-2 rounded-lg border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-3.5">
                            <span className="xt-label-micro">Bronze Activation Option</span>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <button
                                type="button"
                                onClick={() => setBronzeActivation("trial")}
                                className={cn(
                                  "rounded-md border p-3 text-left text-xs transition-colors",
                                  bronzeActivation === "trial"
                                    ? "border-[var(--xt-brand)] bg-white font-semibold text-[var(--xt-brand-deep)] shadow-xs"
                                    : "border-[var(--xt-border)] bg-transparent text-[var(--xt-ink-secondary)]"
                                )}
                              >
                                <div className="font-semibold text-[var(--xt-ink)]">
                                  Start 14-day Free Trial
                                </div>
                                <div className="mt-0.5 text-[11.5px] font-normal text-[var(--xt-ink-muted)]">
                                  Instant access · No card or invoice today
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={() => setBronzeActivation("manual_invoice")}
                                className={cn(
                                  "rounded-md border p-3 text-left text-xs transition-colors",
                                  bronzeActivation === "manual_invoice"
                                    ? "border-[var(--xt-brand)] bg-white font-semibold text-[var(--xt-brand-deep)] shadow-xs"
                                    : "border-[var(--xt-border)] bg-transparent text-[var(--xt-ink-secondary)]"
                                )}
                              >
                                <div className="font-semibold text-[var(--xt-ink)]">
                                  Issue Tax Invoice Now
                                </div>
                                <div className="mt-0.5 text-[11.5px] font-normal text-[var(--xt-ink-muted)]">
                                  Pay by Bank Transfer / PromptPay / PO Ref
                                </div>
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Organization Details */}
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <FormField
                            id="organizationName"
                            label="Organization / School name"
                            required
                            error={orgGuidance.errors.organizationName}
                          >
                            <Input
                              id="organizationName"
                              placeholder="St. Paul International Academy"
                              value={organizationName}
                              aria-invalid={Boolean(orgGuidance.errors.organizationName)}
                              onChange={(e) => {
                                setOrganizationName(e.target.value);
                                orgGuidance.clearFieldError("organizationName");
                              }}
                            />
                          </FormField>

                          <FormField
                            id="fullName"
                            label="Your full name"
                            required
                            error={orgGuidance.errors.fullName}
                          >
                            <Input
                              id="fullName"
                              placeholder="Dr. Somchai Prasert"
                              value={fullName}
                              aria-invalid={Boolean(orgGuidance.errors.fullName)}
                              onChange={(e) => {
                                setFullName(e.target.value);
                                orgGuidance.clearFieldError("fullName");
                              }}
                            />
                          </FormField>
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                          <FormField id="org-type" label="Organization type">
                            <Select
                              value={orgType}
                              onValueChange={(v) => setOrgType(v as "school" | "business")}
                            >
                              <SelectTrigger id="org-type">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="school">School / Institution</SelectItem>
                                <SelectItem value="business">Business / Company</SelectItem>
                              </SelectContent>
                            </Select>
                          </FormField>

                          <FormField id="country-code" label="Country / Region">
                            <Select value={countryCode} onValueChange={setCountryCode}>
                              <SelectTrigger id="country-code">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="TH">Thailand (TH)</SelectItem>
                                <SelectItem value="IN">India (IN)</SelectItem>
                                <SelectItem value="US">United States (US)</SelectItem>
                                <SelectItem value="SG">Singapore (SG)</SelectItem>
                              </SelectContent>
                            </Select>
                          </FormField>

                          <FormField
                            id="seatCount"
                            label="Licensed seats"
                            required
                            hint={selectedPlanTier.seatConstraints.label}
                            error={orgGuidance.errors.seatCount}
                          >
                            <Input
                              id="seatCount"
                              type="number"
                              min={selectedPlanTier.seatConstraints.minUsers}
                              max={selectedPlanTier.seatConstraints.maxUsers ?? 10000}
                              value={seats}
                              className="font-mono tabular-nums"
                              aria-invalid={Boolean(orgGuidance.errors.seatCount)}
                              onChange={(e) => {
                                setSeats(Number.parseInt(e.target.value, 10) || 1);
                                orgGuidance.clearFieldError("seatCount");
                              }}
                            />
                          </FormField>
                        </div>

                        {planCode !== "free" && (
                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <FormField
                              id="tax-id"
                              label="Tax ID / VAT / GSTIN"
                              hint="Optional"
                            >
                              <Input
                                id="tax-id"
                                placeholder="0105568001234"
                                value={taxId}
                                onChange={(e) => setTaxId(e.target.value)}
                              />
                            </FormField>
                            <FormField id="phone" label="Phone number" hint="Optional">
                              <Input
                                id="phone"
                                type="tel"
                                placeholder="+66 81 234 5678"
                                value={phone}
                                onChange={(e) => setPhone(e.target.value)}
                              />
                            </FormField>
                          </div>
                        )}
                      </>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => void handleBackToStep1()}
                      >
                        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                        Back / Switch Account
                      </Button>

                      <Button
                        type="submit"
                        size="lg"
                        className="flex-1 sm:flex-none"
                        disabled={registerMutation.isPending}
                      >
                        {registerMutation.isPending
                          ? "Setting up workspace..."
                          : isIndividual
                            ? "Launch My Personal Workspace"
                            : planCode === "free"
                              ? "Create Free Team Workspace"
                              : planCode === "bronze" && bronzeActivation === "trial"
                                ? "Start 14-Day Bronze Trial"
                                : `Generate ${selectedPlanTier.name} Tax Invoice`}
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            )}

            {currentStep === 3 && createdResult && (
              <Card accentStrip featured={!createdResult.invoice}>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StatusBadge status={createdResult.workspace.status} />
                    {createdResult.invoice && (
                      <CopyChip value={createdResult.invoice.invoiceNumber} />
                    )}
                  </div>
                  <CardTitle className="mt-1 text-[22px]">
                    {createdResult.invoice
                      ? paymentSubmitted
                        ? "Payment reference received"
                        : `Invoice ${createdResult.invoice.invoiceNumber} ready`
                      : createdResult.workspace.orgType === "individual"
                        ? "Your personal workspace is ready!"
                        : `${createdResult.workspace.organizationName} is live!`}
                  </CardTitle>
                  <CardDescription>
                    {createdResult.invoice
                      ? paymentSubmitted
                        ? "Our Finance team will verify your reference against bank statements and activate your regional App Workspace automatically."
                        : "Transfer the invoice amount below and enter your Bank / PromptPay / PO reference ID for rapid activation."
                      : "Your workspace is provisioned and active. Click below to open XecTec directly using your Microsoft account."}
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-5">
                  {/* Instant Active / Trialing Launch Block */}
                  {!createdResult.invoice && (
                    <div className="space-y-4">
                      <div className="xt-surface-muted flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
                        <div className="space-y-1">
                          <div className="xt-label-micro">Assigned App Workspace URL</div>
                          <div className="flex items-center gap-2 font-mono text-sm font-semibold text-[var(--xt-ink)]">
                            <Server className="h-4 w-4 text-[var(--xt-brand)]" />
                            <span>
                              {createdResult.workspace.launchUrl ?? "Assigned in console"}
                            </span>
                          </div>
                        </div>
                        {createdResult.workspace.launchUrl && (
                          <CopyChip value={createdResult.workspace.launchUrl} />
                        )}
                      </div>

                      <div className="flex flex-wrap gap-3">
                        {safeLaunchUrl && (
                          <Button asChild size="lg">
                            <a
                              href={safeLaunchUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              Open XecTec App Now
                              <ExternalLink className="h-4 w-4" aria-hidden="true" />
                            </a>
                          </Button>
                        )}
                        <Button
                          variant="secondary"
                          size="lg"
                          onClick={() => router.push("/console")}
                        >
                          Open Account Console
                        </Button>
                        <Button
                          variant="ghost"
                          size="lg"
                          onClick={() => {
                            setCreatedResult(null);
                            setIdempotencyKey(generateClientIdempotencyKey());
                          }}
                        >
                          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                          Create Another Workspace
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Manual Invoice Reference Flow (Business Paid Only) */}
                  {createdResult.invoice && (
                    <div className="space-y-5">
                      <div className="rounded-lg border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-4 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--xt-border)] pb-3">
                          <div className="flex items-center gap-2 font-heading text-sm font-bold text-[var(--xt-ink)]">
                            <ReceiptText className="h-4 w-4 text-[var(--xt-brand)]" />
                            <span>Transfer Instructions</span>
                          </div>
                          <span className="font-mono text-sm font-bold text-[var(--xt-brand-deep)] tabular-nums">
                            {formatMinorCurrency(
                              createdResult.invoice.totalMinor,
                              createdResult.invoice.currencyCode
                            )}
                          </span>
                        </div>
                        <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div>
                            <dt className="text-[var(--xt-ink-muted)]">Invoice Number</dt>
                            <dd className="mt-0.5 font-mono font-semibold text-[var(--xt-ink)]">
                              {createdResult.invoice.invoiceNumber}
                            </dd>
                          </div>
                          {createdResult.paymentInstructions?.bankName && (
                            <div>
                              <dt className="text-[var(--xt-ink-muted)]">Bank</dt>
                              <dd className="mt-0.5 font-semibold text-[var(--xt-ink)]">
                                {String(createdResult.paymentInstructions.bankName)}
                              </dd>
                            </div>
                          )}
                          {createdResult.paymentInstructions?.accountName && (
                            <div>
                              <dt className="text-[var(--xt-ink-muted)]">Account Name</dt>
                              <dd className="mt-0.5 font-semibold text-[var(--xt-ink)]">
                                {String(createdResult.paymentInstructions.accountName)}
                              </dd>
                            </div>
                          )}
                          {createdResult.paymentInstructions?.accountNumber && (
                            <div>
                              <dt className="text-[var(--xt-ink-muted)]">Account Number</dt>
                              <dd className="mt-0.5 font-mono font-semibold text-[var(--xt-ink)]">
                                {String(createdResult.paymentInstructions.accountNumber)}
                              </dd>
                            </div>
                          )}
                          {createdResult.paymentInstructions?.promptPayId && (
                            <div>
                              <dt className="text-[var(--xt-ink-muted)]">PromptPay ID</dt>
                              <dd className="mt-0.5 font-mono font-semibold text-[var(--xt-ink)]">
                                {String(createdResult.paymentInstructions.promptPayId)}
                              </dd>
                            </div>
                          )}
                        </dl>
                      </div>

                      {paymentSubmitted ? (
                        <Alert variant="success">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                          <div>
                            <AlertTitle>
                              Reference {transactionRef} queued for verification
                            </AlertTitle>
                            <AlertDescription>
                              Track approval progress and launch your workspace from your Customer Console once Finance confirms settlement.
                            </AlertDescription>
                          </div>
                        </Alert>
                      ) : (
                        <form noValidate onSubmit={handlePaymentSubmit} className="space-y-4">
                          <ValidationSummaryBanner
                            errors={payGuidance.summaryList}
                            onSelectField={payGuidance.focusField}
                          />

                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <FormField id="pay-method" label="Payment method">
                              <Select
                                value={payMethod}
                                onValueChange={(v) =>
                                  setPayMethod(
                                    v as "bank_transfer" | "promptpay" | "corporate_po"
                                  )
                                }
                              >
                                <SelectTrigger id="pay-method">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                                  <SelectItem value="promptpay">PromptPay</SelectItem>
                                  <SelectItem value="corporate_po">Corporate PO</SelectItem>
                                </SelectContent>
                              </Select>
                            </FormField>

                            <FormField
                              id="transactionRef"
                              label="Bank / PromptPay / PO Reference ID"
                              required
                              error={payGuidance.errors.transactionRef}
                            >
                              <Input
                                id="transactionRef"
                                placeholder="e.g. KBANK-2026-998877"
                                className="font-mono"
                                value={transactionRef}
                                aria-invalid={Boolean(payGuidance.errors.transactionRef)}
                                onChange={(e) => {
                                  setTransactionRef(e.target.value);
                                  payGuidance.clearFieldError("transactionRef");
                                }}
                              />
                            </FormField>
                          </div>

                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <FormField
                              id="amountMajor"
                              label={`Amount transferred (${createdResult.invoice.currencyCode})`}
                              required
                              error={payGuidance.errors.amountMajor}
                            >
                              <Input
                                id="amountMajor"
                                type="number"
                                step="0.01"
                                className="font-mono tabular-nums"
                                value={amountMajor}
                                aria-invalid={Boolean(payGuidance.errors.amountMajor)}
                                onChange={(e) => {
                                  setAmountMajor(e.target.value);
                                  payGuidance.clearFieldError("amountMajor");
                                }}
                              />
                            </FormField>

                            <FormField
                              id="transferDate"
                              label="Transfer date"
                              required
                              error={payGuidance.errors.transferDate}
                            >
                              <Input
                                id="transferDate"
                                type="date"
                                value={transferDate}
                                aria-invalid={Boolean(payGuidance.errors.transferDate)}
                                onChange={(e) => {
                                  setTransferDate(e.target.value);
                                  payGuidance.clearFieldError("transferDate");
                                }}
                              />
                            </FormField>
                          </div>

                          <FormField id="payer-note" label="Payer note" hint="Optional memo">
                            <Input
                              id="payer-note"
                              placeholder="Account name or PO reference note"
                              value={payerNote}
                              onChange={(e) => setPayerNote(e.target.value)}
                            />
                          </FormField>

                          <div className="flex flex-wrap gap-3">
                            <Button
                              type="submit"
                              disabled={submitPaymentMutation.isPending}
                            >
                              {submitPaymentMutation.isPending
                                ? "Submitting reference..."
                                : "Submit Payment Reference"}
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() => router.push("/console")}
                            >
                              Pay later in Console
                            </Button>
                          </div>
                        </form>
                      )}

                      {paymentSubmitted && (
                        <Button onClick={() => router.push("/console")}>
                          Open Customer Console
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
          </div>

          {/* RIGHT STICKY LIVE BLUEPRINT & PRICING CARD */}
          <aside className="lg:sticky lg:top-24 lg:col-span-5">
            <Card featured accentStrip>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {isIndividual ? (
                      <User className="h-4 w-4 text-[var(--xt-brand)]" />
                    ) : (
                      <Building2 className="h-4 w-4 text-[var(--xt-brand)]" />
                    )}
                    <CardTitle>
                      {isIndividual
                        ? "Personal Free Workspace"
                        : `${selectedPlanTier.name} Blueprint`}
                    </CardTitle>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {!isIndividual && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          void catalogQuery.refetch();
                          void quoteQuery.refetch();
                          toast.info("Refreshed live pricing & tax quote.");
                        }}
                        aria-label="Refresh quote"
                      >
                        <RefreshCw
                          className={cn(
                            "h-3.5 w-3.5",
                            (catalogQuery.isFetching || quoteQuery.isFetching) &&
                              "animate-spin"
                          )}
                          aria-hidden="true"
                        />
                      </Button>
                    )}
                    <Badge variant="info">{isIndividual ? "FREE" : currencyCode}</Badge>
                  </div>
                </div>
                <CardDescription>
                  {isIndividual
                    ? "Private document workspace for individual use — zero invoicing or company setup required."
                    : selectedPlanTier.tagline}
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-2 rounded-md border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-3 text-xs">
                  <div>
                    <div className="xt-label-micro">Storage Quota</div>
                    <div className="mt-0.5 font-mono font-semibold text-[var(--xt-ink)]">
                      {selectedPlanTier.storage}
                    </div>
                  </div>
                  <div>
                    <div className="xt-label-micro">Account Type</div>
                    <div className="mt-0.5 font-mono font-semibold text-[var(--xt-ink)] tabular-nums">
                      {isIndividual ? "1 personal user" : `${seats} users`}
                    </div>
                  </div>
                </div>

                {/* Live DB Quote Breakdown (Hidden clutter for Personal Free) */}
                <div className="space-y-2 border-t border-[var(--xt-border)] pt-4 text-xs">
                  {isIndividual || effectivePlanCode === "free" ? (
                    <div className="flex items-baseline justify-between">
                      <span className="text-[var(--xt-ink-secondary)]">
                        {isIndividual ? "Always free · No invoice" : "Total due today"}
                      </span>
                      <span className="font-heading text-2xl font-bold text-[var(--xt-success)]">
                        {activeCatalog.currency.symbol}0
                      </span>
                    </div>
                  ) : effectivePlanCode === "bronze" && bronzeActivation === "trial" ? (
                    <>
                      <div className="flex items-baseline justify-between">
                        <span className="text-[var(--xt-ink-secondary)]">
                          Due today (14-day trial)
                        </span>
                        <span className="font-heading text-2xl font-bold text-[var(--xt-success)]">
                          {activeCatalog.currency.symbol}0
                        </span>
                      </div>
                      {quoteQuery.data && (
                        <p className="font-mono text-[11.5px] text-[var(--xt-ink-muted)] tabular-nums">
                          After trial:{" "}
                          {formatMinorCurrency(
                            quoteQuery.data.totalMinor,
                            quoteQuery.data.currency.code
                          )}{" "}
                          / {billingCycle === "yearly" ? "year" : "month"} incl.{" "}
                          {quoteQuery.data.taxName}
                        </p>
                      )}
                    </>
                  ) : quoteQuery.data ? (
                    <>
                      <div className="flex justify-between">
                        <span className="text-[var(--xt-ink-secondary)]">
                          {seats} seats × {quoteQuery.data.billingMonths} mo
                        </span>
                        <span className="font-mono font-medium text-[var(--xt-ink)] tabular-nums">
                          {formatMinorCurrency(
                            quoteQuery.data.subtotalMinor,
                            quoteQuery.data.currency.code
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--xt-ink-secondary)]">
                          {quoteQuery.data.taxName} (
                          {(quoteQuery.data.taxRateBps / 100).toFixed(0)}%)
                        </span>
                        <span className="font-mono text-[var(--xt-ink-secondary)] tabular-nums">
                          {formatMinorCurrency(
                            quoteQuery.data.taxMinor,
                            quoteQuery.data.currency.code
                          )}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between border-t border-[var(--xt-border)] pt-3">
                        <span className="font-semibold text-[var(--xt-ink)]">
                          Invoice Total
                        </span>
                        <span className="font-heading text-2xl font-bold text-[var(--xt-brand-deep)] tabular-nums">
                          {formatMinorCurrency(
                            quoteQuery.data.totalMinor,
                            quoteQuery.data.currency.code
                          )}
                        </span>
                      </div>
                    </>
                  ) : (
                    <p className="text-[var(--xt-ink-muted)]">
                      Adjust seat count ({selectedPlanTier.seatConstraints.label}) to compute live tax &amp; invoice total.
                    </p>
                  )}
                </div>

                <div className="border-t border-[var(--xt-border)] pt-4">
                  <p className="text-xs font-semibold text-[var(--xt-ink)]">
                    {selectedPlanTier.highlightsHeading}
                  </p>
                  <ul className="mt-2.5 space-y-2">
                    {selectedPlanTier.highlights.map((item) => (
                      <li
                        key={item}
                        className="flex items-start gap-2 text-xs text-[var(--xt-ink-secondary)]"
                      >
                        <Check
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--xt-success)] stroke-[2.5]"
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </CardContent>
            </Card>
          </aside>
        </div>
      </div>
    </section>
  );
}
