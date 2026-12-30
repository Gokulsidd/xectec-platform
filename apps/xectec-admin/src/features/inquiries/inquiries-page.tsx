"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRightCircle, RefreshCw } from "lucide-react";
import {
  AppNodeCapacitySelect,
  Badge,
  Button,
  DataTableFrame,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FilterToolbar,
  FormField,
  Input,
  Label,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusBadge,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  cn,
  toast,
} from "@xectec/ui";
import { canPerformOpsMutation } from "@/config/route-manifest";
import { getAdminErrorMessage } from "@/lib/admin-error";
import { formatShortDate } from "@/lib/format";
import { adminQueryKeys } from "@/lib/query-keys";
import { adminApi, type SalesInquiry } from "@/services/domains/admin.api";
import { useAdminAuthStore } from "@/store/admin-auth-store";

const INQUIRY_FILTERS = [
  { value: "all", label: "All" },
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "converted", label: "Converted" },
  { value: "closed", label: "Closed" },
];

const INQUIRY_STATUS_REASON: Record<string, string> = {
  new: "Submitted via portal — waiting for Sales outreach & quote",
  contacted: "Sales contacted institution — finalizing custom contract",
  converted: "Converted into Workspace & Invoice — track in Workspaces/Invoices",
  closed: "Closed without workspace conversion",
};

