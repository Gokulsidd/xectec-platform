"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, KeyRound, Mail } from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FormField,
  Input,
  toast,
} from "@xectec/ui";
import { OtpInputBoxes } from "@/components/shared/otp-input-boxes";
import { safeSameOriginPath } from "@/config/route-manifest";
import { getErrorMessage } from "@/lib/api-error";
import { portalQueryKeys } from "@/lib/query-keys";
import { portalApi } from "@/services/domains/portal.api";
import { usePortalAuthStore } from "@/store/portal-auth-store";

export function LoginWorkbench() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const setAuthenticated = usePortalAuthStore((s) => s.setAuthenticated);
  const nextPath = safeSameOriginPath(searchParams.get("next"), "/console");

  const [email, setEmail] = React.useState("");
  const [otpSent, setOtpSent] = React.useState(false);
  const [otpCode, setOtpCode] = React.useState("");
  const [devOtpHint, setDevOtpHint] = React.useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = React.useState(0);

  React.useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setInterval(
      () => setResendCooldown((v) => Math.max(0, v - 1)),
      1000
    );
    return () => window.clearInterval(t);
  }, [resendCooldown]);

  const onSignedIn = (user: Parameters<typeof setAuthenticated>[0]) => {
    setAuthenticated(user);
    void queryClient.invalidateQueries({ queryKey: portalQueryKeys.me });
    toast.success(`Welcome back, ${user.fullName || user.email}`);
    router.replace(nextPath);
  };

  const sendOtpMutation = useMutation({
    mutationFn: () => portalApi.sendOtp(email.trim()),
    onSuccess: (res) => {
      setOtpSent(true);
      setOtpCode("");
      setDevOtpHint(res.devOtp ?? null);
      setResendCooldown(60);
      toast.success(`Verification code sent to ${res.email}`);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const verifyOtpMutation = useMutation({
    mutationFn: () => portalApi.verifyOtp({ email: email.trim(), code: otpCode.trim() }),
    onSuccess: (res) => onSignedIn(res.user),
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <section className="xt-page-canvas flex min-h-[calc(100vh-8rem)] items-center py-12">
      <div className="xt-page-container max-w-md space-y-4">
        <Link
          href="/pricing"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--xt-brand)] hover:text-[var(--xt-brand-hover)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to plans &amp; pricing
        </Link>

        <Card accentStrip>
          <CardHeader>
            <div className="xt-eyebrow mb-2 w-fit">Customer Portal</div>
            <CardTitle className="flex items-center gap-2 text-[22px]">
              <KeyRound className="h-5 w-5 text-[var(--xt-brand)]" />
              Sign in with Email OTP
            </CardTitle>
            <CardDescription>
              Check your onboarding status, open your XecTec App Workspace, view invoices, or manage team seats.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5">
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (!otpSent) {
                  if (!email.includes("@") || !email.includes(".")) {
                    toast.error("Enter a valid email address.");
                    return;
                  }
                  sendOtpMutation.mutate();
                } else {
                  if (otpCode.length !== 6) {
                    toast.error("Enter all 6 verification digits.");
                    return;
                  }
                  verifyOtpMutation.mutate();
                }
              }}
              className="space-y-4"
            >
              <FormField id="login-otp-email" label="Account email" required>
                <Input
                  id="login-otp-email"
                  type="email"
                  placeholder="you@company.com"
                  value={email}
                  disabled={otpSent}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </FormField>

              {otpSent && (
                <div className="space-y-3 rounded-xl border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-4">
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
                      Change email
                    </button>
                    <button
                      type="button"
                      disabled={resendCooldown > 0 || sendOtpMutation.isPending}
                      onClick={() => sendOtpMutation.mutate()}
                      className="font-semibold text-[var(--xt-brand)] hover:underline disabled:text-[var(--xt-ink-muted)]"
                    >
                      {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend code"}
                    </button>
                  </div>
                  <OtpInputBoxes
                    value={otpCode}
                    onChange={setOtpCode}
                    disabled={verifyOtpMutation.isPending}
                  />
                  {devOtpHint && (
                    <div className="flex items-center justify-between rounded-md border border-[var(--xt-brand-border)] bg-[var(--xt-brand-soft)] px-3 py-1.5 text-xs text-[var(--xt-brand-deep)]">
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
                </div>
              )}

              <Button
                type="submit"
                className="w-full"
                disabled={sendOtpMutation.isPending || verifyOtpMutation.isPending}
              >
                {!otpSent ? (
                  <>
                    <Mail className="h-4 w-4" aria-hidden="true" />
                    {sendOtpMutation.isPending ? "Sending code..." : "Send 6-digit OTP"}
                  </>
                ) : (
                  <>
                    {verifyOtpMutation.isPending ? "Verifying..." : "Verify & Sign in"}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </Button>
            </form>

            <p className="border-t border-[var(--xt-border)] pt-4 text-center text-xs text-[var(--xt-ink-secondary)]">
              New to XecTec?{" "}
              <Link href="/signup" className="font-semibold text-[var(--xt-brand)] hover:underline">
                Register for a Free Trial
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
