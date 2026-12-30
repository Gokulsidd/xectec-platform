"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Globe,
  Mail,
  PhoneCall,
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
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  ValidationSummaryBanner,
  cn,
  toast,
} from "@xectec/ui";
import { OtpInputBoxes } from "@/components/shared/otp-input-boxes";
import { getErrorMessage } from "@/lib/api-error";
import {
  COUNTRIES,
  detectBrowserCountry,
  getCountryByCode,
} from "@/lib/country-detect";
import { useFormGuidance } from "@/lib/form-guidance";
import { portalQueryKeys } from "@/lib/query-keys";
import { broadcastSessionEvent, runAllSessionCleanups } from "@/lib/session-sync";
import {
  portalApi,
  type RegisterWorkspaceResult,
} from "@/services/domains/portal.api";
import { usePortalAuthStore } from "@/store/portal-auth-store";

interface SignupWorkbenchProps {
  initialAccountType: "individual" | "organization";
  requestedPlan?: "individual" | "bronze" | "silver" | "gold";
  serverCountryHint?: string | null;
}

const FIELD_ORDER = [
  "fullName",
  "organizationName",
  "email",
  "phone",
  "countryCode",
  "termsAccepted",
] as const;

const FIELD_LABELS: Record<string, string> = {
  fullName: "Full name",
  organizationName: "Organisation name",
  email: "Verified email address",
  phone: "Phone number",
  countryCode: "Country",
  termsAccepted: "Terms & Conditions",
};

function generateClientIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `reg-${crypto.randomUUID()}`;
  }
  return `reg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function SignupWorkbench({
  initialAccountType,
  requestedPlan,
  serverCountryHint,
}: SignupWorkbenchProps) {
  const queryClient = useQueryClient();
  const authStatus = usePortalAuthStore((s) => s.status);
  const currentUser = usePortalAuthStore((s) => s.user);
  const setAuthenticated = usePortalAuthStore((s) => s.setAuthenticated);
  const setActiveWorkspaceId = usePortalAuthStore((s) => s.setActiveWorkspaceId);

  const [accountType, setAccountType] = React.useState<"individual" | "organization">(
    initialAccountType
  );
  const [fullName, setFullName] = React.useState("");
  const [organizationName, setOrganizationName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [countryCode, setCountryCode] = React.useState<string>("TH");
  const [countryAutoDetected, setCountryAutoDetected] = React.useState(false);
  const [termsAccepted, setTermsAccepted] = React.useState(false);
  const [termsModalOpen, setTermsModalOpen] = React.useState(false);

  // Inline Email OTP verification state
  const [otpSent, setOtpSent] = React.useState(false);
  const [otpCode, setOtpCode] = React.useState("");
  const [devOtpHint, setDevOtpHint] = React.useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = React.useState(0);

  const [idempotencyKey, setIdempotencyKey] = React.useState(() =>
    generateClientIdempotencyKey()
  );
  const [submittedResult, setSubmittedResult] =
    React.useState<RegisterWorkspaceResult | null>(null);

  const guidance = useFormGuidance(FIELD_ORDER, FIELD_LABELS);
  const isEmailVerified = authStatus === "authenticated" && Boolean(currentUser);
  const selectedCountry = getCountryByCode(countryCode);

  // Autodetect country on mount
  React.useEffect(() => {
    const detected = detectBrowserCountry(serverCountryHint);
    setCountryCode(detected);
    setCountryAutoDetected(true);
  }, [serverCountryHint]);

  // Pre-fill verified user details if already authenticated
  React.useEffect(() => {
    if (currentUser) {
      setEmail(currentUser.email);
      if (!fullName && currentUser.fullName) setFullName(currentUser.fullName);
      if (!phone && currentUser.phone) setPhone(currentUser.phone);
    }
  }, [currentUser, fullName, phone]);

  // Countdown for OTP resend
  React.useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setInterval(
      () => setResendCooldown((v) => Math.max(0, v - 1)),
      1000
    );
    return () => window.clearInterval(t);
  }, [resendCooldown]);

  const sendOtpMutation = useMutation({
    mutationFn: (targetEmail: string) => portalApi.sendOtp(targetEmail),
    onSuccess: (res) => {
      setOtpSent(true);
      setOtpCode("");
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
      setOtpSent(false);
      setOtpCode("");
      setDevOtpHint(null);
      guidance.clearFieldError("email");
      void queryClient.invalidateQueries({ queryKey: portalQueryKeys.me });
      toast.success("Email ownership verified!");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const registerMutation = useMutation({
    mutationFn: () => {
      const trimmedPhone = phone.trim();
      const formattedPhone = trimmedPhone.startsWith("+")
        ? trimmedPhone
        : `${selectedCountry.dialCode} ${trimmedPhone}`;

      return portalApi.registerWorkspace(
        {
          accountType,
          fullName: fullName.trim(),
          organizationName:
            accountType === "organization" ? organizationName.trim() : undefined,
          phone: formattedPhone,
          countryCode,
          termsAccepted,
          requestedPlanCode:
            requestedPlan ?? (accountType === "individual" ? "individual" : "bronze"),
        },
        idempotencyKey
      );
    },
    onSuccess: (res) => {
      setSubmittedResult(res);
      setActiveWorkspaceId(res.workspace.id);
      void queryClient.invalidateQueries({ queryKey: ["portal", "console"] });
      toast.success(
        "Registration submitted! Our onboarding team will contact you shortly."
      );
    },
    onError: (err) => {
      setIdempotencyKey(generateClientIdempotencyKey());
      toast.error(getErrorMessage(err));
    },
  });

  const handleChangeVerifiedEmail = async () => {
    try {
      await portalApi.logout();
    } catch {
      // ignore
    }
    runAllSessionCleanups();
    broadcastSessionEvent("LOGOUT");
    setOtpSent(false);
    setOtpCode("");
    setDevOtpHint(null);
    setEmail("");
  };

  const handleSendOtp = () => {
    const clean = email.trim();
    if (!clean || !clean.includes("@") || !clean.includes(".")) {
      guidance.reportErrors({ email: "Enter a valid email address first." });
      return;
    }
    guidance.clearFieldError("email");
    sendOtpMutation.mutate(clean);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};

    if (fullName.trim().length < 2) {
      errs.fullName = "Enter your full name.";
    }
    if (accountType === "organization" && organizationName.trim().length < 2) {
      errs.organizationName = "Enter your organisation name.";
    }
    if (!isEmailVerified) {
      errs.email = "Verify your email with the 6-digit OTP code before submitting.";
    }
    if (phone.trim().replace(/\D/g, "").length < 6) {
      errs.phone = "Enter a valid phone number so our team can reach you.";
    }
    if (!countryCode) {
      errs.countryCode = "Select your country.";
    }
    if (!termsAccepted) {
      errs.termsAccepted = "Please accept the Terms & Conditions to continue.";
    }

    if (Object.keys(errs).length > 0) {
      guidance.reportErrors(errs);
      return;
    }
    guidance.clearAllErrors();
    registerMutation.mutate();
  };

  if (submittedResult) {
    return (
      <section className="xt-page-canvas flex min-h-[calc(100vh-8rem)] items-center py-12">
        <div className="xt-page-container max-w-xl">
          <Card accentStrip featured>
            <CardHeader>
              <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--xt-success-soft)] text-[var(--xt-success)]">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </div>
              <CardTitle className="text-[22px]">
                Registration Submitted for Free Trial
              </CardTitle>
              <CardDescription>
                Your details have been received and queued for our onboarding team.
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-5">
              <Alert variant="info">
                <PhoneCall className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <AlertTitle>What happens next?</AlertTitle>
                  <AlertDescription>
                    An onboarding specialist will call you at{" "}
                    <strong className="font-mono">
                      {submittedResult.workspace.contactPhone}
                    </strong>{" "}
                    to verify your details, confirm your seats and free trial duration,
                    provision your workspace, and email your XecTec App URL.
                  </AlertDescription>
                </div>
              </Alert>

              <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div className="xt-surface-muted rounded-lg p-3">
                  <dt className="xt-label-micro">Account</dt>
                  <dd className="mt-1 font-semibold text-[var(--xt-ink)]">
                    {submittedResult.workspace.organizationName}
                  </dd>
                </div>
                <div className="xt-surface-muted rounded-lg p-3">
                  <dt className="xt-label-micro">Verified Email</dt>
                  <dd className="mt-1 font-mono text-[var(--xt-ink)]">
                    {submittedResult.workspace.ownerEmail ?? currentUser?.email}
                  </dd>
                </div>
                <div className="xt-surface-muted rounded-lg p-3">
                  <dt className="xt-label-micro">Phone &amp; Country</dt>
                  <dd className="mt-1 font-mono text-[var(--xt-ink)]">
                    {submittedResult.workspace.contactPhone} ({submittedResult.workspace.countryCode})
                  </dd>
                </div>
                <div className="xt-surface-muted rounded-lg p-3">
                  <dt className="xt-label-micro">Requested Plan</dt>
                  <dd className="mt-1 capitalize font-semibold text-[var(--xt-ink)]">
                    {submittedResult.workspace.requestedPlanCode ??
                      submittedResult.subscription.planName}{" "}
                    (Free Trial)
                  </dd>
                </div>
              </dl>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button asChild className="flex-1 sm:flex-none">
                  <Link href="/console">
                    Open Account Console
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </Button>
                <Button asChild variant="secondary">
                  <Link href="/pricing">Back to Plans &amp; Pricing</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>
    );
  }

  return (
    <section className="xt-page-canvas min-h-[calc(100vh-8rem)] py-8 lg:py-12">
      <div className="xt-page-container max-w-xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/pricing"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--xt-brand)] hover:text-[var(--xt-brand-hover)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to plans &amp; pricing
          </Link>
          {requestedPlan && (
            <Badge variant="info" shape="pill">
              Requested plan: <span className="ml-1 capitalize">{requestedPlan}</span> (Free Trial)
            </Badge>
          )}
        </div>

        <Card accentStrip>
          <CardHeader>
            <div className="xt-eyebrow mb-2 w-fit">Free Trial Registration</div>
            <CardTitle className="text-[22px]">Create your XecTec account</CardTitle>
            <CardDescription>
              All plans begin with a free trial. Verify your email with a 6-digit OTP and our onboarding team will call to activate your workspace.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5">
            {/* Account Type Toggle */}
            <div
              className="grid grid-cols-2 gap-2.5 rounded-xl border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-1.5"
              role="radiogroup"
              aria-label="Account type"
            >
              <button
                type="button"
                role="radio"
                aria-checked={accountType === "individual"}
                onClick={() => {
                  setAccountType("individual");
                  guidance.clearFieldError("organizationName");
                }}
                className={cn(
                  "flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition-all",
                  accountType === "individual"
                    ? "bg-white text-[var(--xt-brand-deep)] shadow-xs ring-1 ring-[var(--xt-brand)]/30"
                    : "text-[var(--xt-ink-secondary)] hover:text-[var(--xt-ink)]"
                )}
              >
                <User className="h-4 w-4" aria-hidden="true" />
                Individual
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={accountType === "organization"}
                onClick={() => setAccountType("organization")}
                className={cn(
                  "flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition-all",
                  accountType === "organization"
                    ? "bg-white text-[var(--xt-brand-deep)] shadow-xs ring-1 ring-[var(--xt-brand)]/30"
                    : "text-[var(--xt-ink-secondary)] hover:text-[var(--xt-ink)]"
                )}
              >
                <Building2 className="h-4 w-4" aria-hidden="true" />
                Organisation
              </button>
            </div>

            <ValidationSummaryBanner
              errors={guidance.summaryList}
              onSelectField={guidance.focusField}
            />

            <form noValidate onSubmit={handleSubmit} className="space-y-4">
              {/* Full Name */}
              <div data-field="fullName">
                <FormField
                  id="reg-fullname"
                  label="Full name"
                  required
                  error={guidance.errors.fullName}
                >
                  <Input
                    id="reg-fullname"
                    placeholder="Your full name"
                    value={fullName}
                    aria-invalid={Boolean(guidance.errors.fullName)}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      guidance.clearFieldError("fullName");
                    }}
                  />
                </FormField>
              </div>

              {/* Organisation Name (Organisation only) */}
              {accountType === "organization" && (
                <div data-field="organizationName">
                  <FormField
                    id="reg-orgname"
                    label="Organisation name"
                    required
                    error={guidance.errors.organizationName}
                  >
                    <Input
                      id="reg-orgname"
                      placeholder="School, company, or institution name"
                      value={organizationName}
                      aria-invalid={Boolean(guidance.errors.organizationName)}
                      onChange={(e) => {
                        setOrganizationName(e.target.value);
                        guidance.clearFieldError("organizationName");
                      }}
                    />
                  </FormField>
                </div>
              )}

              {/* Email + Inline OTP Ownership Verification */}
              <div data-field="email" className="space-y-2.5">
                <FormField
                  id="reg-email"
                  label="Email address"
                  required
                  error={guidance.errors.email}
                  hint={
                    isEmailVerified
                      ? undefined
                      : "Verify ownership with a 6-digit one-time code sent to this email."
                  }
                >
                  <div className="flex gap-2">
                    <Input
                      id="reg-email"
                      type="email"
                      placeholder="you@company.com"
                      value={email}
                      disabled={isEmailVerified || otpSent}
                      aria-invalid={Boolean(guidance.errors.email)}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        guidance.clearFieldError("email");
                      }}
                      className="flex-1"
                    />
                    {isEmailVerified ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={handleChangeVerifiedEmail}
                      >
                        Change
                      </Button>
                    ) : !otpSent ? (
                      <Button
                        type="button"
                        variant="brand-outline"
                        disabled={sendOtpMutation.isPending}
                        onClick={handleSendOtp}
                      >
                        <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                        {sendOtpMutation.isPending ? "Sending..." : "Send OTP"}
                      </Button>
                    ) : null}
                  </div>
                </FormField>

                {isEmailVerified && (
                  <div className="flex items-center gap-2 rounded-lg border border-[var(--xt-success-border)] bg-[var(--xt-success-soft)] px-3 py-2 text-xs font-medium text-[var(--xt-success)]">
                    <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Email verified via OTP ({currentUser?.email})</span>
                  </div>
                )}

                {!isEmailVerified && otpSent && (
                  <div className="space-y-3 rounded-xl border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[var(--xt-ink)]">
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
                          className="text-[var(--xt-ink-secondary)] hover:text-[var(--xt-ink)]"
                        >
                          Edit email
                        </button>
                        <button
                          type="button"
                          disabled={resendCooldown > 0 || sendOtpMutation.isPending}
                          onClick={handleSendOtp}
                          className="font-semibold text-[var(--xt-brand)] disabled:text-[var(--xt-ink-muted)]"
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
                      <div className="flex items-center justify-between rounded-md border border-[var(--xt-brand-border)] bg-[var(--xt-brand-soft)] px-3 py-1.5 text-xs text-[var(--xt-brand-deep)]">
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

                    <Button
                      type="button"
                      size="sm"
                      className="w-full"
                      disabled={otpCode.length !== 6 || verifyOtpMutation.isPending}
                      onClick={() => verifyOtpMutation.mutate()}
                    >
                      {verifyOtpMutation.isPending ? "Verifying OTP..." : "Verify Email OTP"}
                    </Button>
                  </div>
                )}
              </div>

              {/* Country (Autodetected, editable) + Phone Number */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div data-field="countryCode">
                  <FormField
                    id="reg-country"
                    label="Country"
                    required
                    error={guidance.errors.countryCode}
                    hint={countryAutoDetected ? "Auto-detected (editable)" : undefined}
                  >
                    <Select
                      value={countryCode}
                      onValueChange={(val) => {
                        setCountryCode(val);
                        guidance.clearFieldError("countryCode");
                      }}
                    >
                      <SelectTrigger id="reg-country">
                        <Globe className="mr-1.5 h-3.5 w-3.5 text-[var(--xt-ink-muted)]" />
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {COUNTRIES.map((c) => (
                          <SelectItem key={c.code} value={c.code}>
                            {c.name} ({c.dialCode})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                </div>

                <div data-field="phone">
                  <FormField
                    id="reg-phone"
                    label="Phone number"
                    required
                    error={guidance.errors.phone}
                    hint="Our team will call to verify & start your trial."
                  >
                    <div className="flex">
                      <span className="inline-flex items-center rounded-l-lg border border-r-0 border-[var(--xt-border-strong)] bg-[var(--xt-surface-subtle)] px-2.5 font-mono text-xs font-medium text-[var(--xt-ink-secondary)]">
                        {selectedCountry.dialCode}
                      </span>
                      <Input
                        id="reg-phone"
                        type="tel"
                        placeholder="81 234 5678"
                        value={phone}
                        aria-invalid={Boolean(guidance.errors.phone)}
                        onChange={(e) => {
                          setPhone(e.target.value);
                          guidance.clearFieldError("phone");
                        }}
                        className="rounded-l-none"
                      />
                    </div>
                  </FormField>
                </div>
              </div>

              {/* Terms & Conditions Checkbox */}
              <div
                data-field="termsAccepted"
                className={cn(
                  "rounded-xl border p-3.5",
                  guidance.errors.termsAccepted
                    ? "border-[var(--xt-danger)] bg-[var(--xt-danger-soft)]/30"
                    : "border-[var(--xt-border)] bg-[var(--xt-surface-subtle)]"
                )}
              >
                <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[var(--xt-ink-secondary)]">
                  <Checkbox
                    id="reg-terms"
                    checked={termsAccepted}
                    onCheckedChange={(checked) => {
                      setTermsAccepted(checked === true);
                      guidance.clearFieldError("termsAccepted");
                    }}
                    className="mt-0.5"
                  />
                  <span>
                    I agree to the{" "}
                    <button
                      type="button"
                      onClick={() => setTermsModalOpen(true)}
                      className="font-semibold text-[var(--xt-brand)] underline hover:text-[var(--xt-brand-hover)]"
                    >
                      XecTec Terms &amp; Conditions and Privacy Policy
                    </button>{" "}
                    and consent to an onboarding verification call to activate my free trial.
                  </span>
                </label>
                {guidance.errors.termsAccepted && (
                  <p className="mt-1.5 pl-6 text-xs font-medium text-[var(--xt-danger)]">
                    {guidance.errors.termsAccepted}
                  </p>
                )}
              </div>

              <Button
                type="submit"
                className="w-full"
                disabled={registerMutation.isPending}
              >
                {registerMutation.isPending
                  ? "Submitting registration..."
                  : "Register for Free Trial"}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </form>

            <p className="border-t border-[var(--xt-border)] pt-4 text-center text-xs text-[var(--xt-ink-secondary)]">
              Already registered?{" "}
              <Link
                href="/login"
                className="font-semibold text-[var(--xt-brand)] hover:underline"
              >
                Sign in with Email OTP
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Terms & Conditions Modal */}
      <Dialog open={termsModalOpen} onOpenChange={setTermsModalOpen}>
        <DialogContent className="max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle>XecTec Terms &amp; Conditions</DialogTitle>
            <DialogDescription>
              Summary of Free Trial, Workspace Usage, and Data Privacy terms.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-72 space-y-3 overflow-y-auto text-xs leading-relaxed text-[var(--xt-ink-secondary)]">
            <p>
              <strong className="text-[var(--xt-ink)]">1. Guided Free Trial:</strong> All XecTec
              plans begin with a complimentary evaluation trial activated after phone and email
              verification by our onboarding team.
            </p>
            <p>
              <strong className="text-[var(--xt-ink)]">2. Subscription &amp; Invoicing:</strong>{" "}
              Paid subscriptions commence once your invoice is confirmed settled by our team. Any
              remaining free trial days are honored when upgrading early.
            </p>
            <p>
              <strong className="text-[var(--xt-ink)]">3. Data Ownership &amp; Security:</strong>{" "}
              You retain full ownership of all documents uploaded to your regional XecTec workspace.
              Contact details submitted during registration are used strictly for account
              verification, provisioning, and billing support.
            </p>
          </div>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => setTermsModalOpen(false)}
            >
              Close
            </Button>
            <Button
              onClick={() => {
                setTermsAccepted(true);
                guidance.clearFieldError("termsAccepted");
                setTermsModalOpen(false);
              }}
            >
              Accept Terms
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
