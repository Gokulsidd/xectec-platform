"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ShieldCheck } from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FormField,
  Input,
  XecTecLogo,
  toast,
} from "@xectec/ui";
import { getAdminErrorMessage } from "@/lib/admin-error";
import { adminQueryKeys } from "@/lib/query-keys";
import { adminApi } from "@/services/domains/admin.api";
import { useAdminAuthStore } from "@/store/admin-auth-store";

const DEV_STAFF_PERSONAS = [
  { label: "Super Admin", email: "super@xectec.app", pass: "XecTecAdmin!2026" },
  { label: "Ops Admin", email: "ops@xectec.app", pass: "XecTecOps!2026" },
  { label: "Finance Admin", email: "finance@xectec.app", pass: "XecTecFinance!2026" },
  { label: "Support (RO)", email: "support@xectec.app", pass: "XecTecSupport!2026" },
] as const;

export function AdminLoginView() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const setAuthenticated = useAdminAuthStore((s) => s.setAuthenticated);

  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");

  const loginMutation = useMutation({
    mutationFn: () => adminApi.login(email.trim(), password),
    onSuccess: (res) => {
      setAuthenticated(res.admin);
      void queryClient.invalidateQueries({ queryKey: adminQueryKeys.me });
      toast.success(`Signed in as ${res.admin.fullName} (${res.admin.role})`);
      router.replace("/");
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const isDev = process.env.NODE_ENV === "development";

  return (
    <div className="xt-enterprise-hero flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <XecTecLogo className="h-8 w-8" />
          <div>
            <div className="font-heading text-xl font-bold tracking-[-0.02em] text-[var(--xt-ink)]">
              XecTec Ops Console
            </div>
            <div className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[var(--xt-ink-muted)]">
              Isolated Internal Control Plane
            </div>
          </div>
        </div>

        <Card accentStrip>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--xt-brand)]" />
              Staff Sign In
            </CardTitle>
            <CardDescription>
              Sign in with your internal XecTec staff credentials. Sessions are isolated from external customer accounts.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (!email.includes("@") || password.length < 6) {
                  toast.error("Enter valid staff email and password.");
                  return;
                }
                loginMutation.mutate();
              }}
              className="space-y-4"
            >
              <FormField id="adm-email" label="Staff email" required>
                <Input
                  id="adm-email"
                  type="email"
                  placeholder="ops@xectec.app"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </FormField>

              <FormField id="adm-pass" label="Password" required>
                <Input
                  id="adm-pass"
                  type="password"
                  placeholder="••••••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </FormField>

              <Button
                type="submit"
                className="w-full"
                disabled={loginMutation.isPending}
              >
                {loginMutation.isPending ? "Signing in..." : "Sign in to Ops Console"}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </form>

            {isDev && (
              <div className="border-t border-[var(--xt-border)] pt-4">
                <div className="xt-label-micro mb-2">Local Dev Staff Quick-Fill</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {DEV_STAFF_PERSONAS.map((p) => (
                    <button
                      key={p.email}
                      type="button"
                      onClick={() => {
                        setEmail(p.email);
                        setPassword(p.pass);
                      }}
                      className="rounded-md border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--xt-ink-secondary)] transition-colors hover:border-[var(--xt-brand-border)] hover:bg-[var(--xt-brand-soft)] hover:text-[var(--xt-brand-deep)]"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
