"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ExternalLink,
  LogOut,
  RefreshCw,
  Server,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
  StatusBadge,
  SubscriptionBanner,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  XecTecLogo,
  toast,
} from "@xectec/ui";
import { safeExternalUrl } from "@/lib/format";
import { MsLoginPanel } from "@/features/auth/ms-login-panel";
import { GateTesterPanel } from "@/features/gates/gate-tester-panel";
import { BridgeInspectorPanel } from "@/features/inspector/bridge-inspector-panel";
import { EmbeddedSettingsPanel } from "@/features/settings/embedded-settings-panel";
import type { SessionApiResponse } from "@/features/types";

export function WorkspaceShell() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = React.useState("gates");
  const [signingOut, setSigningOut] = React.useState(false);

  const sessionQuery = useQuery({
    queryKey: ["workspace", "session"],
    queryFn: async (): Promise<SessionApiResponse> => {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as SessionApiResponse;
    },
    // Poll every 3s while authenticated so Admin Suspend / Entitlement pushes reflect immediately
    refetchInterval: (query) =>
      query.state.data?.authenticated ? 3000 : false,
  });

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/session", { method: "DELETE" });
      queryClient.clear();
      toast.success("Signed out of App Workspace.");
      void sessionQuery.refetch();
    } finally {
      setSigningOut(false);
    }
  }

  const data = sessionQuery.data;
  const node = data?.node;
  const session = data?.session;
  const tenant = data?.tenant;
  const usage = data?.usage;
  const isRevoked =
    Boolean(data?.revocation?.userRevoked) ||
    Boolean(data?.revocation?.workspaceRevoked) ||
    tenant?.status === "suspended";

  const safePeer = safeExternalUrl(node?.peerNodeUrl);
  const safePortal = safeExternalUrl(node?.portalUrl);
  const safeBilling = safeExternalUrl(node ? `${node.portalUrl}/billing` : null);

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top App Workspace Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--xt-border)] bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <XecTecLogo />
              <span className="hidden text-xs font-medium text-[var(--xt-ink-muted)] sm:inline">
                App Workspace POC
              </span>
            </div>
            {node && (
              <Badge
                variant={node.nodeCode === "th-app-02" ? "info" : "brand"}
                className="font-mono"
              >
                <Server className="mr-1 h-3 w-3" aria-hidden="true" />
                {node.nodeLabel} ({node.nodeCode})
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {safePeer && (
              <Button asChild variant="ghost" size="sm">
                <a href={safePeer}>
                  Switch Node ({safePeer.replace(/^https?:\/\//, "")})
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </Button>
            )}
            {safePortal && (
              <Button asChild variant="ghost" size="sm">
                <a href={safePortal} target="_blank" rel="noopener noreferrer">
                  Customer Portal
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </Button>
            )}
            {session && (
              <div className="flex items-center gap-2 border-l border-[var(--xt-border)] pl-2.5">
                <div className="hidden text-right sm:block">
                  <p className="text-xs font-semibold leading-tight text-[var(--xt-ink)]">
                    {session.fullName}
                  </p>
                  <p className="font-mono text-[10.5px] text-[var(--xt-ink-muted)]">
                    {session.email}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={signingOut}
                  onClick={() => void handleSignOut()}
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign out
                </Button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Live Subscription State Banner */}
      {session && tenant && tenant.status !== "active" && (
        <SubscriptionBanner
          tone={
            tenant.status === "suspended"
              ? "danger"
              : tenant.status === "grace_read_only" || tenant.status === "past_due"
                ? "warning"
                : "info"
          }
          message={
            tenant.status === "suspended"
              ? `Workspace '${tenant.organizationName}' is SUSPENDED. All document and AI endpoints return HTTP 403 immediately.`
              : tenant.status === "grace_read_only"
                ? `Workspace '${tenant.organizationName}' is in READ-ONLY GRACE mode. Downloads work, while uploads return HTTP 402 Payment Required.`
                : tenant.status === "trialing"
                  ? `Free Trial active for '${tenant.organizationName}' (${tenant.planCode.toUpperCase()} v${tenant.snapshotVersion}). Upgrade anytime in Settings -> Team & Subscription.`
                  : `Workspace status: ${tenant.status}.`
          }
          actionLabel={safeBilling ? "Open Billing Recovery" : undefined}
          actionHref={safeBilling ?? undefined}
        />
      )}

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        {sessionQuery.isLoading || !data || !node ? (
          <div className="space-y-4">
            <Skeleton className="h-14 w-80" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : !data.authenticated || !session ? (
          <div className="space-y-6">
            <MsLoginPanel
              node={node}
              onAuthenticated={() => {
                void sessionQuery.refetch();
              }}
            />
            {/* Allow inspecting inbound webhooks even before login */}
            <div className="mx-auto max-w-5xl pt-2">
              <BridgeInspectorPanel sessionData={data} />
            </div>
          </div>
        ) : isRevoked ? (
          <div className="mx-auto max-w-2xl space-y-5">
            <Card accentStrip>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base text-[var(--xt-danger)]">
                  <ShieldAlert className="h-5 w-5" aria-hidden="true" />
                  {data.revocation?.userRevoked
                    ? "Immediate User Access Revocation Active"
                    : "Workspace Suspended — Immediate Lockout Active"}
                </CardTitle>
                <CardDescription>
                  Delivered in real time via Control Plane Outbox HMAC webhook (
                  <code className="font-mono text-[11px]">/cp-bridge/v1/*</code>). All API gates now reject requests with HTTP 403.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-3">
                {safeBilling && (
                  <Button asChild>
                    <a href={safeBilling} target="_blank" rel="noopener noreferrer">
                      Restore Access via Billing Portal
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </Button>
                )}
                <Button
                  variant="secondary"
                  onClick={() => void sessionQuery.refetch()}
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Re-check Status
                </Button>
              </CardContent>
            </Card>
            <BridgeInspectorPanel sessionData={data} />
          </div>
        ) : (
          <div className="space-y-5">
            {/* Active Workspace Context Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--xt-radius-md)] border border-[var(--xt-border)] bg-white px-4 py-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-heading text-base font-bold text-[var(--xt-ink)]">
                  {tenant?.organizationName || session.organizationName}
                </h1>
                {tenant && <StatusBadge status={tenant.status} />}
                {tenant && (
                  <Badge variant="brand" className="font-mono">
                    {tenant.planCode.toUpperCase()} • Snapshot v{tenant.snapshotVersion}
                  </Badge>
                )}
                {data.jwtMeta?.verifiedOffline && (
                  <Badge variant="success">
                    <ShieldCheck className="mr-1 h-3 w-3" aria-hidden="true" />
                    Ed25519 Offline Verified
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-2 text-xs text-[var(--xt-ink-muted)]">
                <span className="font-mono">Role: {session.memberRole}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void sessionQuery.refetch()}
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  Refresh
                </Button>
              </div>
            </div>

            <Tabs value={activeTab} onValueChange={setActiveTab}>
              <TabsList className="flex flex-wrap">
                <TabsTrigger value="gates" className="gap-1.5">
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  4-Gate Enforcement Workbench
                </TabsTrigger>
                <TabsTrigger value="settings" className="gap-1.5">
                  <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                  Settings → Team &amp; Subscription
                </TabsTrigger>
                <TabsTrigger value="inspector" className="gap-1.5">
                  <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                  Live API &amp; Bridge Logs
                </TabsTrigger>
              </TabsList>

              <TabsContent value="gates">
                {tenant && usage ? (
                  <GateTesterPanel
                    tenant={tenant}
                    usage={usage}
                    portalUrl={node.portalUrl}
                    onRefreshSession={() => void sessionQuery.refetch()}
                  />
                ) : (
                  <Card>
                    <CardContent className="py-8 text-center text-xs text-[var(--xt-ink-muted)]">
                      Tenant entitlement cache is empty. Sign out and sign in again.
                    </CardContent>
                  </Card>
                )}
              </TabsContent>

              <TabsContent value="settings">
                <EmbeddedSettingsPanel session={session} portalUrl={node.portalUrl} />
              </TabsContent>

              <TabsContent value="inspector">
                <BridgeInspectorPanel sessionData={data} />
              </TabsContent>
            </Tabs>
          </div>
        )}
      </main>
    </div>
  );
}
