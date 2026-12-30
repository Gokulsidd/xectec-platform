"use client";

import * as React from "react";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  ExternalLink,
  KeyRound,
  Server,
  ShieldCheck,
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
  FormField,
  Input,
  StatusBadge,
  ValidationSummaryBanner,
  toast,
} from "@xectec/ui";
import { safeExternalUrl } from "@/lib/format";
import type { NodeMeta, ResolveApiResponse } from "@/features/types";

interface MsLoginPanelProps {
  node: NodeMeta;
  onAuthenticated: () => void;
}

export function MsLoginPanel({ node, onAuthenticated }: MsLoginPanelProps) {
  const [email, setEmail] = React.useState("");
  const [fullName, setFullName] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [decision, setDecision] = React.useState<ResolveApiResponse | null>(null);

  async function resolveLogin(workspaceId?: string) {
    const cleanEmail = email.trim().toLowerCase();
    const errs: Record<string, string> = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      errs["ms-email"] = "Enter the Microsoft account email registered in XecTec Portal.";
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      document.getElementById("ms-email")?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail,
          fullName: fullName.trim() || undefined,
          workspaceId,
        }),
      });
      const data = (await res.json()) as ResolveApiResponse;

      if (!res.ok) {
        toast.error(data.detail || `Login resolver returned HTTP ${res.status}.`);
        return;
      }

      if (data.allowed && !data.requiresWorkspaceSelection) {
        toast.success(
          `Signed in to ${data.organizationName || "workspace"} on ${node.nodeCode} (Ed25519 verified).`
        );
        setDecision(null);
        onAuthenticated();
        return;
      }

      setDecision(data);
    } catch {
      toast.error("Unable to contact Workspace auth resolver.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void resolveLogin();
  }

  const safeRedirect = safeExternalUrl(decision?.redirectUrl);
  const safeBilling = safeExternalUrl(decision?.billingUrl || `${node.portalUrl}/billing`);
  const safeSignup = safeExternalUrl(decision?.signupUrl || `${node.portalUrl}/signup`);

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Card accentStrip>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <KeyRound className="h-4 w-4 text-[var(--xt-brand)]" aria-hidden="true" />
                Sign in with Microsoft Account (/common)
              </CardTitle>
              <CardDescription className="mt-1">
                Authenticates work M365 and personal Microsoft accounts (@gmail.com / @hotmail.com), then calls Control Plane{" "}
                <code className="font-mono text-[11px]">POST /api/v1/dp/auth/resolve</code>{" "}
                (HMAC-signed) and verifies the returned Ed25519 capability JWT offline.
              </CardDescription>
            </div>
            <Badge variant="brand" className="font-mono">
              <Server className="mr-1 h-3 w-3" aria-hidden="true" />
              {node.nodeCode}
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <form noValidate onSubmit={handleSubmit} className="space-y-4">
            <ValidationSummaryBanner
              errors={Object.entries(errors).map(([field, message]) => ({
                field,
                label: "Microsoft Email",
                message,
              }))}
              onSelectField={(f) => document.getElementById(f)?.focus()}
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField
                id="ms-email"
                label="Microsoft Account Email"
                required
                hint="Use any email signed up via xectec-portal (:3000)."
                error={errors["ms-email"]}
              >
                <Input
                  id="ms-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="principal@school.ac.th or user@gmail.com"
                  aria-invalid={Boolean(errors["ms-email"])}
                />
              </FormField>

              <FormField
                id="ms-fullname"
                label="Display Name (optional)"
                hint="Passed along with ms_oid / ms_tid on first login."
              >
                <Input
                  id="ms-fullname"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Dr. Niran S."
                />
              </FormField>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-1.5 text-xs text-[var(--xt-ink-muted)]">
                <ShieldCheck className="h-4 w-4 text-[var(--xt-success)]" aria-hidden="true" />
                <span>App Node owns MSAL session; Control Plane owns Entitlements.</span>
              </div>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Resolving with Control Plane..." : "Continue with Microsoft"}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Multi-Workspace Picker */}
      {decision?.requiresWorkspaceSelection && decision.workspaces && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Building2 className="h-4 w-4 text-[var(--xt-brand)]" aria-hidden="true" />
              Select Organization Workspace
            </CardTitle>
            <CardDescription>
              Your Microsoft identity belongs to multiple XecTec workspaces. Choose which organization to open on{" "}
              <code className="font-mono text-[11px]">{node.nodeCode}</code>.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {decision.workspaces.map((ws) => (
              <div
                key={ws.workspaceId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-heading text-sm font-bold text-[var(--xt-ink)]">
                      {ws.organizationName}
                    </span>
                    <StatusBadge status={ws.status} />
                    <Badge variant="neutral">{ws.role}</Badge>
                  </div>
                  <p className="font-mono text-[11px] text-[var(--xt-ink-muted)]">
                    {ws.launchUrl || "Unassigned node"}
                  </p>
                </div>
                <Button
                  size="sm"
                  disabled={submitting}
                  onClick={() => void resolveLogin(ws.workspaceId)}
                >
                  Open Workspace
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* WRONG_NODE Graceful Redirect */}
      {decision && !decision.allowed && decision.reason === "WRONG_NODE" && (
        <Alert variant="warning">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Wrong Regional App Node (WRONG_NODE)</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>
              <strong>{decision.organizationName || "Your organization"}</strong> is hosted on{" "}
              <code className="font-mono font-semibold">
                {decision.assignedNodeCode || "another node"}
              </code>
              , not <code className="font-mono">{node.nodeCode}</code>. Control Plane returned the authoritative workspace URL:
            </p>
            <div className="rounded bg-white/80 px-3 py-2 font-mono text-xs text-[var(--xt-ink)]">
              redirectUrl: {decision.redirectUrl}
            </div>
            {safeRedirect && (
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm">
                  <a href={safeRedirect}>
                    Open Assigned Node ({decision.redirectUrl})
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </Button>
              </div>
            )}
          </AlertDescription>
        </Alert>
      )}

      {/* WORKSPACE_PENDING_PAYMENT / WORKSPACE_SUSPENDED / USER_SUSPENDED */}
      {decision &&
        !decision.allowed &&
        (decision.reason === "WORKSPACE_PENDING_PAYMENT" ||
          decision.reason === "WORKSPACE_SUSPENDED" ||
          decision.reason === "USER_SUSPENDED") && (
          <Alert
            variant={
              decision.reason === "WORKSPACE_PENDING_PAYMENT" ? "warning" : "danger"
            }
          >
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <AlertTitle>
              {decision.reason === "WORKSPACE_PENDING_PAYMENT"
                ? "Workspace Awaiting Invoice Settlement"
                : decision.reason === "WORKSPACE_SUSPENDED"
                  ? "Workspace Suspended"
                  : "User Account Suspended"}
            </AlertTitle>
            <AlertDescription className="space-y-3">
              <p>
                <strong>{decision.organizationName || "This workspace"}</strong> returned{" "}
                <code className="font-mono">{decision.reason}</code>. Even while App Workspace access is blocked, the Customer Portal billing recovery door remains open.
              </p>
              {safeBilling && (
                <Button asChild size="sm">
                  <a href={safeBilling} target="_blank" rel="noopener noreferrer">
                    Open Customer Billing Recovery
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </Button>
              )}
            </AlertDescription>
          </Alert>
        )}

      {/* NO_WORKSPACE */}
      {decision && !decision.allowed && decision.reason === "NO_WORKSPACE" && (
        <Alert variant="info">
          <Building2 className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>No Active XecTec Workspace Found</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>
              Control Plane returned <code className="font-mono">NO_WORKSPACE</code> for{" "}
              <strong>{email}</strong>. Register an organization on the Customer Portal or ask your org admin for an invite link.
            </p>
            {safeSignup && (
              <Button asChild size="sm">
                <a href={safeSignup} target="_blank" rel="noopener noreferrer">
                  Create Organization on Portal
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
