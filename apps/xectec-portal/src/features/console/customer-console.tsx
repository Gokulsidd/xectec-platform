"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CalendarClock,
  Check,
  Clock,
  ExternalLink,
  HardDrive,
  Layers,
  Minus,
  PhoneCall,
  PlusCircle,
  RefreshCw,
  Server,
  ShieldCheck,
  Users,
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
  KpiCard,
  KpiStrip,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  StatusBadge,
  SubscriptionBanner,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  UsageMeter,
  cn,
  toast,
} from "@xectec/ui";
import { getErrorMessage } from "@/lib/api-error";
import {
  formatShortDate,
  formatStorageBytes,
  safeExternalUrl,
} from "@/lib/money-helpers";
import { portalQueryKeys } from "@/lib/query-keys";
import { portalApi } from "@/services/domains/portal.api";
import { usePortalAuthStore } from "@/store/portal-auth-store";
import { BillingPanel } from "./billing-panel";
import { TeamPanel } from "./team-panel";

const FEATURE_LABELS: Record<string, string> = {
  workspace_core: "Document Workspace Core",
  workspace_advanced: "Collections, Column Profiles & Sharing",
  ocr_keyword_search: "OCR & Keyword Search",
  document_chat: "AI Document Chat",
  reporting: "Reporting Dashboards & Export",
  ai_classification: "AI Document Classification & Auto-Filing",
  school_integrations: "Student Pack, School Systems & IDP",
  lms: "LMS Integration & Knowledge Pack",
  public_chat: "Public Chat",
};

interface CustomerConsoleProps {
  initialTab?: "overview" | "billing" | "team" | "settings";
}

