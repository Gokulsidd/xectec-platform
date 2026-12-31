"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  Mail,
  Phone,
  PhoneCall,
  Plus,
  RefreshCw,
  Rocket,
  Save,
  Send,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
  Users,
  XCircle,
} from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  AppNodeCapacitySelect,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  CopyChip,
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
  Skeleton,
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  UsageMeter,
  cn,
  toast,
} from "@xectec/ui";
import {
  canPerformFinanceMutation,
  canPerformOpsMutation,
} from "@/config/route-manifest";
import { ActionTooltip } from "@/components/shell/action-tooltip";
import { AdminPageBar } from "@/components/shell/admin-page-bar";
import { getAdminErrorMessage } from "@/lib/admin-error";
import { formatBytes, formatMinor, formatShortDate } from "@/lib/format";
import { adminQueryKeys } from "@/lib/query-keys";
import { adminApi } from "@/services/domains/admin.api";
import { useAdminAuthStore } from "@/store/admin-auth-store";

interface CustomerDetailPageProps {
  customerId: string;
}

const TRIAL_DAY_PRESETS = [7, 14, 21, 30];

export function CustomerDetailPage({ customerId }: CustomerDetailPageProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const admin = useAdminAuthStore((s) => s.admin);
  const canOps = canPerformOpsMutation(admin?.role);
  const canFinance = canPerformFinanceMutation(admin?.role);

  const detailQuery = useQuery({
    queryKey: adminQueryKeys.workspaceDetail(customerId),
    queryFn: () => adminApi.getCustomerDetail(customerId),
  });

  const nodesQuery = useQuery({
    queryKey: adminQueryKeys.appNodes,
    queryFn: () => adminApi.listAppNodes(),
    staleTime: 30_000,
  });

  // ---- Start Free Trial (Onboarding Review) State ----
  const [phone, setPhone] = React.useState("");
  const [phoneVerified, setPhoneVerified] = React.useState(false);
  const [taxId, setTaxId] = React.useState("");
  const [billingAddress, setBillingAddress] = React.useState("");
  const [trialPlanCode, setTrialPlanCode] = React.useState<
    "individual" | "bronze" | "silver" | "gold"
  >("bronze");
  const [trialCycle, setTrialCycle] = React.useState<"monthly" | "yearly">("yearly");
  const [trialCurrency, setTrialCurrency] = React.useState<"THB" | "INR" | "USD">("THB");
  const [trialSeats, setTrialSeats] = React.useState("10");
  const [trialDays, setTrialDays] = React.useState("14");
  const [trialNodeId, setTrialNodeId] = React.useState("");
  const [manualLaunchUrl, setManualLaunchUrl] = React.useState("");
  const [onboardingNotes, setOnboardingNotes] = React.useState("");
  const [sendAppUrlEmail, setSendAppUrlEmail] = React.useState(true);
  const [justStartedTrial, setJustStartedTrial] = React.useState<{
    appUrl: string;
    emailSent: boolean;
    emailError?: string | null;
  } | null>(null);

  // ---- Reject Dialog State ----
  const [rejectOpen, setRejectOpen] = React.useState(false);
  const [rejectReason, setRejectReason] = React.useState("");

  // ---- Profile Edit State (Post-Onboarding) ----
  const [orgNameEdit, setOrgNameEdit] = React.useState("");

  // ---- Subscription Control State (Post-Onboarding) ----
  const [ctrlNodeId, setCtrlNodeId] = React.useState("");
  const [ctrlPlan, setCtrlPlan] = React.useState("bronze");
  const [ctrlSeats, setCtrlSeats] = React.useState("10");
  const [ctrlStatus, setCtrlStatus] = React.useState("trialing");
  const [ctrlExtendDays, setCtrlExtendDays] = React.useState("");
  const [ctrlReason, setCtrlReason] = React.useState("");

  // ---- Overrides State ----
  const [ovType, setOvType] = React.useState("feature_flag");
  const [ovKey, setOvKey] = React.useState("lms");
  const [ovVal, setOvVal] = React.useState("true");
  const [ovExpires, setOvExpires] = React.useState("14");
  const [ovReason, setOvReason] = React.useState("");

  // ---- Add Member State ----
  const [memEmail, setMemEmail] = React.useState("");
  const [memName, setMemName] = React.useState("");
  const [memRole, setMemRole] = React.useState("member");

  React.useEffect(() => {
    const d = detailQuery.data;
    if (!d) return;
    const ws = d.workspace;
    const sub = d.subscription;

    setOrgNameEdit(ws.organizationName);
    setPhone(ws.contactPhone ?? "");
    setPhoneVerified(Boolean(ws.phoneVerified));
    setTaxId(ws.taxId ?? "");
    setBillingAddress(ws.billingAddress ?? "");
    setManualLaunchUrl(ws.manualLaunchUrl ?? "");
    setOnboardingNotes(ws.onboardingNotes ?? "");

    const reqPlan = (ws.requestedPlanCode || sub.planCode || "bronze").toLowerCase();
    const safePlan: "individual" | "bronze" | "silver" | "gold" =
      reqPlan === "individual" ||
      reqPlan === "bronze" ||
      reqPlan === "silver" ||
      reqPlan === "gold"
        ? reqPlan
        : "bronze";
    setTrialPlanCode(safePlan);
    setTrialCycle(sub.billingCycle === "monthly" ? "monthly" : "yearly");
    setTrialCurrency(
      sub.currencyCode === "INR" || sub.currencyCode === "USD" ? sub.currencyCode : "THB"
    );
    setTrialSeats(String(ws.seatLimit || 1));
    setTrialDays(String(ws.trialDaysGranted || 14));
    setTrialNodeId(ws.appNodeId ?? "");

    setCtrlNodeId(ws.appNodeId ?? "");
    setCtrlPlan(safePlan);
    setCtrlSeats(String(ws.seatLimit));
    setCtrlStatus(ws.status);
    setCtrlExtendDays("");
    setCtrlReason("");
  }, [detailQuery.data]);

  const startTrialMutation = useMutation({
    mutationFn: () =>
      adminApi.startCustomerTrial(customerId, {
        phone: phone.trim() || undefined,
        phoneVerified,
        taxId: taxId.trim() || undefined,
        billingAddress: billingAddress.trim() || undefined,
        planCode: trialPlanCode,
        billingCycle: trialCycle,
        currencyCode: trialCurrency,
        seatLimit: Math.max(1, Number.parseInt(trialSeats, 10) || 1),
        trialDays: Math.max(1, Number.parseInt(trialDays, 10) || 14),
        appNodeId: trialNodeId || undefined,
        manualLaunchUrl: manualLaunchUrl.trim() || undefined,
        onboardingNotes: onboardingNotes.trim() || undefined,
        sendAppUrlEmail,
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      setJustStartedTrial({
        appUrl: res.appUrl,
        emailSent: res.emailSent,
        emailError: res.emailError,
      });
      toast.success(
        res.emailSent
          ? `Free trial started, workspace provisioned, and App URL emailed!`
          : `Free trial started & workspace provisioned (SMTP notice: ${res.emailError ?? "email skipped"}).`
      );
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const resendEmailMutation = useMutation({
    mutationFn: () => adminApi.resendAppUrlEmail(customerId),
    onSuccess: (res) => {
      if (res.emailSent) {
        toast.success(`App URL email resent to ${res.toEmail}`);
      } else {
        toast.error(`Email delivery failed: ${res.emailError ?? "check SMTP settings"}`);
      }
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const rejectMutation = useMutation({
    mutationFn: () => adminApi.rejectRegistration(customerId, rejectReason.trim()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      setRejectOpen(false);
      setRejectReason("");
      toast.success("Registration closed and marked as Rejected.");
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const profileMutation = useMutation({
    mutationFn: () =>
      adminApi.updateCustomerProfile(customerId, {
        organizationName: orgNameEdit.trim() || undefined,
        contactPhone: phone.trim(),
        phoneVerified,
        taxId: taxId.trim(),
        billingAddress: billingAddress.trim(),
        manualLaunchUrl: manualLaunchUrl.trim(),
        onboardingNotes: onboardingNotes.trim(),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success("Customer profile, VAT/Tax & notes saved.");
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const controlMutation = useMutation({
    mutationFn: () => {
      const d = detailQuery.data;
      if (!d) throw new Error("Customer not loaded");
      const ext = ctrlExtendDays.trim() ? Number.parseInt(ctrlExtendDays, 10) : undefined;
      return adminApi.controlWorkspace(customerId, {
        expectedVersion: d.workspace.version,
        appNodeId: ctrlNodeId && ctrlNodeId !== d.workspace.appNodeId ? ctrlNodeId : undefined,
        planCode: ctrlPlan !== d.subscription.planCode ? ctrlPlan : undefined,
        seatLimit: Number.parseInt(ctrlSeats, 10) || d.workspace.seatLimit,
        status: ctrlStatus !== d.workspace.status ? ctrlStatus : undefined,
        extendDays: ext && ext > 0 ? ext : undefined,
        reason: ctrlReason.trim(),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      setCtrlExtendDays("");
      setCtrlReason("");
      toast.success("Subscription control applied & synced to App Node.");
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const quickExtendMutation = useMutation({
    mutationFn: (days: number) => {
      const d = detailQuery.data;
      if (!d) throw new Error("Customer not loaded");
      return adminApi.controlWorkspace(customerId, {
        expectedVersion: d.workspace.version,
        extendDays: days,
        reason: `Manual ${days}-day free trial extension from customer page`,
      });
    },
    onSuccess: (_, days) => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(`Free trial extended by ${days} days!`);
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const overrideMutation = useMutation({
    mutationFn: () => {
      let overrideValue: Record<string, unknown> = { enabled: ovVal === "true" };
      if (ovType === "storage_bonus_bytes") {
        const gb = Math.max(1, Number.parseInt(ovVal, 10) || 100);
        overrideValue = { bytes: gb * 1024 ** 3 };
      } else if (ovType === "seat_bonus") {
        overrideValue = { seats: Math.max(1, Number.parseInt(ovVal, 10) || 5) };
      } else if (ovType === "read_only_force") {
        overrideValue = { readOnly: ovVal === "true" };
      }
      return adminApi.createOverride(customerId, {
        overrideType: ovType,
        overrideKey: ovKey.trim() || ovType,
        overrideValue,
        reason: ovReason.trim(),
        expiresInDays: ovExpires.trim() ? Number.parseInt(ovExpires, 10) : undefined,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      setOvReason("");
      toast.success("Override granted & entitlement synced.");
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const revokeOverrideMutation = useMutation({
    mutationFn: (overrideId: string) => adminApi.revokeOverride(customerId, overrideId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success("Override revoked.");
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const addMemberMutation = useMutation({
    mutationFn: () =>
      adminApi.addMember(customerId, {
        email: memEmail.trim(),
        fullName: memName.trim(),
        role: memRole,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      setMemEmail("");
      setMemName("");
      toast.success("Member added & synced.");
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const removeMemberMutation = useMutation({
    mutationFn: (membershipId: string) => adminApi.removeMember(customerId, membershipId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success("Member removed.");
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  if (detailQuery.isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-80" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Skeleton className="h-96 lg:col-span-5" />
          <Skeleton className="h-96 lg:col-span-7" />
        </div>
      </div>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center py-14 text-center">
          <AlertTriangle className="h-8 w-8 text-[var(--xt-danger)]" />
          <p className="mt-3 font-heading text-base font-bold text-[var(--xt-ink)]">
            Customer Not Found
          </p>
          <p className="mt-1 text-xs text-[var(--xt-ink-secondary)]">
            {getAdminErrorMessage(detailQuery.error)}
          </p>
          <Button asChild variant="secondary" className="mt-4">
            <Link href="/customers">Back to Customers &amp; Plans</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const d = detailQuery.data;
  const ws = d.workspace;
  const sub = d.subscription;
  const isQueued = ws.status === "queued_registration";
  const isRejected = ws.status === "rejected";
  const isTrialExpired = ws.status === "trial_expired";
  const isIndividual = ws.orgType === "individual";

  const seatPct = Math.round((ws.activeSeats / Math.max(1, ws.seatLimit)) * 100);
  const storagePct = d.usage?.storagePct ?? 0;

  return (
    <div className="space-y-6">
      <AdminPageBar
        leading={
          <ActionTooltip label="Back to Customers">
            <Button
              asChild
              variant="ghost"
              size="icon-sm"
              className="h-7 w-7"
              aria-label="Back to Customers"
            >
              <Link href="/customers">
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </ActionTooltip>
        }
        title={ws.organizationName}
        meta={
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge status={ws.status} />
            <span className="rounded border border-[#d8e0ea] bg-white px-1.5 py-0.5 font-mono text-[10.5px] text-[#475569]">
              {ws.countryCode} · {isIndividual ? "individual" : "org"}
            </span>
          </div>
        }
        actions={
          <>
            {!isQueued && !isRejected && canFinance && (
              <ActionTooltip label="Record invoice & payment for this customer">
                <Button
                  size="sm"
                  variant="brand-outline"
                  className="h-7.5 px-2.5 text-[12px]"
                  onClick={() => router.push(`/payments?new=1&customerId=${ws.id}`)}
                >
                  <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                  Record Invoice
                </Button>
              </ActionTooltip>
            )}
            {ws.launchUrl && (
              <ActionTooltip label="Open customer App Workspace in a new tab">
                <Button asChild size="sm" className="h-7.5 px-2.5 text-[12px]">
                  <a href={ws.launchUrl} target="_blank" rel="noopener noreferrer">
                    Open App
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </Button>
              </ActionTooltip>
            )}
            <ActionTooltip label="Refresh customer record">
              <Button
                variant="secondary"
                size="sm"
                className="h-7.5 w-7.5 p-0"
                onClick={() => void detailQuery.refetch()}
                disabled={detailQuery.isFetching}
                aria-label="Refresh customer"
              >
                <RefreshCw
                  className={cn("h-3.5 w-3.5", detailQuery.isFetching && "animate-spin")}
                  aria-hidden="true"
                />
              </Button>
            </ActionTooltip>
          </>
        }
      />

      {/* Immediate Post-Activation Banner */}
      {justStartedTrial && (
        <Alert variant="success">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex flex-wrap items-center justify-between gap-3 w-full">
            <div>
              <AlertTitle>Free Trial Provisioned &amp; Active!</AlertTitle>
              <AlertDescription>
                App URL: <strong className="font-mono">{justStartedTrial.appUrl}</strong>{" "}
                {justStartedTrial.emailSent
                  ? "— App URL email delivered to customer."
                  : `— Email not sent (${justStartedTrial.emailError ?? "skipped"}).`}
              </AlertDescription>
            </div>
            {canFinance && (
              <Button
                size="sm"
                onClick={() => router.push(`/payments?new=1&customerId=${ws.id}`)}
              >
                <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                Enter Pending Invoice Now
              </Button>
            )}
          </div>
        </Alert>
      )}

      {/* Trial Expired Manual Action Banner (No Auto-Lockout!) */}
      {isTrialExpired && (
        <Alert variant="warning">
          <CalendarClock className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex flex-wrap items-center justify-between gap-3 w-full">
            <div>
              <AlertTitle>Free Trial Ended — Manual Follow-Up Required</AlertTitle>
              <AlertDescription>
                This workspace is still accessible (no auto-lockout). Extend the trial, mark an invoice Paid/Settled to convert to Active Paid, or manually suspend below.
              </AlertDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canOps && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={quickExtendMutation.isPending}
                  onClick={() => quickExtendMutation.mutate(7)}
                >
                  +7 Days Trial
                </Button>
              )}
              {canFinance && (
                <Button
                  size="sm"
                  onClick={() => router.push(`/payments?new=1&customerId=${ws.id}`)}
                >
                  Record Invoice / Payment
                </Button>
              )}
            </div>
          </div>
        </Alert>
      )}

      {/* ==================== QUEUED REGISTRATION FULL-PAGE REVIEW ==================== */}
      {(isQueued || isRejected) ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Column: Customer Submitted Card Info */}
          <Card accentStrip className="lg:col-span-4">
            <CardHeader>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--xt-brand)]">
                {isIndividual ? (
                  <User className="h-4 w-4" />
                ) : (
                  <Building2 className="h-4 w-4" />
                )}
                Submitted Registration
              </div>
              <CardTitle className="mt-1">{ws.organizationName}</CardTitle>
              <CardDescription>
                Submitted on {formatShortDate(ws.createdAt)} from XecTec Portal
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="space-y-3">
                <div className="xt-surface-muted rounded-lg p-3">
                  <div className="xt-label-micro">Contact Name</div>
                  <div className="mt-1 font-semibold text-[var(--xt-ink)]">
                    {ws.ownerName ?? "—"}
                  </div>
                </div>

                <div className="xt-surface-muted rounded-lg p-3">
                  <div className="xt-label-micro">Email (OTP Ownership Verified)</div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[var(--xt-ink)]">
                    <Mail className="h-3.5 w-3.5 text-[var(--xt-brand)]" />
                    <span>{ws.ownerEmail ?? "—"}</span>
                    {ws.ownerEmailVerified && (
                      <Badge variant="success">OTP Verified</Badge>
                    )}
                  </div>
                </div>

                <div className="xt-surface-muted rounded-lg p-3">
                  <div className="xt-label-micro">Phone Number to Call</div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-mono text-sm font-bold text-[var(--xt-ink)]">
                      <Phone className="h-3.5 w-3.5 text-[var(--xt-brand)]" />
                      {ws.contactPhone ?? "Not provided"}
                    </span>
                    {ws.contactPhone && <CopyChip value={ws.contactPhone} />}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="xt-surface-muted rounded-lg p-3">
                    <div className="xt-label-micro">Country</div>
                    <div className="mt-1 font-mono font-semibold text-[var(--xt-ink)]">
                      {ws.countryCode}
                    </div>
                  </div>
                  <div className="xt-surface-muted rounded-lg p-3">
                    <div className="xt-label-micro">Requested Plan</div>
                    <div className="mt-1 capitalize font-semibold text-[var(--xt-ink)]">
                      {ws.requestedPlanCode || sub.planName}
                    </div>
                  </div>
                </div>

                <div className="xt-surface-muted rounded-lg p-3">
                  <div className="xt-label-micro">Terms &amp; Conditions</div>
                  <div className="mt-1 flex items-center gap-1.5 text-[var(--xt-success)] font-medium">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {ws.termsAcceptedAt
                      ? `Accepted on ${formatShortDate(ws.termsAcceptedAt)}`
                      : "Accepted at registration"}
                  </div>
                </div>

                {isRejected && ws.rejectedReason && (
                  <Alert variant="danger">
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <AlertTitle>Rejected Reason</AlertTitle>
                      <AlertDescription>{ws.rejectedReason}</AlertDescription>
                    </div>
                  </Alert>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Right Column: Full-Size Call Verification & Start Free Trial Form */}
          <Card accentStrip featured className="lg:col-span-8">
            <CardHeader>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--xt-brand)]">
                <PhoneCall className="h-4 w-4" />
                Manual Verification &amp; Free Trial Provisioning
              </div>
              <CardTitle className="mt-1 text-[20px]">
                Verify Details on Call &amp; Start Free Trial
              </CardTitle>
              <CardDescription>
                Call the customer, confirm their phone number, gather VAT/Tax/GST, seats, and free trial days, then provision their workspace and automatically email the App URL.
              </CardDescription>
            </CardHeader>

            <CardContent>
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!phoneVerified) {
                    toast.error(
                      "Confirm the phone verification checkbox after calling the customer."
                    );
                    return;
                  }
                  startTrialMutation.mutate();
                }}
                className="space-y-6"
              >
                {/* Section 1: Phone Verification & Tax Info */}
                <div className="space-y-4">
                  <h3 className="xt-label-micro border-b border-[var(--xt-border)] pb-1.5">
                    1. Phone Verification &amp; Tax / Billing Info
                  </h3>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <FormField
                      id="onb-phone"
                      label="Customer phone number"
                      hint="Update if customer provided a different direct number on call."
                    >
                      <Input
                        id="onb-phone"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        disabled={!canOps}
                      />
                    </FormField>

                    <div className="flex items-end pb-1">
                      <label className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-3 text-xs font-medium text-[var(--xt-ink)]">
                        <Checkbox
                          checked={phoneVerified}
                          onCheckedChange={(c) => setPhoneVerified(c === true)}
                          disabled={!canOps}
                        />
                        <span>Phone number verified manually via call</span>
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <FormField
                      id="onb-tax"
                      label="VAT / Tax / GST ID"
                      hint="e.g. Thai Tax ID, Indian GSTIN, or Company Tax Reg."
                    >
                      <Input
                        id="onb-tax"
                        placeholder="e.g. 29ABCDE1234F1Z5 or 010555..."
                        value={taxId}
                        onChange={(e) => setTaxId(e.target.value)}
                        disabled={!canOps}
                      />
                    </FormField>

                    <FormField
                      id="onb-addr"
                      label="Billing address"
                      hint="Optional company or billing address for invoicing."
                    >
                      <Input
                        id="onb-addr"
                        placeholder="Street, City, Postal Code"
                        value={billingAddress}
                        onChange={(e) => setBillingAddress(e.target.value)}
                        disabled={!canOps}
                      />
                    </FormField>
                  </div>
                </div>

                {/* Section 2: Plan, Seats & Free Trial Days */}
                <div className="space-y-4">
                  <h3 className="xt-label-micro border-b border-[var(--xt-border)] pb-1.5">
                    2. Trial Plan, Seats &amp; Duration
                  </h3>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <FormField id="onb-plan" label="Plan" required>
                      <Select
                        value={trialPlanCode}
                        onValueChange={(v) => {
                          const p = v as "individual" | "bronze" | "silver" | "gold";
                          setTrialPlanCode(p);
                          if (p === "individual") setTrialSeats("1");
                        }}
                        disabled={!canOps}
                      >
                        <SelectTrigger id="onb-plan">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="individual">Individual (100 GB)</SelectItem>
                          <SelectItem value="bronze">Bronze (300 GB · OCR &amp; Chat)</SelectItem>
                          <SelectItem value="silver">Silver (1 TB · AI Classification)</SelectItem>
                          <SelectItem value="gold">Gold (5 TB · LMS &amp; Public Chat)</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormField>

                    <FormField id="onb-cycle" label="Target Billing Cycle">
                      <Select
                        value={trialCycle}
                        onValueChange={(v) =>
                          setTrialCycle(v as "monthly" | "yearly")
                        }
                        disabled={!canOps}
                      >
                        <SelectTrigger id="onb-cycle">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="yearly">Yearly</SelectItem>
                          <SelectItem value="monthly">Monthly</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormField>

                    <FormField id="onb-currency" label="Currency">
                      <Select
                        value={trialCurrency}
                        onValueChange={(v) =>
                          setTrialCurrency(v as "THB" | "INR" | "USD")
                        }
                        disabled={!canOps}
                      >
                        <SelectTrigger id="onb-currency">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="THB">THB (฿)</SelectItem>
                          <SelectItem value="INR">INR (₹)</SelectItem>
                          <SelectItem value="USD">USD ($)</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormField>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <FormField
                      id="onb-seats"
                      label="Licensed seats"
                      required
                      hint="Admin can customize seat count freely (overrides plan defaults)."
                    >
                      <Input
                        id="onb-seats"
                        type="number"
                        min={1}
                        max={50000}
                        className="font-mono"
                        value={trialSeats}
                        onChange={(e) => setTrialSeats(e.target.value)}
                        disabled={!canOps}
                      />
                    </FormField>

                    <FormField
                      id="onb-trial-days"
                      label="Required free trial days"
                      required
                      hint="Quick presets: 7, 14, 21, or 30 days."
                    >
                      <div className="space-y-2">
                        <Input
                          id="onb-trial-days"
                          type="number"
                          min={1}
                          max={365}
                          className="font-mono"
                          value={trialDays}
                          onChange={(e) => setTrialDays(e.target.value)}
                          disabled={!canOps}
                        />
                        <div className="flex flex-wrap gap-1.5">
                          {TRIAL_DAY_PRESETS.map((days) => (
                            <button
                              key={days}
                              type="button"
                              disabled={!canOps}
                              onClick={() => setTrialDays(String(days))}
                              className={cn(
                                "rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium transition-colors",
                                trialDays === String(days)
                                  ? "border-[var(--xt-brand)] bg-[var(--xt-brand-soft)] text-[var(--xt-brand-deep)]"
                                  : "border-[var(--xt-border)] bg-white text-[var(--xt-ink-secondary)] hover:border-[var(--xt-border-strong)]"
                              )}
                            >
                              {days}d
                            </button>
                          ))}
                        </div>
                      </div>
                    </FormField>
                  </div>
                </div>

                {/* Section 3: Provisioning Node & App URL */}
                <div className="space-y-4">
                  <h3 className="xt-label-micro border-b border-[var(--xt-border)] pb-1.5">
                    3. Workspace Provisioning &amp; App URL Delivery
                  </h3>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <FormField
                      id="onb-node"
                      label="Regional App Node"
                      hint="Leave blank to automatically pick the least-loaded regional App Node."
                    >
                      <AppNodeCapacitySelect
                        nodes={nodesQuery.data ?? []}
                        value={trialNodeId || undefined}
                        onValueChange={setTrialNodeId}
                        disabled={!canOps}
                      />
                    </FormField>

                    <FormField
                      id="onb-manual-url"
                      label="Manual App URL Override (Optional)"
                      hint="Overrides the node launch URL emailed to the customer."
                    >
                      <Input
                        id="onb-manual-url"
                        placeholder="https://app1.xectec.com/custom-tenant"
                        value={manualLaunchUrl}
                        onChange={(e) => setManualLaunchUrl(e.target.value)}
                        disabled={!canOps}
                      />
                    </FormField>
                  </div>

                  <FormField
                    id="onb-notes"
                    label="Internal call & onboarding notes"
                  >
                    <Textarea
                      id="onb-notes"
                      placeholder="Summary of call, customer requirements, custom pricing discussed, follow-up date..."
                      value={onboardingNotes}
                      onChange={(e) => setOnboardingNotes(e.target.value)}
                      disabled={!canOps}
                    />
                  </FormField>

                  <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-[var(--xt-ink)]">
                    <Checkbox
                      checked={sendAppUrlEmail}
                      onCheckedChange={(c) => setSendAppUrlEmail(c === true)}
                      disabled={!canOps}
                    />
                    <span>
                      Automatically send &ldquo;Free Trial Activated + App URL&rdquo; email to{" "}
                      <strong className="font-mono">{ws.ownerEmail}</strong>
                    </span>
                  </label>
                </div>

                {/* Action Footer */}
                {canOps && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--xt-border)] pt-5">
                    {isQueued ? (
                      <Button
                        type="button"
                        variant="danger-outline"
                        onClick={() => setRejectOpen(true)}
                      >
                        <XCircle className="h-4 w-4" aria-hidden="true" />
                        Reject / Close Registration
                      </Button>
                    ) : (
                      <span />
                    )}

                    <Button
                      type="submit"
                      disabled={startTrialMutation.isPending}
                    >
                      <Rocket className="h-4 w-4" aria-hidden="true" />
                      {startTrialMutation.isPending
                        ? "Provisioning & Starting Trial..."
                        : "Start Free Trial & Email App URL"}
                    </Button>
                  </div>
                )}
              </form>
            </CardContent>
          </Card>
        </div>
      ) : (
        /* ==================== ACTIVE / TRIAL / EXPIRED FULL-PAGE CUSTOMER VIEW ==================== */
        <div className="space-y-6">
          {/* App URL & Usage Summary Bar */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <Card accentStrip className="lg:col-span-7">
              <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
                <div className="space-y-1.5">
                  <div className="xt-label-micro">Provisioned App Workspace URL</div>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-xs font-semibold text-[var(--xt-ink)]">
                    <Server className="h-4 w-4 text-[var(--xt-brand)]" />
                    <span>{ws.launchUrl ?? "Not assigned"}</span>
                    {ws.appNodeCode && (
                      <Badge variant="neutral">{ws.appNodeCode}</Badge>
                    )}
                  </div>
                  <div className="text-xs text-[var(--xt-ink-muted)]">
                    Owner: <span className="font-mono">{ws.ownerEmail}</span> · Phone:{" "}
                    <span className="font-mono">{ws.contactPhone ?? "—"}</span>
                    {ws.phoneVerified && (
                      <Badge variant="success" className="ml-1.5">
                        Phone Verified
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {ws.launchUrl && <CopyChip value={ws.launchUrl} />}
                  {canOps && ws.launchUrl && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={resendEmailMutation.isPending}
                      onClick={() => resendEmailMutation.mutate()}
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      {resendEmailMutation.isPending
                        ? "Sending..."
                        : "Resend App URL Email"}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card accentStrip className="lg:col-span-5">
              <CardContent className="space-y-3 p-5">
                <UsageMeter
                  label="Licensed Seats"
                  usedLabel={`${ws.activeSeats}`}
                  limitLabel={`${ws.seatLimit}`}
                  percent={seatPct}
                />
                <UsageMeter
                  label="Storage Quota"
                  usedLabel={formatBytes(d.usage?.storageUsedBytes ?? 0)}
                  limitLabel={formatBytes(ws.storageQuotaBytes)}
                  percent={storagePct}
                />
                <div className="flex items-center justify-between text-xs text-[var(--xt-ink-muted)]">
                  <span>
                    Plan: <strong className="text-[var(--xt-ink)]">{sub.planName}</strong> (
                    {sub.billingCycle})
                  </span>
                  <span className="font-mono">
                    {sub.trialEndsAt
                      ? `Trial ends ${formatShortDate(sub.trialEndsAt)}`
                      : sub.periodEndAt
                        ? `Renews ${formatShortDate(sub.periodEndAt)}`
                        : "—"}
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>

          <Tabs defaultValue="control">
            <TabsList>
              <TabsTrigger value="control">Profile &amp; Subscription Control</TabsTrigger>
              <TabsTrigger value="invoices">
                Invoices &amp; Payments ({d.invoices.length})
              </TabsTrigger>
              <TabsTrigger value="overrides">
                Overrides ({d.overrides.filter((o) => !o.revokedAt).length})
              </TabsTrigger>
              <TabsTrigger value="members">
                Members ({d.members.length}) &amp; Timeline
              </TabsTrigger>
            </TabsList>

            {/* TAB 1: PROFILE & SUBSCRIPTION CONTROL */}
            <TabsContent value="control" className="mt-5">
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                {/* Customer Tax/Contact Profile */}
                <Card accentStrip className="lg:col-span-6">
                  <CardHeader>
                    <CardTitle>Customer, Tax &amp; Call Notes</CardTitle>
                    <CardDescription>
                      Update VAT/Tax/GST details, verified phone, billing address, manual App URL override, or call notes.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <form
                      noValidate
                      onSubmit={(e) => {
                        e.preventDefault();
                        profileMutation.mutate();
                      }}
                      className="space-y-4"
                    >
                      <FormField id="prof-org" label="Customer / Organisation Name">
                        <Input
                          id="prof-org"
                          value={orgNameEdit}
                          onChange={(e) => setOrgNameEdit(e.target.value)}
                          disabled={!canOps}
                        />
                      </FormField>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <FormField id="prof-phone" label="Phone number">
                          <Input
                            id="prof-phone"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            disabled={!canOps}
                          />
                        </FormField>
                        <div className="flex items-end pb-1">
                          <label className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-2.5 text-xs font-medium">
                            <Checkbox
                              checked={phoneVerified}
                              onCheckedChange={(c) => setPhoneVerified(c === true)}
                              disabled={!canOps}
                            />
                            <span>Phone verified</span>
                          </label>
                        </div>
                      </div>

                      <FormField id="prof-tax" label="VAT / Tax / GST ID">
                        <Input
                          id="prof-tax"
                          value={taxId}
                          onChange={(e) => setTaxId(e.target.value)}
                          disabled={!canOps}
                        />
                      </FormField>

                      <FormField id="prof-addr" label="Billing address">
                        <Input
                          id="prof-addr"
                          value={billingAddress}
                          onChange={(e) => setBillingAddress(e.target.value)}
                          disabled={!canOps}
                        />
                      </FormField>

                      <FormField
                        id="prof-url"
                        label="Manual App URL override (leave blank to use App Node URL)"
                      >
                        <Input
                          id="prof-url"
                          placeholder="https://..."
                          value={manualLaunchUrl}
                          onChange={(e) => setManualLaunchUrl(e.target.value)}
                          disabled={!canOps}
                        />
                      </FormField>

                      <FormField id="prof-notes" label="Internal notes">
                        <Textarea
                          id="prof-notes"
                          value={onboardingNotes}
                          onChange={(e) => setOnboardingNotes(e.target.value)}
                          disabled={!canOps}
                        />
                      </FormField>

                      {canOps && (
                        <Button type="submit" disabled={profileMutation.isPending}>
                          <Save className="h-3.5 w-3.5" aria-hidden="true" />
                          {profileMutation.isPending ? "Saving..." : "Save Customer Details"}
                        </Button>
                      )}
                    </form>
                  </CardContent>
                </Card>

                {/* Subscription & Node Control */}
                <Card accentStrip className="lg:col-span-6">
                  <CardHeader>
                    <CardTitle>Subscription, Seats &amp; App Node Control</CardTitle>
                    <CardDescription>
                      Adjust plan tier, seats, extend free trial days, reassign App Node, or manually suspend/reactivate.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <form
                      noValidate
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (ctrlReason.trim().length < 4) {
                          toast.error("Enter a brief audit reason (min 4 characters).");
                          return;
                        }
                        controlMutation.mutate();
                      }}
                      className="space-y-4"
                    >
                      <FormField id="ctrl-node" label="Regional App Node">
                        <AppNodeCapacitySelect
                          nodes={nodesQuery.data ?? []}
                          value={ctrlNodeId || undefined}
                          onValueChange={setCtrlNodeId}
                          disabled={!canOps}
                        />
                      </FormField>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <FormField id="ctrl-plan" label="Plan Tier">
                          <Select
                            value={ctrlPlan}
                            onValueChange={setCtrlPlan}
                            disabled={!canOps}
                          >
                            <SelectTrigger id="ctrl-plan">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="individual">Individual (100 GB)</SelectItem>
                              <SelectItem value="bronze">Bronze (300 GB)</SelectItem>
                              <SelectItem value="silver">Silver (1 TB)</SelectItem>
                              <SelectItem value="gold">Gold (5 TB)</SelectItem>
                            </SelectContent>
                          </Select>
                        </FormField>

                        <FormField id="ctrl-seats" label="Seat Limit">
                          <Input
                            id="ctrl-seats"
                            type="number"
                            min={1}
                            max={50000}
                            className="font-mono"
                            value={ctrlSeats}
                            onChange={(e) => setCtrlSeats(e.target.value)}
                            disabled={!canOps}
                          />
                        </FormField>
                      </div>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <FormField id="ctrl-status" label="Lifecycle Status">
                          <Select
                            value={ctrlStatus}
                            onValueChange={setCtrlStatus}
                            disabled={!canOps}
                          >
                            <SelectTrigger id="ctrl-status">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="trialing">Free Trial</SelectItem>
                              <SelectItem value="trial_expired">Trial Expired</SelectItem>
                              <SelectItem value="active">Active (Paid)</SelectItem>
                              <SelectItem value="grace_read_only">Grace (Read-Only)</SelectItem>
                              <SelectItem value="suspended">Suspended</SelectItem>
                              <SelectItem value="archived">Archived</SelectItem>
                            </SelectContent>
                          </Select>
                        </FormField>

                        <FormField
                          id="ctrl-ext"
                          label="Extend Trial / Period (Days)"
                          hint="Extending an expired trial automatically restores Free Trial."
                        >
                          <Input
                            id="ctrl-ext"
                            type="number"
                            min={1}
                            max={1825}
                            placeholder="e.g. 14"
                            className="font-mono"
                            value={ctrlExtendDays}
                            onChange={(e) => setCtrlExtendDays(e.target.value)}
                            disabled={!canOps}
                          />
                        </FormField>
                      </div>

                      <FormField id="ctrl-reason" label="Audit Reason" required>
                        <Textarea
                          id="ctrl-reason"
                          placeholder="e.g. Extended trial by 14 days while finance processes bank transfer"
                          value={ctrlReason}
                          onChange={(e) => setCtrlReason(e.target.value)}
                          disabled={!canOps}
                        />
                      </FormField>

                      {canOps && (
                        <Button type="submit" disabled={controlMutation.isPending}>
                          <Save className="h-3.5 w-3.5" aria-hidden="true" />
                          {controlMutation.isPending
                            ? "Applying & Syncing..."
                            : "Apply Control & Sync App Node"}
                        </Button>
                      )}
                    </form>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            {/* TAB 2: INVOICES & PAYMENTS */}
            <TabsContent value="invoices" className="mt-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-heading text-base font-bold text-[var(--xt-ink)]">
                    Recorded Invoices &amp; Payments
                  </h3>
                  <p className="text-xs text-[var(--xt-ink-secondary)]">
                    Create manual Pending invoices with attachments or update payment settlement status in Payments &amp; Invoices.
                  </p>
                </div>
                {canFinance && (
                  <Button
                    size="sm"
                    onClick={() => router.push(`/payments?new=1&customerId=${ws.id}`)}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    New Invoice / Payment Entry
                  </Button>
                )}
              </div>

              <Card>
                <CardContent className="p-0">
                  {d.invoices.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[var(--xt-ink-muted)]">
                      No invoices recorded for this customer yet.
                    </div>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Invoice #</TableHead>
                          <TableHead>Plan &amp; Seats</TableHead>
                          <TableHead>Total / Paid</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Due Date</TableHead>
                          <TableHead className="text-right">Attachment &amp; Manage</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {d.invoices.map((inv) => (
                          <TableRow key={inv.id}>
                            <TableCell>
                              <CopyChip value={inv.invoiceNumber} />
                              {inv.invoiceDate && (
                                <div className="mt-0.5 font-mono text-[11px] text-[var(--xt-ink-muted)]">
                                  Issued {inv.invoiceDate}
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="text-xs capitalize">
                              {inv.planCode} · {inv.seatCount} seats ({inv.billingCycle})
                            </TableCell>
                            <TableCell className="font-mono text-xs tabular-nums">
                              <div className="font-semibold text-[var(--xt-ink)]">
                                {formatMinor(inv.totalMinor, inv.currencyCode)}
                              </div>
                              <div className="text-[11px] text-[var(--xt-ink-muted)]">
                                Paid: {formatMinor(inv.amountPaidMinor, inv.currencyCode)}
                              </div>
                            </TableCell>
                            <TableCell>
                              <StatusBadge status={inv.status} />
                            </TableCell>
                            <TableCell className="font-mono text-xs">
                              {formatShortDate(inv.dueAt)}
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="inline-flex items-center gap-1.5">
                                {inv.hasAttachment && (
                                  <>
                                    <Button asChild size="sm" variant="ghost">
                                      <a
                                        href={adminApi.getInvoiceAttachmentUrl(inv.id, false)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                      >
                                        <Eye className="h-3.5 w-3.5" />
                                      </a>
                                    </Button>
                                    <Button asChild size="sm" variant="ghost">
                                      <a
                                        href={adminApi.getInvoiceAttachmentUrl(inv.id, true)}
                                        download={inv.attachmentName || undefined}
                                      >
                                        <Download className="h-3.5 w-3.5" />
                                      </a>
                                    </Button>
                                  </>
                                )}
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() =>
                                    router.push(
                                      `/payments?search=${encodeURIComponent(inv.invoiceNumber)}`
                                    )
                                  }
                                >
                                  Update Payment
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB 3: OVERRIDES */}
            <TabsContent value="overrides" className="mt-5">
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                {canOps && (
                  <Card accentStrip className="lg:col-span-5">
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2 text-base">
                        <Sparkles className="h-4 w-4 text-[var(--xt-brand)]" />
                        Grant Entitlement Override
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <form
                        noValidate
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (ovReason.trim().length < 4) {
                            toast.error("Enter a brief reason for this override.");
                            return;
                          }
                          overrideMutation.mutate();
                        }}
                        className="space-y-3"
                      >
                        <FormField id="ov-type" label="Override Type">
                          <Select value={ovType} onValueChange={setOvType}>
                            <SelectTrigger id="ov-type">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="feature_flag">Feature Flag</SelectItem>
                              <SelectItem value="storage_bonus_bytes">
                                Storage Bonus (GB)
                              </SelectItem>
                              <SelectItem value="seat_bonus">Seat Bonus</SelectItem>
                              <SelectItem value="read_only_force">Force Read-Only</SelectItem>
                            </SelectContent>
                          </Select>
                        </FormField>

                        <div className="grid grid-cols-2 gap-3">
                          <FormField id="ov-key" label="Key">
                            <Input
                              id="ov-key"
                              value={ovKey}
                              onChange={(e) => setOvKey(e.target.value)}
                            />
                          </FormField>
                          <FormField id="ov-val" label="Value">
                            <Input
                              id="ov-val"
                              value={ovVal}
                              onChange={(e) => setOvVal(e.target.value)}
                            />
                          </FormField>
                        </div>

                        <FormField id="ov-exp" label="Expires in Days (optional)">
                          <Input
                            id="ov-exp"
                            type="number"
                            value={ovExpires}
                            onChange={(e) => setOvExpires(e.target.value)}
                          />
                        </FormField>

                        <FormField id="ov-reason" label="Reason" required>
                          <Input
                            id="ov-reason"
                            placeholder="e.g. Pilot LMS evaluation"
                            value={ovReason}
                            onChange={(e) => setOvReason(e.target.value)}
                          />
                        </FormField>

                        <Button type="submit" size="sm" disabled={overrideMutation.isPending}>
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          Grant Override
                        </Button>
                      </form>
                    </CardContent>
                  </Card>
                )}

                <Card className={canOps ? "lg:col-span-7" : "lg:col-span-12"}>
                  <CardHeader>
                    <CardTitle className="text-base">Active &amp; Historical Overrides</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2.5 text-xs">
                    {d.overrides.length === 0 ? (
                      <p className="text-[var(--xt-ink-muted)]">No overrides configured.</p>
                    ) : (
                      d.overrides.map((ov) => (
                        <div
                          key={ov.id}
                          className="flex items-center justify-between gap-3 rounded-lg border border-[var(--xt-border)] p-3"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <Badge variant={ov.revokedAt ? "neutral" : "brand"}>
                                {ov.overrideType}
                              </Badge>
                              <span className="font-mono font-semibold text-[var(--xt-ink)]">
                                {ov.overrideKey}
                              </span>
                            </div>
                            <p className="mt-1 text-[var(--xt-ink-secondary)]">{ov.reason}</p>
                            <p className="mt-0.5 font-mono text-[11px] text-[var(--xt-ink-muted)]">
                              {ov.revokedAt
                                ? `Revoked ${formatShortDate(ov.revokedAt)}`
                                : ov.expiresAt
                                  ? `Expires ${formatShortDate(ov.expiresAt)}`
                                  : "No expiry"}
                            </p>
                          </div>
                          {canOps && !ov.revokedAt && (
                            <Button
                              size="sm"
                              variant="danger-outline"
                              onClick={() => revokeOverrideMutation.mutate(ov.id)}
                            >
                              Revoke
                            </Button>
                          )}
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            {/* TAB 4: MEMBERS & TIMELINE */}
            <TabsContent value="members" className="mt-5">
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <Card accentStrip className="lg:col-span-6">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Users className="h-4 w-4 text-[var(--xt-brand)]" />
                      Workspace Members ({d.members.length})
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {canOps && (
                      <form
                        noValidate
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!memEmail.includes("@") || memName.trim().length < 2) {
                            toast.error("Enter member email and full name.");
                            return;
                          }
                          addMemberMutation.mutate();
                        }}
                        className="grid grid-cols-1 gap-2.5 rounded-lg border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-3 sm:grid-cols-3"
                      >
                        <Input
                          placeholder="email@company.com"
                          value={memEmail}
                          onChange={(e) => setMemEmail(e.target.value)}
                        />
                        <Input
                          placeholder="Full name"
                          value={memName}
                          onChange={(e) => setMemName(e.target.value)}
                        />
                        <div className="flex gap-2">
                          <Select value={memRole} onValueChange={setMemRole}>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="member">Member</SelectItem>
                              <SelectItem value="org_admin">Org Admin</SelectItem>
                            </SelectContent>
                          </Select>
                          <Button type="submit" size="sm" disabled={addMemberMutation.isPending}>
                            Add
                          </Button>
                        </div>
                      </form>
                    )}

                    <div className="divide-y divide-[var(--xt-border)] rounded-lg border border-[var(--xt-border)]">
                      {d.members.map((m) => (
                        <div
                          key={m.membershipId}
                          className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                        >
                          <div>
                            <div className="font-semibold text-[var(--xt-ink)]">
                              {m.fullName}
                            </div>
                            <div className="font-mono text-[11px] text-[var(--xt-ink-muted)]">
                              {m.email}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge variant="neutral">{m.role}</Badge>
                            {canOps && m.role !== "org_owner" && (
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => removeMemberMutation.mutate(m.membershipId)}
                              >
                                <Trash2 className="h-3.5 w-3.5 text-[var(--xt-danger)]" />
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                <Card className="lg:col-span-6">
                  <CardHeader>
                    <CardTitle className="text-base">Audit &amp; Subscription Timeline</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2.5 text-xs">
                    {d.timeline.map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-lg border border-[var(--xt-border)] p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-[var(--xt-ink)]">
                            {ev.eventType}
                          </span>
                          <span className="font-mono text-[11px] text-[var(--xt-ink-muted)]">
                            {formatShortDate(ev.createdAt)}
                          </span>
                        </div>
                        {ev.reason && (
                          <p className="mt-1 text-[var(--xt-ink-secondary)]">{ev.reason}</p>
                        )}
                      </div>
                    ))}
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      )}

      {/* Reject Registration Dialog */}
      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent className="max-w-md rounded-2xl">
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (rejectReason.trim().length < 4) {
                toast.error("Provide a brief reason for closing this registration.");
                return;
              }
              rejectMutation.mutate();
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>Reject / Close Registration</DialogTitle>
              <DialogDescription>
                Close this queued registration for {ws.organizationName}. No workspace will be provisioned.
              </DialogDescription>
            </DialogHeader>
            <FormField id="rej-reason" label="Reason" required>
              <Textarea
                id="rej-reason"
                placeholder="e.g. Unreachable after 3 call attempts / duplicate test signup"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
              />
            </FormField>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setRejectOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="danger"
                disabled={rejectMutation.isPending}
              >
                {rejectMutation.isPending ? "Closing..." : "Confirm Reject"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
