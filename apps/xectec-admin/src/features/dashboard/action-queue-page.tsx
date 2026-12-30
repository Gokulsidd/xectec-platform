"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CreditCard,
  HardDrive,
  PhoneCall,
  RefreshCw,
  Send,
  Terminal,
  Users,
} from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  KpiCard,
  KpiStrip,
  PageHeader,
  Skeleton,
  toast,
} from "@xectec/ui";
import { canPerformOpsMutation } from "@/config/route-manifest";
import { getAdminErrorMessage } from "@/lib/admin-error";
import { adminQueryKeys } from "@/lib/query-keys";
import { adminApi } from "@/services/domains/admin.api";
import { useAdminAuthStore } from "@/store/admin-auth-store";

export function ActionQueueDashboard() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const admin = useAdminAuthStore((s) => s.admin);
  const canOps = canPerformOpsMutation(admin?.role);

  const overviewQuery = useQuery({
    queryKey: adminQueryKeys.overview,
    queryFn: () => adminApi.getOverview(),
  });

  const sweepMutation = useMutation({
    mutationFn: () => adminApi.runLifecycleSweep(),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(
        `Lifecycle sweep complete: ${res.trialsToGrace} trial(s) flagged expired, ${res.expiredOverridesRecomputed} override(s) expired.`
      );
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const relayMutation = useMutation({
    mutationFn: () => adminApi.relayOutboxNow(),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(
        `Outbox flushed: ${res.delivered} delivered, ${res.failed} failed, ${res.deadLetter} dead-letter.`
      );
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const ov = overviewQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Operational Cockpit"
        title="Action Queue & Onboarding Health"
        subtitle="Track queued customer registrations awaiting verification calls, expired trials needing follow-up, pending manual invoices, and App Node sync status."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => router.push("/activity")}
            >
              <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
              Live API Activity
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void overviewQuery.refetch()}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </Button>
          </div>
        }
      />

      {overviewQuery.isError ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <AlertTriangle
              className="h-8 w-8 text-[var(--xt-danger)]"
              aria-hidden="true"
            />
            <p className="mt-3 font-heading text-sm font-bold text-[var(--xt-ink)]">
              Unable to load operational overview
            </p>
            <p className="mt-1 max-w-md text-xs text-[var(--xt-ink-secondary)]">
              {getAdminErrorMessage(overviewQuery.error)}
            </p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-4"
              onClick={() => void overviewQuery.refetch()}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </Button>
          </CardContent>
        </Card>
      ) : overviewQuery.isLoading || !ov ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      ) : (
        <>
          <div className="space-y-3">
            <h2 className="xt-label-micro">Needs Attention Now</h2>
            <KpiStrip>
              <KpiCard
                label="Queued Registrations"
                value={ov.queuedRegistrations}
                helper="Call, verify & start free trial"
                icon={<PhoneCall className="h-4 w-4" />}
                tone={ov.queuedRegistrations > 0 ? "brand" : "success"}
                onClick={() => router.push("/customers?status=queued_registration")}
              />
              <KpiCard
                label="Trial Expired"
                value={ov.trialExpiredWorkspaces}
                helper="Flagged for manual follow-up"
                icon={<CalendarClock className="h-4 w-4" />}
                tone={ov.trialExpiredWorkspaces > 0 ? "warning" : "default"}
                onClick={() => router.push("/customers?status=trial_expired")}
              />
              <KpiCard
                label="Pending Invoices"
                value={ov.pendingInvoices}
                helper="Check payment & mark Paid / Settled"
                icon={<CreditCard className="h-4 w-4" />}
                tone={ov.pendingInvoices > 0 ? "warning" : "success"}
                onClick={() => router.push("/payments?status=pending")}
              />
              <KpiCard
                label="Failed Outbox Syncs"
                value={ov.failedOutboxEvents}
                helper="App Node webhook delivery queue"
                icon={<AlertTriangle className="h-4 w-4" />}
                tone={ov.failedOutboxEvents > 0 ? "danger" : "success"}
                onClick={() => router.push("/settings?tab=outbox")}
              />
            </KpiStrip>
          </div>

          <div className="space-y-3">
            <h2 className="xt-label-micro">Customer &amp; Subscription Summary</h2>
            <KpiStrip>
              <KpiCard
                label="Active Paid"
                value={ov.activeWorkspaces}
                helper={`${ov.totalWorkspaces} total customers`}
                icon={<Building2 className="h-4 w-4" />}
                tone="success"
                onClick={() => router.push("/customers?status=active")}
              />
              <KpiCard
                label="Active Free Trials"
                value={ov.trialingWorkspaces}
                helper={`${ov.expiringIn14Days} ending within 14d`}
                icon={<CalendarClock className="h-4 w-4" />}
                tone="brand"
                onClick={() => router.push("/customers?status=trialing")}
              />
              <KpiCard
                label="High Storage (>=85%)"
                value={ov.highStorageWorkspaces}
                helper="Customers nearing storage quota"
                icon={<HardDrive className="h-4 w-4" />}
                tone={ov.highStorageWorkspaces > 0 ? "warning" : "default"}
                onClick={() => router.push("/customers")}
              />
              <KpiCard
                label="Total Licensed Seats"
                value={ov.totalLicensedSeats.toLocaleString()}
                helper="Across all provisioned customers"
                icon={<Users className="h-4 w-4" />}
                onClick={() => router.push("/customers")}
              />
            </KpiStrip>
          </div>

          {canOps && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Card accentStrip>
                <CardHeader>
                  <CardTitle>Trial &amp; Override Lifecycle Sweep</CardTitle>
                  <CardDescription>
                    Flags elapsed free trials as Trial Expired (without auto-lockout) and revokes expired temporary overrides.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button
                    variant="secondary"
                    disabled={sweepMutation.isPending}
                    onClick={() => sweepMutation.mutate()}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    {sweepMutation.isPending
                      ? "Running sweep..."
                      : "Run Lifecycle Sweep Now"}
                  </Button>
                </CardContent>
              </Card>

              <Card accentStrip>
                <CardHeader>
                  <CardTitle>App Workspace Outbox Relay</CardTitle>
                  <CardDescription>
                    Pushes pending signed HMAC events (provisions, Ed25519 entitlement updates, user syncs) to regional App Nodes.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button
                    variant="secondary"
                    disabled={relayMutation.isPending}
                    onClick={() => relayMutation.mutate()}
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    {relayMutation.isPending ? "Relaying..." : "Flush Outbox Now"}
                  </Button>
                </CardContent>
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}