export function InquiriesPageView() {
  const queryClient = useQueryClient();
  const admin = useAdminAuthStore((s) => s.admin);
  const canOps = canPerformOpsMutation(admin?.role);

  const [statusFilter, setStatusFilter] = React.useState("all");
  const [converting, setConverting] = React.useState<SalesInquiry | null>(null);
  const [planCode, setPlanCode] = React.useState("gold");
  const [billingCycle, setBillingCycle] = React.useState("yearly");
  const [seatCount, setSeatCount] = React.useState("25");
  const [customSubtotalMajor, setCustomSubtotalMajor] = React.useState("");
  const [appNodeId, setAppNodeId] = React.useState("");
  const [activateImmediately, setActivateImmediately] = React.useState(false);
  const [note, setNote] = React.useState("");

  const inquiriesQuery = useQuery({
    queryKey: adminQueryKeys.inquiries(statusFilter),
    queryFn: () => adminApi.listInquiries(statusFilter),
  });

  const nodesQuery = useQuery({
    queryKey: adminQueryKeys.appNodes,
    queryFn: () => adminApi.listAppNodes(),
    staleTime: 30_000,
  });

  React.useEffect(() => {
    if (converting) {
      setPlanCode(converting.planCode || "gold");
      setBillingCycle(converting.billingCycle || "yearly");
      setSeatCount(String(Math.max(5, converting.estimatedUsers)));
      setCustomSubtotalMajor("");
      setAppNodeId("");
      setActivateImmediately(false);
      setNote("");
    }
  }, [converting]);

  const convertMutation = useMutation({
    mutationFn: () => {
      if (!converting) throw new Error("No inquiry selected.");
      const customNum = Number.parseFloat(customSubtotalMajor);
      return adminApi.convertInquiry(converting.id, {
        planCode,
        billingCycle,
        currencyCode: converting.currencyCode,
        seatCount: Number.parseInt(seatCount, 10) || 10,
        appNodeId: appNodeId || undefined,
        customSubtotalMinor:
          !Number.isNaN(customNum) && customNum > 0
            ? Math.round(customNum * 100)
            : undefined,
        activateImmediately,
        note: note.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      setConverting(null);
      toast.success(
        `Converted to workspace! Invoice ${res.invoice?.invoiceNumber ?? ""} issued.`
      );
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const list = inquiriesQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Enterprise Sales Intake"
        title="Gold Institutional Inquiries"
        subtitle="Convert inbound school & enterprise requests into provisioned workspaces and custom multi-year invoices in one click."
        actions={
          <div className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link href="/">
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Action Queue
              </Link>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void inquiriesQuery.refetch();
                void nodesQuery.refetch();
              }}
              disabled={inquiriesQuery.isFetching}
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", inquiriesQuery.isFetching && "animate-spin")}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </div>
        }
      />

      <DataTableFrame
        isLoading={inquiriesQuery.isLoading}
        error={inquiriesQuery.isError ? getAdminErrorMessage(inquiriesQuery.error) : null}
        onRetry={() => void inquiriesQuery.refetch()}
        isEmpty={list.length === 0}
        emptyTitle="No sales inquiries"
        emptyDescription="New Gold Enterprise requests submitted on xectec-portal/contact-sales appear here."
        onResetFilters={() => setStatusFilter("all")}
        toolbar={
          <FilterToolbar
            filters={INQUIRY_FILTERS}
            activeFilter={statusFilter}
            onFilterChange={setStatusFilter}
          />
        }
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Institution</TableHead>
              <TableHead>Contact</TableHead>
              <TableHead>Sizing</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Submitted</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((inq) => (
              <TableRow key={inq.id}>
                <TableCell>
                  <div className="font-semibold text-[var(--xt-ink)]">
                    {inq.organizationName}
                  </div>
                  {inq.notes && (
                    <div className="mt-0.5 max-w-xs truncate text-xs text-[var(--xt-ink-muted)]">
                      {inq.notes}
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  <div className="text-xs font-medium text-[var(--xt-ink)]">
                    {inq.fullName}
                  </div>
                  <div className="font-mono text-[11px] text-[var(--xt-ink-muted)]">
                    {inq.workEmail}
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="info" className="capitalize">
                      {inq.planCode}
                    </Badge>
                    <span className="font-mono text-xs tabular-nums">
                      {inq.estimatedUsers} seats · {inq.currencyCode}
                    </span>
                  </div>
                </TableCell>
                <TableCell className="max-w-[240px]">
                  <StatusBadge status={inq.status} />
                  <p className="mt-1 text-[11px] leading-snug text-[var(--xt-ink-secondary)]">
                    {INQUIRY_STATUS_REASON[inq.status] ?? `Status: ${inq.status}`}
                  </p>
                </TableCell>
                <TableCell className="font-mono text-xs text-[var(--xt-ink-secondary)]">
                  {formatShortDate(inq.createdAt)}
                </TableCell>
                <TableCell className="text-right">
                  {canOps && !inq.convertedWorkspaceId ? (
                    <Button size="sm" onClick={() => setConverting(inq)}>
                      <ArrowRightCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Convert
                    </Button>
                  ) : (
                    <span className="text-xs text-[var(--xt-ink-muted)]">
                      {inq.convertedWorkspaceId ? "Converted" : "View-only"}
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </DataTableFrame>

      {/* 1-Click Convert Dialog */}
      <Dialog open={Boolean(converting)} onOpenChange={(o) => !o && setConverting(null)}>
        <DialogContent className="max-w-lg">
          {converting && (
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                convertMutation.mutate();
              }}
              className="space-y-4"
            >
              <DialogHeader>
                <DialogTitle>Convert {converting.organizationName}</DialogTitle>
                <DialogDescription>
                  Creates the tenant workspace, subscription, and custom invoice for{" "}
                  <strong className="font-mono">{converting.workEmail}</strong>.
                </DialogDescription>
              </DialogHeader>

              <div className="grid grid-cols-3 gap-3">
                <FormField id="cv-plan" label="Plan">
                  <Select value={planCode} onValueChange={setPlanCode}>
                    <SelectTrigger id="cv-plan">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="bronze">Bronze</SelectItem>
                      <SelectItem value="silver">Silver</SelectItem>
                      <SelectItem value="gold">Gold</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>

                <FormField id="cv-cycle" label="Cycle">
                  <Select value={billingCycle} onValueChange={setBillingCycle}>
                    <SelectTrigger id="cv-cycle">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="yearly">Yearly</SelectItem>
                      <SelectItem value="monthly">Monthly</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>

                <FormField id="cv-seats" label="Seats">
                  <Input
                    id="cv-seats"
                    type="number"
                    min={5}
                    className="font-mono"
                    value={seatCount}
                    onChange={(e) => setSeatCount(e.target.value)}
                  />
                </FormField>
              </div>

              <FormField
                id="cv-node"
                label="Assign Regional App Node (app1 / app2)"
              >
                <AppNodeCapacitySelect
                  nodes={nodesQuery.data ?? []}
                  value={appNodeId || undefined}
                  onValueChange={setAppNodeId}
                />
              </FormField>

              <FormField
                id="cv-custom"
                label={`Custom Negotiated Subtotal (${converting.currencyCode})`}
                hint="Leave empty to use standard DB catalog pricing."
              >
                <Input
                  id="cv-custom"
                  type="number"
                  step="0.01"
                  placeholder="Optional custom enterprise contract amount"
                  className="font-mono"
                  value={customSubtotalMajor}
                  onChange={(e) => setCustomSubtotalMajor(e.target.value)}
                />
              </FormField>

              <div className="flex items-center justify-between rounded-md border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-3">
                <div>
                  <Label htmlFor="cv-act">Activate Workspace Immediately</Label>
                  <p className="text-xs text-[var(--xt-ink-muted)]">
                    Enable if a signed Corporate PO is already approved (marks invoice Paid).
                  </p>
                </div>
                <Switch
                  id="cv-act"
                  checked={activateImmediately}
                  onCheckedChange={setActivateImmediately}
                />
              </div>

              <FormField id="cv-note" label="Contract / PO Note">
                <Textarea
                  id="cv-note"
                  placeholder="5-year institutional agreement PO #..."
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </FormField>

              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setConverting(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={convertMutation.isPending}>
                  {convertMutation.isPending
                    ? "Converting..."
                    : "Create Workspace & Issue Invoice"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
