"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, ArrowRight, Mail, RefreshCw, ShieldCheck, Users } from "lucide-react";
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
  Skeleton,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from "@xectec/ui";
import { OtpInputBoxes } from "@/components/shared/otp-input-boxes";
import { getErrorMessage } from "@/lib/api-error";
import { formatShortDate } from "@/lib/money-helpers";
import { portalQueryKeys } from "@/lib/query-keys";
import { portalApi } from "@/services/domains/portal.api";
import { usePortalAuthStore } from "@/store/portal-auth-store";

export function JoinInviteWorkbench() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const setAuthenticated = usePortalAuthStore((s) => s.setAuthenticated);

  const rawToken = (searchParams.get("token") ?? "").trim();

  const [mode, setMode] = React.useState<"microsoft" | "otp">("microsoft");
  const [fullName, setFullName] = React.useState("");
  const [otpSent, setOtpSent] = React.useState(false);
  const [otpCode, setOtpCode] = React.useState("");
  const [devOtpHint, setDevOtpHint] = React.useState<string | null>(null);

  const inviteQuery = useQuery({
    queryKey: portalQueryKeys.inviteInfo(rawToken),
    queryFn: () => portalApi.getInviteInfo(rawToken),
    enabled: rawToken.length >= 8,
    retry: false,
  });

  React.useEffect(() => {
    if (inviteQuery.data?.fullName && !fullName) {
      setFullName(inviteQuery.data.fullName);
    }
  }, [inviteQuery.data, fullName]);

  const sendOtpMutation = useMutation({
    mutationFn: () => {
      if (!inviteQuery.data) throw new Error("Invitation not loaded.");
      return portalApi.sendOtp(inviteQuery.data.email);
    },
    onSuccess: (res) => {
      setOtpSent(true);
      setDevOtpHint(res.devOtp ?? null);
      toast.success(`Verification code sent to ${res.email}`);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const acceptMutation = useMutation({
    mutationFn: (payload: { code?: string; msOid?: string; msTid?: string; fullName?: string }) =>
      portalApi.acceptInvite(rawToken, payload),
    onSuccess: (res) => {
      setAuthenticated(res.user);
      void queryClient.invalidateQueries({ queryKey: portalQueryKeys.me });
      toast.success("Invitation accepted! Welcome to your XecTec workspace.");
      router.replace("/console");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <section className="xt-page-canvas flex min-h-[calc(100vh-8rem)] items-center py-12">
      <div className="xt-page-container max-w-lg space-y-4">
        <div className="flex items-center justify-between">
          <Link
            href="/pricing"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--xt-brand)] hover:text-[var(--xt-brand-hover)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to plans &amp; pricing
          </Link>
          {rawToken && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void inviteQuery.refetch()}
              disabled={inviteQuery.isFetching}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh Invite
            </Button>
          )}
        </div>
        {!rawToken ? (
          <Card accentStrip>
            <CardContent className="space-y-4 py-8 text-center">
              <AlertCircle className="mx-auto h-8 w-8 text-[var(--xt-danger)]" />
              <h1 className="font-heading text-lg font-bold text-[var(--xt-ink)]">
                Invitation token missing
              </h1>
              <p className="text-xs text-[var(--xt-ink-secondary)]">
                Open the full invitation link shared by your Organization Admin.
              </p>
              <Button asChild variant="secondary">
                <Link href="/login">Go to Sign In</Link>
              </Button>
            </CardContent>
          </Card>
        ) : inviteQuery.isLoading ? (
          <Card>
            <CardContent className="space-y-3 p-6">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-7 w-64" />
              <Skeleton className="h-24 w-full" />
            </CardContent>
          </Card>
        ) : inviteQuery.isError || !inviteQuery.data ? (
          <Card accentStrip>
            <CardContent className="space-y-4 py-8 text-center">
              <AlertCircle className="mx-auto h-8 w-8 text-[var(--xt-danger)]" />
              <h1 className="font-heading text-lg font-bold text-[var(--xt-ink)]">
                Invitation not found
              </h1>
              <p className="text-xs text-[var(--xt-ink-secondary)]">
                {getErrorMessage(inviteQuery.error)}
              </p>
              <Button asChild variant="secondary">
                <Link href="/login">Go to Sign In</Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Card accentStrip featured>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <div className="xt-eyebrow">
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  Team Invitation
                </div>
                <StatusBadge status={inviteQuery.data.status} />
              </div>
              <CardTitle className="mt-1 text-[22px]">
                Join {inviteQuery.data.organizationName}
              </CardTitle>
              <CardDescription>
                Invited email:{" "}
                <strong className="font-mono text-[var(--xt-ink)]">
                  {inviteQuery.data.email}
                </strong>{" "}
                · Role: <Badge variant="info">{inviteQuery.data.role}</Badge> · Expires{" "}
                {formatShortDate(inviteQuery.data.expiresAt)}
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-5">
              {inviteQuery.data.status !== "pending" ? (
                <Alert variant="warning">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <AlertTitle>This invitation is {inviteQuery.data.status}</AlertTitle>
                    <AlertDescription>
                      Ask your Organization Admin for a fresh invite link, or sign in if you already joined.
                    </AlertDescription>
                  </div>
                </Alert>
              ) : (
                <>
                  <FormField id="join-fullname" label="Your full name" required>
                    <Input
                      id="join-fullname"
                      placeholder="Your name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  </FormField>

                  <Tabs
                    value={mode}
                    onValueChange={(v) => setMode(v as "microsoft" | "otp")}
                  >
                    <TabsList className="grid w-full grid-cols-2">
                      <TabsTrigger value="microsoft">
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Accept with Microsoft
                      </TabsTrigger>
                      <TabsTrigger value="otp">
                        <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                        Accept with Email Code
                      </TabsTrigger>
                    </TabsList>

                    <TabsContent value="microsoft" className="space-y-3">
                      <p className="text-xs text-[var(--xt-ink-secondary)]">
                        Verify with your Microsoft account matching{" "}
                        <span className="font-mono font-semibold text-[var(--xt-ink)]">
                          {inviteQuery.data.email}
                        </span>{" "}
                        to immediately unlock your regional App Workspace.
                      </p>
                      <Button
                        className="w-full"
                        disabled={acceptMutation.isPending}
                        onClick={() => {
                          const em = inviteQuery.data.email.toLowerCase();
                          acceptMutation.mutate({
                            msOid: `ms-oid-${em}`,
                            msTid:
                              em.endsWith("@gmail.com") || em.endsWith("@hotmail.com")
                                ? "9188040d-6c67-4c5b-b112-36a304b66dad"
                                : `ms-tid-${em.split("@")[1] ?? "org"}`,
                            fullName: fullName.trim() || undefined,
                          });
                        }}
                      >
                        {acceptMutation.isPending
                          ? "Joining workspace..."
                          : "Verify Microsoft & Join Workspace"}
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </TabsContent>

                    <TabsContent value="otp" className="space-y-4">
                      {!otpSent ? (
                        <Button
                          className="w-full"
                          disabled={sendOtpMutation.isPending}
                          onClick={() => sendOtpMutation.mutate()}
                        >
                          {sendOtpMutation.isPending
                            ? "Sending code..."
                            : `Send 6-digit code to ${inviteQuery.data.email}`}
                        </Button>
                      ) : (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between text-xs">
                            <button
                              type="button"
                              onClick={() => {
                                setOtpSent(false);
                                setOtpCode("");
                                setDevOtpHint(null);
                              }}
                              className="inline-flex items-center gap-1 font-medium text-[var(--xt-ink-secondary)] hover:text-[var(--xt-ink)]"
                            >
                              <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                              Back
                            </button>
                            <button
                              type="button"
                              disabled={sendOtpMutation.isPending}
                              onClick={() => sendOtpMutation.mutate()}
                              className="font-semibold text-[var(--xt-brand)] hover:underline"
                            >
                              Resend code
                            </button>
                          </div>
                          <OtpInputBoxes
                            value={otpCode}
                            onChange={setOtpCode}
                            disabled={acceptMutation.isPending}
                          />
                          {devOtpHint && (
                            <div className="flex items-center justify-between rounded border border-[var(--xt-brand-border)] bg-[var(--xt-brand-soft)] px-3 py-1.5 text-xs text-[var(--xt-brand-deep)]">
                              <span>
                                Dev OTP: <strong className="font-mono">{devOtpHint}</strong>
                              </span>
                              <button
                                type="button"
                                onClick={() => setOtpCode(devOtpHint)}
                                className="font-semibold underline"
                              >
                                Fill
                              </button>
                            </div>
                          )}
                          <Button
                            className="w-full"
                            disabled={acceptMutation.isPending || otpCode.length !== 6}
                            onClick={() =>
                              acceptMutation.mutate({
                                code: otpCode,
                                fullName: fullName.trim() || undefined,
                              })
                            }
                          >
                            {acceptMutation.isPending
                              ? "Accepting invitation..."
                              : "Verify Code & Join"}
                            <ArrowRight className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </div>
                      )}
                    </TabsContent>
                  </Tabs>
                </>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </section>
  );
}
