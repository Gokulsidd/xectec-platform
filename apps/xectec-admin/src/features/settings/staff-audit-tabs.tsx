"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Lock, RefreshCw, UserPlus } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  CopyChip,
  DataTableFrame,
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
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  ValidationSummaryBanner,
  toast,
} from "@xectec/ui";
import { isSuperAdmin, type AdminRole } from "@/config/route-manifest";
import { getAdminErrorMessage } from "@/lib/admin-error";
import { formatDateTime } from "@/lib/format";
import { adminQueryKeys } from "@/lib/query-keys";
import { adminApi } from "@/services/domains/admin.api";
import { useAdminAuthStore } from "@/store/admin-auth-store";

const ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: "Super Admin",
  ops_admin: "Ops Admin",
  finance_admin: "Finance Admin",
  support_readonly: "Support (Read-only)",
};

export function StaffRbacTab() {
  const queryClient = useQueryClient();
  const admin = useAdminAuthStore((s) => s.admin);
  const superAdmin = isSuperAdmin(admin?.role);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [role, setRole] = React.useState<AdminRole>("ops_admin");
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const staffQuery = useQuery({
    queryKey: adminQueryKeys.staff,
    queryFn: () => adminApi.listStaff(),
    enabled: superAdmin,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      adminApi.createStaff({
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        password,
        role,
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: adminQueryKeys.staff });
      toast.success(`Staff account created for ${created.email} (${ROLE_LABELS[created.role]}).`);
      setCreateOpen(false);
      setFullName("");
      setEmail("");
      setPassword("");
      setRole("ops_admin");
      setErrors({});
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  if (!superAdmin) {
    return (
      <Alert variant="info">
        <Lock className="h-4 w-4" aria-hidden="true" />
        <AlertTitle>Super Admin Required</AlertTitle>
        <AlertDescription>
          Viewing and provisioning XecTec internal admin staff accounts is restricted to Super Admin operators.
        </AlertDescription>
      </Alert>
    );
  }

  function focusField(fieldId: string) {
    const el = document.getElementById(fieldId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.focus();
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (fullName.trim().length < 2) errs["staff-name"] = "Full name is required.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errs["staff-email"] = "Enter a valid staff email address.";
    }
    if (password.length < 10) {
      errs["staff-password"] = "Temporary password must be at least 10 characters.";
    }
    setErrors(errs);
    const firstKey = Object.keys(errs)[0];
    if (firstKey) {
      focusField(firstKey);
      return;
    }
    createMutation.mutate();
  }

  const staff = staffQuery.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-sm font-bold text-[var(--xt-ink)]">
            Internal Staff &amp; Role-Based Access Control
          </h2>
          <p className="text-xs text-[var(--xt-ink-secondary)]">
            Isolated from customer accounts (<code>xectec_admin</code> JWT audience). Maker-Checker rules enforce separate submitter and verifier identities on payment references.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void staffQuery.refetch()}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Staff Member
          </Button>
        </div>
      </div>

      <DataTableFrame
        isLoading={staffQuery.isLoading}
        error={staffQuery.isError ? getAdminErrorMessage(staffQuery.error) : null}
        onRetry={() => void staffQuery.refetch()}
        isEmpty={staff.length === 0}
        emptyTitle="No staff accounts found"
        skeletonColumns={5}
        skeletonRows={4}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Last Login</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {staff.map((member) => (
              <TableRow key={member.id}>
                <TableCell className="text-xs font-semibold text-[var(--xt-ink)]">
                  {member.fullName}
                </TableCell>
                <TableCell className="font-mono text-xs">{member.email}</TableCell>
                <TableCell>
                  <Badge variant={member.role === "super_admin" ? "brand" : "neutral"}>
                    {ROLE_LABELS[member.role] ?? member.role}
                  </Badge>
                </TableCell>
                <TableCell>
                  <StatusBadge status={member.isActive ? "active" : "suspended"} />
                  <p className="mt-1 text-[11px] text-[var(--xt-ink-secondary)]">
                    {member.isActive
                      ? "Active operator — Ops Console login enabled"
                      : "Account suspended — Ops Console access revoked"}
                  </p>
                </TableCell>
                <TableCell className="text-xs text-[var(--xt-ink-secondary)]">
                  {formatDateTime(member.lastLoginAt)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </DataTableFrame>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Create Internal Staff Account</DialogTitle>
            <DialogDescription>
              Provision a new RBAC-scoped operator for the XecTec Control Console.
            </DialogDescription>
          </DialogHeader>
          <form noValidate onSubmit={handleSubmit} className="space-y-4">
            <ValidationSummaryBanner
              errors={Object.entries(errors).map(([field, message]) => ({
                field,
                label: field.replace(/^staff-/, "").replace(/-/g, " "),
                message,
              }))}
              onSelectField={focusField}
            />
            <FormField label="Full Name" id="staff-name" required error={errors["staff-name"]}>
              <Input
                id="staff-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Somchai Prasert"
                aria-invalid={Boolean(errors["staff-name"])}
              />
            </FormField>
            <FormField label="Work Email" id="staff-email" required error={errors["staff-email"]}>
              <Input
                id="staff-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ops2@xectec.app"
                aria-invalid={Boolean(errors["staff-email"])}
              />
            </FormField>
            <FormField label="RBAC Role" id="staff-role" required>
              <Select value={role} onValueChange={(v) => setRole(v as AdminRole)}>
                <SelectTrigger id="staff-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ops_admin">Ops Admin (Workspaces, Nodes, Outbox)</SelectItem>
                  <SelectItem value="finance_admin">Finance Admin (Payments, Invoices)</SelectItem>
                  <SelectItem value="support_readonly">Support Read-Only (View Only)</SelectItem>
                  <SelectItem value="super_admin">Super Admin (Full Platform Control)</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            <FormField
              label="Initial Password"
              id="staff-password"
              required
              hint="Minimum 10 characters; hashed with Argon2id."
              error={errors["staff-password"]}
            >
              <Input
                id="staff-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={Boolean(errors["staff-password"])}
              />
            </FormField>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? "Creating..." : "Create Staff"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function AuditLogTab() {
  const [actionFilter, setActionFilter] = React.useState("");
  const [expandedId, setExpandedId] = React.useState<string | null>(null);

  const auditQuery = useQuery({
    queryKey: adminQueryKeys.auditLogs(actionFilter.trim() || undefined),
    queryFn: () => adminApi.listAuditLogs(actionFilter.trim() || undefined),
  });

  const logs = auditQuery.data?.items ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-sm font-bold text-[var(--xt-ink)]">
            Immutable Governance Audit Log
          </h2>
          <p className="text-xs text-[var(--xt-ink-secondary)]">
            Append-only log capturing every admin mutation, payment verification, entitlement override, and node reassignment with before/after JSON diffs.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void auditQuery.refetch()}
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Refresh
        </Button>
      </div>

      <DataTableFrame
        toolbar={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Input
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              placeholder="Filter by exact action (e.g. payment.verified, workspace.controlled)..."
              className="max-w-md"
              aria-label="Filter audit logs by action"
            />
            <span className="font-mono text-[11px] text-[var(--xt-ink-muted)] tabular-nums">
              Showing {logs.length} of {auditQuery.data?.total ?? 0} entries
            </span>
          </div>
        }
        isLoading={auditQuery.isLoading}
        error={auditQuery.isError ? getAdminErrorMessage(auditQuery.error) : null}
        onRetry={() => void auditQuery.refetch()}
        isEmpty={logs.length === 0}
        emptyTitle="No audit events found"
        emptyDescription="No governance records match this filter yet."
        onResetFilters={actionFilter ? () => setActionFilter("") : undefined}
        skeletonColumns={5}
        skeletonRows={6}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8" />
              <TableHead>Timestamp</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Actor / Target</TableHead>
              <TableHead>Reason</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {logs.map((item) => {
              const isExpanded = expandedId === item.id;
              const hasDiff = Boolean(item.beforeJson || item.afterJson);
              return (
                <React.Fragment key={item.id}>
                  <TableRow>
                    <TableCell>
                      {hasDiff && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedId(isExpanded ? null : item.id)
                          }
                          aria-label={
                            isExpanded ? "Collapse JSON diff" : "Expand JSON diff"
                          }
                          className="rounded p-1 text-[var(--xt-ink-muted)] hover:bg-[var(--xt-surface-subtle)] hover:text-[var(--xt-ink)]"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-[11.5px] text-[var(--xt-ink-secondary)]">
                      {formatDateTime(item.createdAt)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="neutral" className="font-mono text-[11px]">
                        {item.action}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="space-y-1">
                        <p className="text-xs text-[var(--xt-ink)]">
                          <span className="font-semibold">{item.actorType}</span>{" "}
                          <span className="font-mono text-[11px] text-[var(--xt-ink-muted)]">
                            {item.actorId.slice(0, 12)}
                          </span>
                        </p>
                        <div className="flex items-center gap-1.5 text-[11px] text-[var(--xt-ink-muted)]">
                          <span>{item.targetType}</span>
                          <CopyChip
                            value={item.targetId}
                            label={`${item.targetId.slice(0, 12)}...`}
                          />
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="max-w-sm text-xs text-[var(--xt-ink-secondary)]">
                      {item.reason || "—"}
                    </TableCell>
                  </TableRow>
                  {isExpanded && hasDiff && (
                    <TableRow className="bg-[var(--xt-surface-subtle)]/70">
                      <TableCell colSpan={5} className="p-4">
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          <div>
                            <p className="xt-label-micro mb-1">Before Snapshot</p>
                            <pre className="max-h-56 overflow-auto rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] bg-[var(--xt-surface)] p-2.5 font-mono text-[11px] text-[var(--xt-ink-secondary)]">
                              {item.beforeJson
                                ? JSON.stringify(item.beforeJson, null, 2)
                                : "null"}
                            </pre>
                          </div>
                          <div>
                            <p className="xt-label-micro mb-1">After Snapshot</p>
                            <pre className="max-h-56 overflow-auto rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] bg-[var(--xt-surface)] p-2.5 font-mono text-[11px] text-[var(--xt-ink)]">
                              {item.afterJson
                                ? JSON.stringify(item.afterJson, null, 2)
                                : "null"}
                            </pre>
                          </div>
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </React.Fragment>
              );
            })}
          </TableBody>
        </Table>
      </DataTableFrame>
    </div>
  );
}
