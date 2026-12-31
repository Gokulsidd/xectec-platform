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
  PhoneCall,
  ShieldCheck,
  User,
} from "lucide-react";
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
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
import { portalQueryKeys } from "@/lib/query-keys";
import { broadcastSessionEvent, runAllSessionCleanups } from "@/lib/session-sync";
import {
  portalApi,
  type RegisterWorkspaceResult,
} from "@/services/domains/portal.api";
import { usePortalAuthStore } from "@/store/portal-auth-store";

export type PortalPlanCode = "individual" | "bronze" | "silver" | "gold";

interface SignupWorkbenchProps {
  initialAccountType: "individual" | "organization";
  requestedPlan?: PortalPlanCode;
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
  const [termsAccepted, setTermsAccepted] = React.useState(false);
  const [hasReadTerms, setHasReadTerms] = React.useState(false);
  const [termsScrollPct, setTermsScrollPct] = React.useState(0);
  const [termsModalOpen, setTermsModalOpen] = React.useState(false);
  const termsScrollRef = React.useRef<HTMLDivElement | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});

  // Inline Email OTP verification state (swaps in-place to keep card height fixed)
  const [otpSent, setOtpSent] = React.useState(false);
  const [otpCode, setOtpCode] = React.useState("");
  const [devOtpHint, setDevOtpHint] = React.useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = React.useState(0);

  const [idempotencyKey, setIdempotencyKey] = React.useState(() =>
    generateClientIdempotencyKey()
  );
  const [submittedResult, setSubmittedResult] =
    React.useState<RegisterWorkspaceResult | null>(null);

  const isEmailVerified = authStatus === "authenticated" && Boolean(currentUser);
  const selectedCountry = getCountryByCode(countryCode);
  const activePlanLabel =
    requestedPlan ?? (accountType === "individual" ? "individual" : "bronze");

  const clearError = (field: string) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  // Autodetect country on mount
  React.useEffect(() => {
    setCountryCode(detectBrowserCountry(serverCountryHint));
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

  const updateTermsScrollProgress = React.useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const scrollable = el.scrollHeight - el.clientHeight;
    if (scrollable <= 4) {
      setTermsScrollPct(100);
      setHasReadTerms(true);
      return;
    }
    const pct = Math.min(100, Math.round((el.scrollTop / scrollable) * 100));
    setTermsScrollPct((prev) => Math.max(prev, pct));
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 10) {
      setTermsScrollPct(100);
      setHasReadTerms(true);
    }
  }, []);

  // Re-check overflow when Terms modal opens so users never get stuck
  React.useEffect(() => {
    if (!termsModalOpen) return;
    const raf = window.requestAnimationFrame(() => {
      updateTermsScrollProgress(termsScrollRef.current);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [termsModalOpen, updateTermsScrollProgress]);

  const handleOpenTerms = () => {
    setTermsModalOpen(true);
  };

  const handleTermsCheckboxChange = (checked: boolean | "indeterminate") => {
    if (checked === true) {
      if (!hasReadTerms) {
        setTermsModalOpen(true);
        toast.info("Please read through the Terms & Conditions to accept.");
        return;
      }
      setTermsAccepted(true);
      clearError("termsAccepted");
    } else {
      setTermsAccepted(false);
    }
  };

  const sendOtpMutation = useMutation({
    mutationFn: (targetEmail: string) => portalApi.sendOtp(targetEmail),
    onSuccess: (res) => {
      setOtpSent(true);
      setOtpCode("");
      setDevOtpHint(res.devOtp ?? null);
      setResendCooldown(60);
      toast.success(`Code sent to ${res.email}`);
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
      clearError("email");
      void queryClient.invalidateQueries({ queryKey: portalQueryKeys.me });
      toast.success("Email verified");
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
          requestedPlanCode: activePlanLabel,
        },
        idempotencyKey
      );
    },
    onSuccess: (res) => {
      setSubmittedResult(res);
      setActiveWorkspaceId(res.workspace.id);
      void queryClient.invalidateQueries({ queryKey: ["portal", "console"] });
      toast.success("Registration submitted");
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
      setFieldErrors((prev) => ({ ...prev, email: "Invalid email" }));
      toast.error("Enter a valid email address.");
      return;
    }
    clearError("email");
    sendOtpMutation.mutate(clean);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};

    if (fullName.trim().length < 2) {
      errs.fullName = "Required";
    }
    if (accountType === "organization" && organizationName.trim().length < 2) {
      errs.organizationName = "Required";
    }
    if (!isEmailVerified) {
      errs.email = "Verify first";
    }
    if (phone.trim().replace(/\D/g, "").length < 6) {
      errs.phone = "Invalid number";
    }
    if (!countryCode) {
      errs.countryCode = "Required";
    }
    if (!hasReadTerms || !termsAccepted) {
      errs.termsAccepted = "Read & accept";
    }

    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      const firstKey = FIELD_ORDER.find((k) => errs[k]);
      const msg =
        firstKey === "email"
          ? "Verify your email with the 6-digit OTP first."
          : firstKey === "termsAccepted"
            ? "Please read through and accept the Terms & Conditions."
            : "Please complete all required fields.";
      if (firstKey === "termsAccepted" && !hasReadTerms) {
        setTermsModalOpen(true);
      }
      toast.error(msg);
      return;
    }
    setFieldErrors({});
    registerMutation.mutate();
  };

  return (
    <section className="xt-auth-canvas flex min-h-[calc(100vh-8rem)] items-center justify-center overflow-hidden px-4 py-6 sm:py-8">
      <div
        aria-hidden="true"
        className="xt-auth-dots pointer-events-none absolute inset-0"
      />

      {submittedResult ? (
        <div className="xt-auth-card xt-auth-enter relative w-full max-w-[488px] overflow-hidden rounded-2xl backdrop-blur-md">
          <div aria-hidden="true" className="h-[3px] w-full bg-gradient-to-r from-[#10b981] via-[#0ea5e9] to-[#1274d6]" />

          <div className="space-y-5 p-6 sm:p-8">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-600 shadow-xs">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h1 className="font-heading text-[21px] font-bold leading-tight tracking-[-0.025em] text-[#111827]">
                  Registration submitted
                </h1>
                <p className="mt-0.5 text-[13px] text-slate-500">
                  Our team will call to activate your account.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 rounded-xl border border-sky-200/80 bg-sky-50/75 px-3.5 py-2.5 text-[13px] text-slate-700">
              <PhoneCall
                className="h-4 w-4 shrink-0 text-[#1274d6]"
                aria-hidden="true"
              />
              <span className="truncate">
                Callback:{" "}
                <strong className="font-mono text-[#111827]">
                  {submittedResult.workspace.contactPhone}
                </strong>
              </span>
            </div>

            <dl className="divide-y divide-slate-200/80 overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50/50 text-[13px]">
              <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                <dt className="text-slate-500">Account</dt>
                <dd className="truncate font-semibold text-[#111827]">
                  {submittedResult.workspace.organizationName}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                <dt className="text-slate-500">Email</dt>
                <dd className="truncate font-mono text-[12px] text-[#111827]">
                  {submittedResult.workspace.ownerEmail ?? currentUser?.email}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                <dt className="text-slate-500">Plan</dt>
                <dd className="font-semibold capitalize text-[#0945bf]">
                  {submittedResult.workspace.requestedPlanCode ??
                    submittedResult.subscription.planName}
                </dd>
              </div>
            </dl>

            <div className="flex gap-2.5 pt-0.5">
              <Link
                href="/console"
                className="xt-brand-btn inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg text-[13.5px] font-semibold"
              >
                <span>Open Console</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Button asChild variant="secondary" className="h-10 px-4 text-[13.5px]">
                <Link href="/pricing">Pricing</Link>
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="xt-auth-card xt-auth-enter relative w-full max-w-[488px] overflow-hidden rounded-2xl backdrop-blur-md">
          {/* Official XecTec cyan -> cobalt -> royal top gradient strip */}
          <div aria-hidden="true" className="xt-brand-bar h-[3px] w-full" />

          <div className="space-y-4 p-6 sm:px-8 sm:py-7">
            {/* Header with Official XecTec Icon */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/90 bg-gradient-to-br from-sky-50 via-white to-blue-50 shadow-[0_2px_8px_-3px_rgba(18,116,214,0.28)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/xectec-icon.png"
                    alt="XecTec"
                    width={148}
                    height={142}
                    className="xt-brand-icon-crop h-6 w-6 object-contain"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <h1 className="font-heading text-[21px] font-bold leading-none tracking-[-0.025em] text-[#111827]">
                    Create account
                  </h1>
                  {requestedPlan && (
                    <span className="rounded-md border border-sky-200 bg-gradient-to-r from-sky-50 to-blue-50 px-2 py-0.5 text-[11px] font-semibold capitalize text-[#0945bf]">
                      {requestedPlan}
                    </span>
                  )}
                </div>
              </div>

              <Link
                href="/pricing"
                className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-[#1274d6]"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Pricing</span>
              </Link>
            </div>

            {/* Segmented Account Type Toggle */}
            <div
              className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200/90 bg-slate-100/90 p-1"
              role="radiogroup"
              aria-label="Account type"
            >
              <button
                type="button"
                role="radio"
                aria-checked={accountType === "individual"}
                onClick={() => {
                  setAccountType("individual");
                  clearError("organizationName");
                }}
                className={cn(
                  "flex h-9 items-center justify-center gap-2 rounded-lg text-[13px] font-semibold transition-all",
                  accountType === "individual"
                    ? "bg-white text-[#111827] shadow-[0_1px_3px_rgba(15,23,42,0.1)] ring-1 ring-slate-200/80"
                    : "text-slate-500 hover:text-slate-800"
                )}
              >
                <User
                  className={cn(
                    "h-3.5 w-3.5",
                    accountType === "individual" ? "text-[#1274d6]" : "text-slate-400"
                  )}
                  aria-hidden="true"
                />
                <span>Individual</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={accountType === "organization"}
                onClick={() => setAccountType("organization")}
                className={cn(
                  "flex h-9 items-center justify-center gap-2 rounded-lg text-[13px] font-semibold transition-all",
                  accountType === "organization"
                    ? "bg-white text-[#111827] shadow-[0_1px_3px_rgba(15,23,42,0.1)] ring-1 ring-slate-200/80"
                    : "text-slate-500 hover:text-slate-800"
                )}
              >
                <Building2
                  className={cn(
                    "h-3.5 w-3.5",
                    accountType === "organization" ? "text-[#1274d6]" : "text-slate-400"
                  )}
                  aria-hidden="true"
                />
                <span>Organisation</span>
              </button>
            </div>

            <form noValidate onSubmit={handleSubmit} className="space-y-3.5">
              {/* Row 1: Name (locked 64px height -> zero shift) */}
              <div
                className={cn(
                  "grid h-[64px] gap-3",
                  accountType === "organization" ? "grid-cols-2" : "grid-cols-1"
                )}
              >
                <div className="space-y-1.5">
                  <div className="flex h-4 items-center justify-between gap-1">
                    <Label
                      htmlFor="reg-fullname"
                      className="text-[12px] font-medium text-slate-600"
                    >
                      Full name
                    </Label>
                    {fieldErrors.fullName && (
                      <span className="text-[11px] font-medium text-[var(--xt-danger)]">
                        {fieldErrors.fullName}
                      </span>
                    )}
                  </div>
                  <Input
                    id="reg-fullname"
                    autoComplete="name"
                    placeholder="John Doe"
                    value={fullName}
                    aria-invalid={Boolean(fieldErrors.fullName)}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      clearError("fullName");
                    }}
                    className="h-10 rounded-lg border-slate-300/90 text-[13.5px] focus-visible:border-[#1274d6]"
                  />
                </div>

                {accountType === "organization" && (
                  <div className="space-y-1.5">
                    <div className="flex h-4 items-center justify-between gap-1">
                      <Label
                        htmlFor="reg-orgname"
                        className="text-[12px] font-medium text-slate-600"
                      >
                        Organisation
                      </Label>
                      {fieldErrors.organizationName && (
                        <span className="text-[11px] font-medium text-[var(--xt-danger)]">
                          {fieldErrors.organizationName}
                        </span>
                      )}
                    </div>
                    <Input
                      id="reg-orgname"
                      autoComplete="organization"
                      placeholder="Acme School"
                      value={organizationName}
                      aria-invalid={Boolean(fieldErrors.organizationName)}
                      onChange={(e) => {
                        setOrganizationName(e.target.value);
                        clearError("organizationName");
                      }}
                      className="h-10 rounded-lg border-slate-300/90 text-[13.5px] focus-visible:border-[#1274d6]"
                    />
                  </div>
                )}
              </div>

              {/* Row 2: Email <-> OTP in-place swap (locked 64px height -> zero expansion) */}
              <div className="h-[64px] space-y-1.5">
                {!isEmailVerified && otpSent ? (
                  <>
                    <div className="flex h-4 items-center justify-between gap-2 text-[11.5px]">
                      <button
                        type="button"
                        onClick={() => {
                          setOtpSent(false);
                          setOtpCode("");
                          setDevOtpHint(null);
                        }}
                        className="inline-flex min-w-0 items-center gap-1 font-medium text-slate-600 hover:text-[#111827]"
                        title="Edit email address"
                      >
                        <ArrowLeft className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate font-mono text-[11px]">
                          {email.trim()}
                        </span>
                      </button>

                      <div className="flex shrink-0 items-center gap-2">
                        {devOtpHint && (
                          <button
                            type="button"
                            onClick={() => setOtpCode(devOtpHint)}
                            className="rounded bg-sky-50 px-1.5 py-0 font-mono text-[10.5px] font-semibold text-[#0945bf] ring-1 ring-sky-200 hover:underline"
                          >
                            Dev:{devOtpHint}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={resendCooldown > 0 || sendOtpMutation.isPending}
                          onClick={handleSendOtp}
                          className="font-semibold text-[#1274d6] disabled:text-slate-400"
                        >
                          {resendCooldown > 0 ? `${resendCooldown}s` : "Resend"}
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <OtpInputBoxes
                        value={otpCode}
                        onChange={setOtpCode}
                        disabled={verifyOtpMutation.isPending}
                        size="sm"
                      />
                      <button
                        type="button"
                        disabled={otpCode.length !== 6 || verifyOtpMutation.isPending}
                        onClick={() => verifyOtpMutation.mutate()}
                        className="xt-brand-btn h-10 flex-1 rounded-lg px-3 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {verifyOtpMutation.isPending ? "..." : "Verify"}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex h-4 items-center justify-between gap-2">
                      <Label
                        htmlFor="reg-email"
                        className="text-[12px] font-medium text-slate-600"
                      >
                        Email
                      </Label>
                      {isEmailVerified ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                          Verified
                        </span>
                      ) : fieldErrors.email ? (
                        <span className="text-[11px] font-medium text-[var(--xt-danger)]">
                          {fieldErrors.email}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex gap-2">
                      <Input
                        id="reg-email"
                        type="email"
                        autoComplete="email"
                        placeholder="you@company.com"
                        value={email}
                        disabled={isEmailVerified}
                        aria-invalid={Boolean(fieldErrors.email)}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          clearError("email");
                        }}
                        className="h-10 flex-1 rounded-lg border-slate-300/90 text-[13.5px] focus-visible:border-[#1274d6]"
                      />
                      {isEmailVerified ? (
                        <Button
                          type="button"
                          variant="secondary"
                          className="h-10 shrink-0 rounded-lg px-3.5 text-[12.5px]"
                          onClick={handleChangeVerifiedEmail}
                        >
                          Change
                        </Button>
                      ) : (
                        <button
                          type="button"
                          disabled={sendOtpMutation.isPending}
                          onClick={handleSendOtp}
                          className="h-10 shrink-0 rounded-lg border border-[#1274d6]/40 bg-sky-50/70 px-3.5 text-[12.5px] font-semibold text-[#0945bf] transition-colors hover:border-[#1274d6] hover:bg-sky-100/80 disabled:opacity-50"
                        >
                          {sendOtpMutation.isPending ? "Sending..." : "Send OTP"}
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* Row 3: Proportional Country (126px) + Phone (1fr) */}
              <div className="grid h-[64px] grid-cols-[126px_minmax(0,1fr)] gap-3">
                <div className="space-y-1.5">
                  <div className="flex h-4 items-center">
                    <Label
                      htmlFor="reg-country"
                      className="text-[12px] font-medium text-slate-600"
                    >
                      Country
                    </Label>
                  </div>
                  <Select
                    value={countryCode}
                    onValueChange={(val) => {
                      setCountryCode(val);
                      clearError("countryCode");
                    }}
                  >
                    <SelectTrigger
                      id="reg-country"
                      className="h-10 rounded-lg border-slate-300/90 px-2.5 font-mono text-[12.5px]"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Globe
                          className="h-3.5 w-3.5 shrink-0 text-[#1274d6]"
                          aria-hidden="true"
                        />
                        <span className="truncate font-semibold text-[#111827]">
                          {selectedCountry.code} {selectedCountry.dialCode}
                        </span>
                      </span>
                      <span className="sr-only">
                        <SelectValue />
                      </span>
                    </SelectTrigger>
                    <SelectContent className="w-60">
                      {COUNTRIES.map((c) => (
                        <SelectItem key={c.code} value={c.code}>
                          {c.name} ({c.dialCode})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <div className="flex h-4 items-center justify-between gap-1">
                    <Label
                      htmlFor="reg-phone"
                      className="text-[12px] font-medium text-slate-600"
                    >
                      Phone
                    </Label>
                    {fieldErrors.phone && (
                      <span className="text-[11px] font-medium text-[var(--xt-danger)]">
                        {fieldErrors.phone}
                      </span>
                    )}
                  </div>
                  <Input
                    id="reg-phone"
                    type="tel"
                    autoComplete="tel-national"
                    placeholder="81 234 5678"
                    value={phone}
                    aria-invalid={Boolean(fieldErrors.phone)}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      clearError("phone");
                    }}
                    className="h-10 rounded-lg border-slate-300/90 text-[13.5px] tabular-nums focus-visible:border-[#1274d6]"
                  />
                </div>
              </div>

              {/* Row 4: Read-Required Terms Consent */}
              <div className="flex h-6 items-center justify-between gap-2 pt-0.5">
                <div className="flex min-w-0 items-center gap-2 text-[12px] text-slate-600">
                  <Checkbox
                    id="reg-terms"
                    checked={termsAccepted}
                    onCheckedChange={handleTermsCheckboxChange}
                  />
                  <span className="truncate">
                    I agree to the{" "}
                    <button
                      type="button"
                      onClick={handleOpenTerms}
                      className="font-semibold text-[#1274d6] underline decoration-[#1274d6]/35 underline-offset-2 hover:text-[#0945bf]"
                    >
                      Terms &amp; Privacy
                    </button>
                  </span>
                </div>
                {fieldErrors.termsAccepted ? (
                  <button
                    type="button"
                    onClick={handleOpenTerms}
                    className="shrink-0 text-[11px] font-medium text-[var(--xt-danger)] hover:underline"
                  >
                    {fieldErrors.termsAccepted}
                  </button>
                ) : !hasReadTerms ? (
                  <button
                    type="button"
                    onClick={handleOpenTerms}
                    className="shrink-0 text-[11px] font-medium text-slate-500 transition-colors hover:text-[#1274d6]"
                  >
                    Read to accept
                  </button>
                ) : termsAccepted ? (
                  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-emerald-700">
                    <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                    Accepted
                  </span>
                ) : null}
              </div>

              {/* Row 5: Brand Gradient Primary Action (gated on reading & accepting terms) */}
              <button
                type="submit"
                disabled={registerMutation.isPending || !hasReadTerms || !termsAccepted}
                title={
                  !hasReadTerms || !termsAccepted
                    ? "Read and accept Terms & Privacy to register"
                    : undefined
                }
                className="xt-brand-btn h-11 w-full rounded-lg text-[14px] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                {registerMutation.isPending ? "Registering..." : "Register"}
              </button>
            </form>

            {/* Minimal Sign-In Footer */}
            <p className="border-t border-slate-200/80 pt-3.5 text-center text-[12.5px] text-slate-500">
              Already have an account?{" "}
              <Link
                href="/login"
                className="font-semibold text-[#1274d6] hover:text-[#0945bf] hover:underline"
              >
                Sign in
              </Link>
            </p>
          </div>
        </div>
      )}

      {/* Terms & Conditions Modal (scroll-to-read required before accepting) */}
      <Dialog open={termsModalOpen} onOpenChange={setTermsModalOpen}>
        <DialogContent className="max-w-lg overflow-hidden rounded-2xl p-0">
          <div aria-hidden="true" className="xt-brand-bar h-[3px] w-full" />
          <div className="p-6 pb-4">
            <DialogHeader>
              <DialogTitle className="text-[18px]">
                XecTec Terms &amp; Conditions
              </DialogTitle>
              <DialogDescription className="text-[12.5px]">
                {hasReadTerms
                  ? "Thank you for reading. You can now accept and continue registration."
                  : "Scroll through all sections below to enable acceptance."}
              </DialogDescription>
            </DialogHeader>

            {/* Reading progress track */}
            <div className="mt-4 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-medium">
                <span className={hasReadTerms ? "text-emerald-700" : "text-slate-500"}>
                  {hasReadTerms ? "Read complete" : "Reading progress"}
                </span>
                <span className="font-mono tabular-nums text-slate-500">
                  {hasReadTerms ? "100%" : `${termsScrollPct}%`}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                <div
                  className={cn(
                    "h-full rounded-full transition-all duration-150",
                    hasReadTerms ? "bg-emerald-500" : "xt-brand-bar"
                  )}
                  style={{ width: `${hasReadTerms ? 100 : termsScrollPct}%` }}
                />
              </div>
            </div>
          </div>

          <div
            ref={termsScrollRef}
            onScroll={(e) => updateTermsScrollProgress(e.currentTarget)}
            className="mx-6 max-h-[260px] space-y-4 overflow-y-auto rounded-xl border border-slate-200/90 bg-slate-50/70 p-4 text-[12.5px] leading-relaxed text-slate-600"
          >
            <section className="space-y-1">
              <h4 className="font-semibold text-[#111827]">
                1. Guided Onboarding &amp; Account Verification
              </h4>
              <p>
                Registration submits your workspace request into the XecTec onboarding queue.
                Access is activated after both email ownership verification (via 6-digit OTP)
                and a brief verification call from an onboarding specialist to confirm your
                organization details, seat requirements, and deployment region.
              </p>
            </section>

            <section className="space-y-1">
              <h4 className="font-semibold text-[#111827]">
                2. Evaluation Period &amp; Workspace Provisioning
              </h4>
              <p>
                Eligible workspaces receive a guided evaluation trial provisioned on an
                assigned regional XecTec App Workspace node. Storage allocations, active user
                limits, OCR processing quotas, and enabled capabilities are governed by your
                selected plan tier and confirmed during onboarding.
              </p>
            </section>

            <section className="space-y-1">
              <h4 className="font-semibold text-[#111827]">
                3. Subscription, Billing &amp; Invoicing
              </h4>
              <p>
                Paid subscriptions commence once your issued invoice is confirmed settled by
                the XecTec billing team. Applicable local taxes (such as VAT or GST) and
                optional hourly technical support charges are itemized separately on your
                invoice. Customer portal billing records are read-only for audit accuracy.
              </p>
            </section>

            <section className="space-y-1">
              <h4 className="font-semibold text-[#111827]">
                4. Acceptable Use &amp; Access Controls
              </h4>
              <p>
                You are responsible for managing workspace user roles, folder-level access
                permissions, and seat assignments. Accounts must not be used to store unlawful
                content, distribute malware, bypass seat or storage controls, or attempt
                unauthorized access to other tenants or platform infrastructure.
              </p>
            </section>

            <section className="space-y-1">
              <h4 className="font-semibold text-[#111827]">
                5. Data Ownership &amp; Security
              </h4>
              <p>
                You retain full ownership of all documents, metadata, and generated outputs
                uploaded to or created within your XecTec workspace. XecTec isolates tenant
                data by workspace node and applies role-based access enforcement to protect
                institutional records against unauthorized disclosure.
              </p>
            </section>

            <section className="space-y-1">
              <h4 className="font-semibold text-[#111827]">
                6. Privacy &amp; Contact Information
              </h4>
              <p>
                Contact details submitted during registration—including your full name,
                organization name, verified email address, country, and phone number—are used
                strictly for identity verification, workspace provisioning, onboarding calls,
                service notifications, and billing support. XecTec does not sell customer
                registration data to third parties.
              </p>
            </section>

            <section className="space-y-1">
              <h4 className="font-semibold text-[#111827]">
                7. Service Availability &amp; Support
              </h4>
              <p>
                Support responsiveness, remote or onsite assistance, and dedicated relationship
                management follow the tier entitlements defined for your active plan. Scheduled
                maintenance windows and critical security updates will be communicated to the
                registered workspace administrators.
              </p>
            </section>

            <section className="space-y-1">
              <h4 className="font-semibold text-[#111827]">
                8. Termination &amp; Data Retention
              </h4>
              <p>
                If an evaluation or paid subscription ends without renewal, workspace access
                may transition to read-only grace or suspended status before archival. You may
                request data export or account closure through your assigned XecTec contact
                prior to final retention expiry.
              </p>
            </section>

            <p className="border-t border-slate-200 pt-3 text-[11.5px] font-medium text-slate-500">
              End of Terms &amp; Conditions and Privacy Policy summary.
            </p>
          </div>

          <DialogFooter className="mt-4 flex-row items-center justify-end gap-2 border-t border-slate-200/80 bg-slate-50/60 px-6 py-4">
            <Button variant="secondary" onClick={() => setTermsModalOpen(false)}>
              Close
            </Button>
            <button
              type="button"
              disabled={!hasReadTerms}
              onClick={() => {
                setTermsAccepted(true);
                clearError("termsAccepted");
                setTermsModalOpen(false);
              }}
              className="xt-brand-btn inline-flex h-9 items-center justify-center rounded-lg px-4 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-45"
            >
              {hasReadTerms ? "Accept Terms" : "Scroll to accept"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
