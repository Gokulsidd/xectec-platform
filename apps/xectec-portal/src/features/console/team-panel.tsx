"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, UserPlus } from "lucide-react";
import {
  Badge,
  Button,
  ConfirmActionDialog,
  CopyChip,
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
  UsageMeter,
  toast,
} from "@xectec/ui";
import { getErrorMessage } from "@/lib/api-error";
import { formatShortDate } from "@/lib/money-helpers";
import { portalQueryKeys } from "@/lib/query-keys";
import { portalApi, type WorkspaceMember } from "@/services/domains/portal.api";

interface TeamPanelProps {
  workspaceId: string;
  canManageTeam: boolean;
}

export function TeamPanel({ workspaceId, canManageTeam }: TeamPanelProps) {
  const queryClient = useQueryClient();
  const [search, setSearch] = React.useState("");
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteName, setInviteName] = React.useState("");
  const [inviteRole, setInviteRole] = React.useState<"org_admin" | "member">("member");
  const [latestJoinUrl, setLatestJoinUrl] = React.useState<string | null>(null);
  const [memberToRemove, setMemberToRemove] = React.useState<WorkspaceMember | null>(null);

  const membersQuery = useQuery({
    queryKey: portalQueryKeys.consoleMembers(workspaceId),
    queryFn: () => portalApi.getMembers(workspaceId),
  });

  const invalidateTeam = () => {
    void queryClient.invalidateQueries({ queryKey: portalQueryKeys.consoleMembers(workspaceId) });
    void queryClient.invalidateQueries({ queryKey: ["portal", "console", "overview"] });
  };

  const inviteMutation = useMutation({
    mutationFn: () =>
      portalApi.createInvite(
        {
          email: inviteEmail.trim(),
          fullName: inviteName.trim(),
          role: inviteRole,
        },
        workspaceId
      ),
    onSuccess: (res) => {
      invalidateTeam();
      setLatestJoinUrl(res.joinUrl ?? null);
      setInviteEmail("");
      setInviteName("");
      setInviteOpen(false);
      toast.success(`Invitation created for ${res.email}`);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const revokeInviteMutation = useMutation({
    mutationFn: (inviteId: string) => portalApi.revokeInvite(inviteId, workspaceId),
    onSuccess: () => {
      invalidateTeam();
      toast.success("Invitation revoked");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const updateMemberMutation = useMutation({
    mutationFn: ({ membershipId, role }: { membershipId: string; role: string }) =>
      portalApi.updateMember(membershipId, { role }, workspaceId),
    onSuccess: () => {
      invalidateTeam();
      toast.success("Role updated");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const removeMemberMutation = useMutation({
    mutationFn: (membershipId: string) => portalApi.removeMember(membershipId, workspaceId),
    onSuccess: () => {
      invalidateTeam();
      setMemberToRemove(null);
      toast.success("Member removed");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const data = membersQuery.data;
  const allocated = (data?.activeSeats ?? 0) + (data?.pendingInvites ?? 0);
  const limit = data?.seatLimit ?? 1;
  const seatPct = Math.round((allocated / Math.max(1, limit)) * 100);

  const filteredMembers = React.useMemo(() => {
    const list = data?.members ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (m) =>
        m.email.toLowerCase().includes(q) ||
        m.fullName.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q)
    );
  }, [data?.members, search]);

  const pendingInvites = (data?.invites ?? []).filter((i) => i.status === "pending");

  return (
    <div className="space-y-3">
      {/* Compact Seat Allocation Bar */}
      <div className="xt-console-panel flex flex-col gap-3 rounded-lg px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="max-w-md flex-1">
          <UsageMeter
            label="Seats allocated"
            usedLabel={`${allocated} used`}
            limitLabel={`${limit} max`}
            percent={seatPct}
          />
        </div>
        {canManageTeam && (
          <Button
            size="sm"
            className="h-8 shrink-0 self-start sm:self-auto"
            onClick={() => setInviteOpen(true)}
            disabled={allocated >= limit}
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            {allocated >= limit ? "Seat limit reached" : "Invite"}
          </Button>
        )}
      </div>

      {latestJoinUrl && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#b7dfb9] border-l-2 border-l-[#107c10] bg-[#edf7ed] px-3.5 py-2 text-[12px] text-[#0f5132]">
          <span>One-time invite link ready. Share it with your teammate.</span>
          <CopyChip value={latestJoinUrl} label="Copy link" />
        </div>
      )}

      {/* Active Members */}
      <DataTableFrame
        className="border-[#cfd8e3] shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        isLoading={membersQuery.isLoading}
        error={membersQuery.isError ? getErrorMessage(membersQuery.error) : null}
        onRetry={() => void membersQuery.refetch()}
        isEmpty={filteredMembers.length === 0}
        emptyTitle="No matching members"
        emptyDescription="Clear your search filter or invite a teammate."
        onResetFilters={search ? () => setSearch("") : undefined}
        toolbar={
          <FilterToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search members..."
          />
        }
      >
        {/* Mobile Stacked List (< md) */}
        <div className="divide-y divide-[#e2e8f0] md:hidden">
          {filteredMembers.map((m) => (
            <div key={m.membershipId} className="space-y-2.5 bg-white p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-semibold text-[#0f172a]">
                    {m.fullName || m.email.split("@")[0]}
                  </div>
                  <div className="truncate font-mono text-[11px] text-[#64748b]">
                    {m.email}
                  </div>
                </div>
                <StatusBadge status={m.status} className="shrink-0" />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={m.isMsVerified ? "success" : "neutral"}>
                    {m.isMsVerified ? "MS Linked" : "Email"}
                  </Badge>
                  <span className="font-mono text-[11px] text-[#64748b]">
                    {formatShortDate(m.joinedAt)}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {canManageTeam && m.role !== "org_owner" ? (
                    <>
                      <Select
                        value={m.role}
                        onValueChange={(nextRole) =>
                          updateMemberMutation.mutate({
                            membershipId: m.membershipId,
                            role: nextRole,
                          })
                        }
                      >
                        <SelectTrigger className="h-7 w-28 text-[11.5px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="org_admin">Admin</SelectItem>
                          <SelectItem value="member">Member</SelectItem>
                        </SelectContent>
                      </Select>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="h-7 w-7"
                        aria-label={`Remove ${m.email}`}
                        onClick={() => setMemberToRemove(m)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[#c42b1c]" />
                      </Button>
                    </>
                  ) : (
                    <Badge variant="info">{m.role.replace(/_/g, " ")}</Badge>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Dense Table (md+) */}
        <div className="hidden md:block">
          <Table className="text-[12.5px]">
            <TableHeader>
              <TableRow className="bg-[#f8fafc] hover:bg-[#f8fafc]">
                <TableHead className="h-9 px-3.5">Member</TableHead>
                <TableHead className="h-9 px-3.5">Identity</TableHead>
                <TableHead className="h-9 px-3.5">Role</TableHead>
                <TableHead className="h-9 px-3.5">Status</TableHead>
                <TableHead className="h-9 px-3.5">Joined</TableHead>
                {canManageTeam && (
                  <TableHead className="h-9 px-3.5 text-right">Action</TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredMembers.map((m) => (
                <TableRow key={m.membershipId} className="hover:bg-[#f8fafc]">
                  <TableCell className="px-3.5 py-2.5">
                    <div className="font-semibold text-[#0f172a]">
                      {m.fullName || m.email.split("@")[0]}
                    </div>
                    <div className="font-mono text-[11px] text-[#64748b]">
                      {m.email}
                    </div>
                  </TableCell>
                  <TableCell className="px-3.5 py-2.5">
                    <Badge variant={m.isMsVerified ? "success" : "neutral"}>
                      {m.isMsVerified ? "Microsoft Linked" : "Email Only"}
                    </Badge>
                  </TableCell>
                  <TableCell className="px-3.5 py-2.5">
                    {canManageTeam && m.role !== "org_owner" ? (
                      <Select
                        value={m.role}
                        onValueChange={(nextRole) =>
                          updateMemberMutation.mutate({
                            membershipId: m.membershipId,
                            role: nextRole,
                          })
                        }
                      >
                        <SelectTrigger className="h-7 w-32 text-[12px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="org_admin">Org Admin</SelectItem>
                          <SelectItem value="member">Member</SelectItem>
                        </SelectContent>
                      </Select>
                    ) : (
                      <Badge variant="info">{m.role.replace(/_/g, " ")}</Badge>
                    )}
                  </TableCell>
                  <TableCell className="px-3.5 py-2.5">
                    <StatusBadge status={m.status} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11.5px] text-[#475569]">
                    {formatShortDate(m.joinedAt)}
                  </TableCell>
                  {canManageTeam && (
                    <TableCell className="px-3.5 py-2.5 text-right">
                      {m.role !== "org_owner" ? (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="h-7 w-7"
                          aria-label={`Remove ${m.email}`}
                          onClick={() => setMemberToRemove(m)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[#c42b1c]" />
                        </Button>
                      ) : (
                        <span className="text-[11.5px] text-[#64748b]">Owner</span>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </DataTableFrame>

      {/* Pending Invites */}
      {pendingInvites.length > 0 && (
        <div className="xt-console-panel overflow-hidden rounded-lg">
          <div className="flex items-center justify-between border-b border-[#e2e8f0] bg-[#f8fafc] px-4 py-2">
            <h3 className="font-heading text-[12.5px] font-bold text-[#0f172a]">
              Pending Invitations
            </h3>
            <span className="font-mono text-[10.5px] font-medium text-[#64748b] tabular-nums">
              {pendingInvites.length}
            </span>
          </div>

          <div className="divide-y divide-[#eef2f6]">
            {pendingInvites.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-[12px]"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="truncate font-mono text-[#0f172a]">{inv.email}</span>
                  <Badge variant="neutral">{inv.role}</Badge>
                  <span className="font-mono text-[11px] text-[#64748b]">
                    Exp {formatShortDate(inv.expiresAt)}
                  </span>
                </div>
                {canManageTeam && (
                  <Button
                    variant="danger-outline"
                    size="xs"
                    disabled={revokeInviteMutation.isPending}
                    onClick={() => revokeInviteMutation.mutate(inv.id)}
                  >
                    Revoke
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Invite Teammate Dialog */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent className="rounded-lg">
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (!inviteEmail.includes("@")) {
                toast.error("Enter a valid email address.");
                return;
              }
              inviteMutation.mutate();
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>Invite teammate</DialogTitle>
              <DialogDescription>
                Reserves 1 seat and generates a one-time join link.
              </DialogDescription>
            </DialogHeader>

            <FormField id="inv-email" label="Email" required>
              <Input
                id="inv-email"
                type="email"
                placeholder="colleague@organization.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="h-9 text-[13px]"
              />
            </FormField>

            <FormField id="inv-name" label="Full name" hint="Optional">
              <Input
                id="inv-name"
                placeholder="Full name"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                className="h-9 text-[13px]"
              />
            </FormField>

            <FormField id="inv-role" label="Role">
              <Select
                value={inviteRole}
                onValueChange={(v) => setInviteRole(v as "org_admin" | "member")}
              >
                <SelectTrigger id="inv-role" className="h-9 text-[13px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="member">Member</SelectItem>
                  <SelectItem value="org_admin">Org Admin</SelectItem>
                </SelectContent>
              </Select>
            </FormField>

            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setInviteOpen(false)}
                disabled={inviteMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={inviteMutation.isPending}>
                {inviteMutation.isPending ? "Creating..." : "Create invite"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={Boolean(memberToRemove)}
        onOpenChange={(open) => {
          if (!open) setMemberToRemove(null);
        }}
        title="Remove team member?"
        description={
          memberToRemove
            ? `Removing ${memberToRemove.email} immediately revokes access and frees 1 seat.`
            : ""
        }
        confirmLabel="Remove"
        destructive
        isPending={removeMemberMutation.isPending}
        onConfirm={() => {
          if (memberToRemove) {
            removeMemberMutation.mutate(memberToRemove.membershipId);
          }
        }}
      />
    </div>
  );
}
