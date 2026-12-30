"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, UserPlus } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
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
      toast.success("Invitation revoked and seat freed.");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const updateMemberMutation = useMutation({
    mutationFn: ({ membershipId, role }: { membershipId: string; role: string }) =>
      portalApi.updateMember(membershipId, { role }, workspaceId),
    onSuccess: () => {
      invalidateTeam();
      toast.success("Member role updated and synced to App Workspace.");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const removeMemberMutation = useMutation({
    mutationFn: (membershipId: string) => portalApi.removeMember(membershipId, workspaceId),
    onSuccess: () => {
      invalidateTeam();
      setMemberToRemove(null);
      toast.success("Member removed and workspace access revoked.");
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
    <div className="space-y-5">
      {/* Seat Allocation Summary */}
      <Card>
        <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
          <div className="flex-1 max-w-md">
            <UsageMeter
              label="Licensed Seats (Active + Pending Invites)"
              usedLabel={`${allocated} seats`}
              limitLabel={`${limit} max`}
              percent={seatPct}
            />
          </div>
          {canManageTeam && (
            <Button onClick={() => setInviteOpen(true)} disabled={allocated >= limit}>
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              {allocated >= limit ? "Seat Limit Reached" : "Invite Teammate"}
            </Button>
          )}
        </CardContent>
      </Card>

      {latestJoinUrl && (
        <Alert variant="success">
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <div>
              <AlertTitle>Invitation Link Ready</AlertTitle>
              <AlertDescription>
                Share this one-time join URL with your teammate so they can verify their Microsoft account and enter the workspace.
              </AlertDescription>
            </div>
            <CopyChip value={latestJoinUrl} label="Copy join link" />
          </div>
        </Alert>
      )}

      {/* Active Members Table */}
      <DataTableFrame
        isLoading={membersQuery.isLoading}
        error={membersQuery.isError ? getErrorMessage(membersQuery.error) : null}
        onRetry={() => void membersQuery.refetch()}
        isEmpty={filteredMembers.length === 0}
        emptyTitle="No matching team members"
        emptyDescription="Clear your search filter or invite a new teammate."
        onResetFilters={search ? () => setSearch("") : undefined}
        toolbar={
          <FilterToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search members by name or email..."
          />
        }
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Member</TableHead>
              <TableHead>Identity</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Joined</TableHead>
              {canManageTeam && <TableHead className="text-right">Action</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredMembers.map((m) => (
              <TableRow key={m.membershipId}>
                <TableCell>
                  <div className="font-semibold text-[var(--xt-ink)]">
                    {m.fullName || m.email.split("@")[0]}
                  </div>
                  <div className="font-mono text-xs text-[var(--xt-ink-muted)]">
                    {m.email}
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant={m.isMsVerified ? "success" : "neutral"}>
                    {m.isMsVerified ? "Microsoft Linked" : "Email Only"}
                  </Badge>
                </TableCell>
                <TableCell>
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
                      <SelectTrigger className="h-8 w-36 text-xs">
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
                <TableCell>
                  <StatusBadge status={m.status} />
                </TableCell>
                <TableCell className="font-mono text-xs text-[var(--xt-ink-secondary)]">
                  {formatShortDate(m.joinedAt)}
                </TableCell>
                {canManageTeam && (
                  <TableCell className="text-right">
                    {m.role !== "org_owner" ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove ${m.email}`}
                        onClick={() => setMemberToRemove(m)}
                      >
                        <Trash2 className="h-4 w-4 text-[var(--xt-danger)]" />
                      </Button>
                    ) : (
                      <span className="text-xs text-[var(--xt-ink-muted)]">Owner</span>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </DataTableFrame>

      {/* Pending Invites */}
      {pendingInvites.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Pending Invitations ({pendingInvites.length})</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Expires</TableHead>
                  {canManageTeam && <TableHead className="text-right">Action</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {pendingInvites.map((inv) => (
                  <TableRow key={inv.id}>
                    <TableCell className="font-mono text-xs text-[var(--xt-ink)]">
                      {inv.email}
                    </TableCell>
                    <TableCell>
                      <Badge variant="neutral">{inv.role}</Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-[var(--xt-ink-muted)]">
                      {formatShortDate(inv.expiresAt)}
                    </TableCell>
                    {canManageTeam && (
                      <TableCell className="text-right">
                        <Button
                          variant="danger-outline"
                          size="xs"
                          disabled={revokeInviteMutation.isPending}
                          onClick={() => revokeInviteMutation.mutate(inv.id)}
                        >
                          Revoke
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Invite Teammate Dialog */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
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
              <DialogTitle>Invite a Teammate</DialogTitle>
              <DialogDescription>
                Reserves 1 licensed seat and generates a tokenized join link. Teammates verify their Microsoft account and are synced straight to your App Workspace.
              </DialogDescription>
            </DialogHeader>

            <FormField id="inv-email" label="Teammate email" required>
              <Input
                id="inv-email"
                type="email"
                placeholder="teacher@school.ac.th"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
              />
            </FormField>

            <FormField id="inv-name" label="Full name" hint="Optional">
              <Input
                id="inv-name"
                placeholder="Full name"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
              />
            </FormField>

            <FormField id="inv-role" label="Workspace role">
              <Select
                value={inviteRole}
                onValueChange={(v) => setInviteRole(v as "org_admin" | "member")}
              >
                <SelectTrigger id="inv-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="member">Member (DMS end-user)</SelectItem>
                  <SelectItem value="org_admin">Org Admin (Manages team &amp; billing)</SelectItem>
                </SelectContent>
              </Select>
            </FormField>

            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setInviteOpen(false)}
                disabled={inviteMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={inviteMutation.isPending}>
                {inviteMutation.isPending ? "Creating invite..." : "Create Invite Link"}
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
            ? `Removing ${memberToRemove.email} immediately revokes their App Workspace session and frees 1 seat.`
            : ""
        }
        confirmLabel="Remove & Revoke Access"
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