export function CustomerConsole({ initialTab = "overview" }: CustomerConsoleProps) {
  const queryClient = useQueryClient();
  const activeWorkspaceId = usePortalAuthStore((s) => s.activeWorkspaceId);
  const setActiveWorkspaceId = usePortalAuthStore((s) => s.setActiveWorkspaceId);

  const [tab, setTab] = React.useState(initialTab);

  React.useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const overviewQuery = useQuery({
    queryKey: portalQueryKeys.consoleOverview(activeWorkspaceId ?? undefined),
    queryFn: () => portalApi.getConsoleOverview(activeWorkspaceId ?? undefined),
    refetchOnMount: "always",
    refetchInterval: (query) =>
      query.state.data?.workspace.status === "queued_registration" ? 15000 : false,
  });

  const handleRefreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["portal", "console"] });
    void overviewQuery.refetch();
    toast.info("Refreshing workspace status, usage, and invoices...");
  };

  if (overviewQuery.isLoading) {
    return (
      <section className="xt-page-canvas min-h-[calc(100vh-8rem)] py-10">
        <div className="xt-page-container space-y-6">
          <Skeleton className="h-10 w-72" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
          <Skeleton className="h-72 w-full" />
        </div>
      </section>
    );
  }

  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <section className="xt-page-canvas min-h-[calc(100vh-8rem)] py-14">
        <div className="xt-page-container max-w-xl">
          <Card accentStrip>
            <CardHeader>
              <CardTitle>No Active Workspace Yet</CardTitle>
              <CardDescription>{getErrorMessage(overviewQuery.error)}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Button asChild>
                <Link href="/signup">
                  <PlusCircle className="h-4 w-4" aria-hidden="true" />
                  Register for Free Trial
                </Link>
              </Button>
              <Button variant="secondary" onClick={handleRefreshAll}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Refresh
              </Button>
              <Button asChild variant="ghost">
                <Link href="/pricing">
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Back to Pricing
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </section>
    );
  }

  const data = overviewQuery.data;
  const { workspace, subscription, usage, invoices, myRole } = data;

  // Dedicated Pending Onboarding Verification view for queued registrations
  if (workspace.status === "queued_registration") {
    return (
      <section className="xt-page-canvas min-h-[calc(100vh-8rem)] py-10">
        <div className="xt-page-container max-w-2xl space-y-5">
          <div className="flex items-center justify-between">
            <Link
              href="/pricing"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--xt-brand)] hover:text-[var(--xt-brand-hover)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to plans &amp; pricing
            </Link>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleRefreshAll}
              disabled={overviewQuery.isFetching}
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", overviewQuery.isFetching && "animate-spin")}
                aria-hidden="true"
              />
              Check Status
            </Button>
          </div>

          <Card accentStrip featured>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="xt-eyebrow">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  Onboarding Verification Pending
                </div>
                <StatusBadge status={workspace.status} />
              </div>
              <CardTitle className="mt-1 text-[22px]">
                {workspace.organizationName}
              </CardTitle>
              <CardDescription>
                Your registration is in our onboarding queue. Once our team completes your verification call, your free trial workspace will be provisioned and your App URL emailed immediately.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <Alert variant="info">
                <PhoneCall className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <AlertTitle>Verification Call Scheduled</AlertTitle>
                  <AlertDescription>
                    We will call you at{" "}
                    <strong className="font-mono">
                      {workspace.contactPhone ?? "your registered phone"}
                    </strong>{" "}
                    to confirm your seats, tax/VAT/GST details, and free trial duration. This page refreshes automatically once activated.
                  </AlertDescription>
                </div>
              </Alert>

              <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div className="xt-surface-muted rounded-lg p-3.5">
                  <dt className="xt-label-micro">Verified Email</dt>
                  <dd className="mt-1 flex items-center gap-1.5 font-mono text-[var(--xt-ink)]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[var(--xt-success)]" />
                    {workspace.ownerEmail}
                  </dd>
                </div>
                <div className="xt-surface-muted rounded-lg p-3.5">
                  <dt className="xt-label-micro">Phone &amp; Country</dt>
                  <dd className="mt-1 font-mono text-[var(--xt-ink)]">
                    {workspace.contactPhone ?? "—"} ({workspace.countryCode})
                  </dd>
                </div>
                <div className="xt-surface-muted rounded-lg p-3.5">
                  <dt className="xt-label-micro">Account Type</dt>
                  <dd className="mt-1 capitalize font-semibold text-[var(--xt-ink)]">
                    {workspace.orgType}
                  </dd>
                </div>
                <div className="xt-surface-muted rounded-lg p-3.5">
                  <dt className="xt-label-micro">Requested Plan</dt>
                  <dd className="mt-1 capitalize font-semibold text-[var(--xt-ink)]">
                    {workspace.requestedPlanCode ?? subscription.planName} (Free Trial)
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>
        </div>
      </section>
    );
  }

  // Rejected registration view
  if (workspace.status === "rejected") {
    return (
      <section className="xt-page-canvas min-h-[calc(100vh-8rem)] py-12">
        <div className="xt-page-container max-w-xl">
          <Card accentStrip>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <AlertCircle className="h-5 w-5 text-[var(--xt-danger)]" />
                  Registration Closed
                </CardTitle>
                <StatusBadge status="rejected" />
              </div>
              <CardDescription>
                {workspace.rejectedReason ||
                  "Your registration request was closed by our onboarding team."}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Button asChild variant="secondary">
                <Link href="/pricing">Return to Plans &amp; Pricing</Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </section>
    );
  }

  const canManage = myRole === "org_owner" || myRole === "org_admin";
  const safeLaunchUrl = safeExternalUrl(workspace.launchUrl);
  const canLaunch =
    Boolean(safeLaunchUrl) &&
    (workspace.status === "active" ||
      workspace.status === "trialing" ||
      workspace.status === "trial_expired" ||
      workspace.status === "grace_read_only");

  const storageUsedBytes = usage?.storageUsedBytes ?? 0;
  const storagePct =
    usage?.storagePct ??
    Math.round((storageUsedBytes / Math.max(1, workspace.storageQuotaBytes)) * 100);
  const seatPct = Math.round(
    (workspace.activeSeats / Math.max(1, workspace.seatLimit)) * 100
  );

  // Contextual subscription banner (read-only guidance — no customer payment actions)
  let banner: { tone: "info" | "warning" | "danger"; message: string; cta?: string } | null =
    null;
  if (workspace.status === "suspended") {
    banner = {
      tone: "danger",
      message:
        "Your workspace is currently suspended. Contact our billing team to resolve your account and restore access.",
      cta: invoices.length > 0 ? "View Invoices" : undefined,
    };
  } else if (workspace.status === "trial_expired") {
    banner = {
      tone: "warning",
      message:
        "Your free trial period has concluded. Please coordinate with our team via email to settle your invoice and convert to a paid subscription.",
      cta: invoices.length > 0 ? "View Invoices" : undefined,
    };
  } else if (
    subscription.status === "trialing" &&
    typeof subscription.daysRemaining === "number" &&
    subscription.daysRemaining <= 7
  ) {
    banner = {
      tone: "info",
      message: `Your ${subscription.planName} free trial ends in ${subscription.daysRemaining} day(s) (${formatShortDate(subscription.trialEndsAt)}).`,
      cta: invoices.length > 0 ? "View Invoices" : undefined,
    };
  } else if (storagePct >= 85) {
    banner = {
      tone: storagePct >= 100 ? "danger" : "warning",
      message: `Storage usage is at ${storagePct}% (${formatStorageBytes(storageUsedBytes)} of ${formatStorageBytes(workspace.storageQuotaBytes)}). Contact our team to expand capacity.`,
    };
  }

  return (
    <div className="flex flex-col">
      {banner && (
        <SubscriptionBanner
          tone={banner.tone}
          message={banner.message}
          actionLabel={banner.cta}
          onActionClick={banner.cta ? () => setTab("billing") : undefined}
        />
      )}

      <section className="xt-page-canvas min-h-[calc(100vh-8rem)] py-8">
        <div className="xt-page-container space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href="/pricing"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--xt-brand)] hover:text-[var(--xt-brand-hover)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to plans &amp; pricing
            </Link>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleRefreshAll}
              disabled={overviewQuery.isFetching}
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", overviewQuery.isFetching && "animate-spin")}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </div>

          <PageHeader
            eyebrow={
              workspace.orgType === "individual"
                ? "Individual Account Console"
                : `Customer Console · ${myRole.replace(/_/g, " ")}`
            }
            title={workspace.organizationName}
            subtitle={`Plan: ${subscription.planName} · Billing: ${subscription.billingCycle} · Region: ${workspace.countryCode}`}
            actions={
              <div className="flex flex-wrap items-center gap-2.5">
                {data.availableWorkspaces.length > 1 && (
                  <Select
                    value={workspace.id}
                    onValueChange={(id) => setActiveWorkspaceId(id)}
                  >
                    <SelectTrigger className="w-56">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {data.availableWorkspaces.map((w) => (
                        <SelectItem key={w.workspaceId} value={w.workspaceId}>
                          {w.organizationName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                {canLaunch && safeLaunchUrl && (
                  <Button asChild>
                    <a
                      href={safeLaunchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open XecTec Workspace
                      <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    </a>
                  </Button>
                )}
              </div>
            }
          />

          <Tabs
            value={tab}
            onValueChange={(v) =>
              setTab(v as "overview" | "billing" | "team" | "settings")
            }
          >
            <TabsList>
              <TabsTrigger value="overview">Overview &amp; Subscription</TabsTrigger>
              <TabsTrigger value="billing">
                Invoices &amp; Status ({invoices.length})
              </TabsTrigger>
              {workspace.orgType !== "individual" && (
                <TabsTrigger value="team">
                  Team &amp; Seats ({workspace.activeSeats}/{workspace.seatLimit})
                </TabsTrigger>
              )}
              <TabsTrigger value="settings">
                {workspace.orgType === "individual"
                  ? "Profile & Access"
                  : "Organization & Access"}
              </TabsTrigger>
            </TabsList>

            {/* TAB 1: OVERVIEW & SUBSCRIPTION */}
            <TabsContent value="overview" className="space-y-6">
              <KpiStrip>
                <KpiCard
                  label="Subscription Plan"
                  value={subscription.planName}
                  helper={`Status: ${subscription.status.replace(/_/g, " ")}`}
                  icon={<Layers className="h-4 w-4" />}
                  tone={
                    workspace.status === "active"
                      ? "success"
                      : workspace.status === "suspended"
                        ? "danger"
                        : workspace.status === "trial_expired"
                          ? "warning"
                          : "brand"
                  }
                />
                <KpiCard
                  label={
                    subscription.status === "trialing" ||
                    subscription.status === "trial_expired"
                      ? "Free Trial Ends"
                      : "Current Period End"
                  }
                  value={
                    subscription.status === "trial_expired"
                      ? "Ended"
                      : typeof subscription.daysRemaining === "number"
                        ? `${subscription.daysRemaining}d left`
                        : "Active"
                  }
                  helper={
                    subscription.trialEndsAt
                      ? formatShortDate(subscription.trialEndsAt)
                      : formatShortDate(subscription.periodEndAt)
                  }
                  icon={<CalendarClock className="h-4 w-4" />}
                  tone={
                    subscription.status === "trial_expired" ||
                    (typeof subscription.daysRemaining === "number" &&
                      subscription.daysRemaining <= 7)
                      ? "warning"
                      : "default"
                  }
                />
                <KpiCard
                  label="Active Seats"
                  value={`${workspace.activeSeats} / ${workspace.seatLimit}`}
                  helper={`${seatPct}% seat utilization`}
                  icon={<Users className="h-4 w-4" />}
                  tone={seatPct >= 90 ? "warning" : "default"}
                  onClick={
                    workspace.orgType !== "individual"
                      ? () => setTab("team")
                      : undefined
                  }
                />
                <KpiCard
                  label="Storage Consumed"
                  value={formatStorageBytes(storageUsedBytes)}
                  helper={`of ${formatStorageBytes(workspace.storageQuotaBytes)} quota`}
                  icon={<HardDrive className="h-4 w-4" />}
                  tone={
                    storagePct >= 100
                      ? "danger"
                      : storagePct >= 85
                        ? "warning"
                        : "default"
                  }
                />
              </KpiStrip>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <Card className="lg:col-span-7" accentStrip>
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <CardTitle>Live Quota &amp; Workspace Access</CardTitle>
                      <StatusBadge status={workspace.status} />
                    </div>
                    <CardDescription>
                      Storage and active-user telemetry synced periodically from your assigned App Workspace node.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-5">
                    <UsageMeter
                      label="Document Storage"
                      usedLabel={formatStorageBytes(storageUsedBytes)}
                      limitLabel={formatStorageBytes(workspace.storageQuotaBytes)}
                      percent={storagePct}
                    />
                    <UsageMeter
                      label="Licensed Seats"
                      usedLabel={`${workspace.activeSeats} active`}
                      limitLabel={`${workspace.seatLimit} seats`}
                      percent={seatPct}
                    />

                    <div className="xt-surface-muted flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
                      <div className="space-y-0.5">
                        <div className="xt-label-micro">Assigned App Workspace URL</div>
                        <div className="flex items-center gap-2 font-mono text-xs font-semibold text-[var(--xt-ink)]">
                          <Server className="h-3.5 w-3.5 text-[var(--xt-brand)]" />
                          <span>{workspace.launchUrl ?? "Pending assignment"}</span>
                        </div>
                      </div>
                      {workspace.launchUrl && <CopyChip value={workspace.launchUrl} />}
                    </div>

                    {usage && (
                      <div className="grid grid-cols-3 gap-3 border-t border-[var(--xt-border)] pt-4 text-xs">
                        <div>
                          <div className="xt-label-micro">Documents</div>
                          <div className="mt-0.5 font-mono font-semibold text-[var(--xt-ink)] tabular-nums">
                            {usage.fileCount.toLocaleString()}
                          </div>
                        </div>
                        <div>
                          <div className="xt-label-micro">OCR Pages (Mo)</div>
                          <div className="mt-0.5 font-mono font-semibold text-[var(--xt-ink)] tabular-nums">
                            {usage.ocrPagesMonth.toLocaleString()}
                          </div>
                        </div>
                        <div>
                          <div className="xt-label-micro">AI Doc Queries</div>
                          <div className="mt-0.5 font-mono font-semibold text-[var(--xt-ink)] tabular-nums">
                            {usage.aiQueriesMonth.toLocaleString()}
                          </div>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card className="lg:col-span-5" accentStrip>
                  <CardHeader>
                    <CardTitle>Entitled Capabilities</CardTitle>
                    <CardDescription>
                      Enforced locally by your App Workspace via signed Ed25519 capability tokens.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <ul className="divide-y divide-[var(--xt-border)] text-xs">
                      {Object.entries(FEATURE_LABELS).map(([key, label]) => {
                        const enabled = Boolean(subscription.features[key]);
                        return (
                          <li
                            key={key}
                            className="flex items-center justify-between gap-2 py-2.5"
                          >
                            <span
                              className={
                                enabled
                                  ? "font-medium text-[var(--xt-ink)]"
                                  : "text-[var(--xt-ink-muted)]"
                              }
                            >
                              {label}
                            </span>
                            {enabled ? (
                              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--xt-success-soft)] text-[var(--xt-success)]">
                                <Check className="h-3.5 w-3.5 stroke-[2.75]" />
                              </span>
                            ) : (
                              <Minus className="h-4 w-4 text-[var(--xt-ink-muted)]" />
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            {/* TAB 2: READ-ONLY INVOICES & STATUS */}
            <TabsContent value="billing">
              <BillingPanel workspaceId={workspace.id} invoices={invoices} />
            </TabsContent>

            {/* TAB 3: TEAM & SEATS */}
            {workspace.orgType !== "individual" && (
              <TabsContent value="team">
                <TeamPanel workspaceId={workspace.id} canManageTeam={canManage} />
              </TabsContent>
            )}

            {/* TAB 4: ORGANIZATION & ACCESS */}
            <TabsContent value="settings" className="space-y-5">
              <Card accentStrip>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-[var(--xt-brand)]" />
                    Account Profile &amp; Access
                  </CardTitle>
                  <CardDescription>
                    Registered contact details, tax profile, and regional App Workspace routing.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 text-xs">
                  <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <div className="xt-surface-muted p-3.5">
                      <dt className="xt-label-micro">Account Name</dt>
                      <dd className="mt-1 font-semibold text-[var(--xt-ink)]">
                        {workspace.organizationName}
                      </dd>
                    </div>
                    <div className="xt-surface-muted p-3.5">
                      <dt className="xt-label-micro">Workspace UUID</dt>
                      <dd className="mt-1">
                        <CopyChip
                          value={workspace.id}
                          label={workspace.id.slice(0, 18) + "..."}
                        />
                      </dd>
                    </div>
                    <div className="xt-surface-muted p-3.5">
                      <dt className="xt-label-micro">Contact Phone</dt>
                      <dd className="mt-1 font-mono text-[var(--xt-ink)]">
                        {workspace.contactPhone || "Not provided"}{" "}
                        {workspace.phoneVerified && (
                          <Badge variant="success" className="ml-1">
                            Verified
                          </Badge>
                        )}
                      </dd>
                    </div>
                    <div className="xt-surface-muted p-3.5">
                      <dt className="xt-label-micro">Country / Region</dt>
                      <dd className="mt-1 font-mono font-semibold text-[var(--xt-ink)]">
                        {workspace.countryCode}
                      </dd>
                    </div>
                    <div className="xt-surface-muted p-3.5">
                      <dt className="xt-label-micro">Tax ID / VAT / GSTIN</dt>
                      <dd className="mt-1 font-mono text-[var(--xt-ink)]">
                        {workspace.taxId || "Not provided"}
                      </dd>
                    </div>
                    <div className="xt-surface-muted p-3.5">
                      <dt className="xt-label-micro">App Node Code</dt>
                      <dd className="mt-1 font-mono text-[var(--xt-ink)]">
                        {workspace.appNodeCode || "Pending assignment"}
                      </dd>
                    </div>
                  </dl>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>
      </section>
    </div>
  );
}
