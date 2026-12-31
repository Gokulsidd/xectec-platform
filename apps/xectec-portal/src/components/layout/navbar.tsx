"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LayoutDashboard, LogOut, Menu, X } from "lucide-react";
import { useState } from "react";
import { cn, toast } from "@xectec/ui";
import { buildLoginUrl, buildPlanActionUrl } from "@/lib/format";
import {
  broadcastSessionEvent,
  runAllSessionCleanups,
} from "@/lib/session-sync";
import { portalApi } from "@/services/domains/portal.api";
import { usePortalAuthStore } from "@/store/portal-auth-store";

const NAV_ITEMS = [
  { label: "Product", href: "/product" },
  { label: "Solutions", href: "/solutions" },
  { label: "Resources", href: "/resources" },
  { label: "Pricing", href: "/pricing" },
] as const;

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  const authStatus = usePortalAuthStore((s) => s.status);
  const user = usePortalAuthStore((s) => s.user);
  const isSignedIn = authStatus === "authenticated" && Boolean(user);

  const loginHref = buildLoginUrl();
  const signupHref = buildPlanActionUrl("signup", "free", "yearly");

  const handleLogout = async () => {
    try {
      await portalApi.logout();
    } catch {
      // Proceed with local purge regardless
    }
    runAllSessionCleanups();
    broadcastSessionEvent("LOGOUT");
    toast.success("Signed out cleanly.");
    router.push("/pricing");
  };

  return (
    <header className="sticky top-0 z-40 h-16 border-b border-[var(--xt-border)] bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Brand + Enterprise Navigation */}
        <div className="flex h-full items-center gap-8">
          <Link
            href="/pricing"
            className="inline-flex items-center rounded-md py-1"
            aria-label="XecTec home"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/xectec-logo.png"
              alt="XecTec"
              width={500}
              height={142}
              className="h-7 w-auto object-contain"
            />
          </Link>

          <nav
            aria-label="Main navigation"
            className="hidden h-full items-center gap-1 md:flex"
          >
            {NAV_ITEMS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "relative flex h-full items-center px-3.5 text-[14px] font-medium transition-colors",
                    active
                      ? "text-[var(--xt-brand)]"
                      : "text-[var(--xt-ink-secondary)] hover:text-[var(--xt-ink)]"
                  )}
                >
                  {item.label}
                  {active && (
                    <span
                      className="absolute inset-x-3 bottom-0 h-[2px] bg-[var(--xt-brand)]"
                      aria-hidden="true"
                    />
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Right: Enterprise Actions (Session-Aware) */}
        <div className="hidden items-center gap-2.5 md:flex">
          {isSignedIn ? (
            <>
              <span className="hidden max-w-[190px] truncate font-mono text-xs text-[var(--xt-ink-muted)] lg:inline">
                {user?.email}
              </span>
              <Link
                href="/console"
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-[13.5px] font-medium transition-colors",
                  pathname?.startsWith("/console")
                    ? "bg-[var(--xt-brand)] text-white"
                    : "border border-[var(--xt-brand)] bg-white text-[var(--xt-brand)] hover:bg-[var(--xt-brand-soft)]"
                )}
              >
                <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Console</span>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--xt-border-strong)] bg-white px-3 py-2 text-[13px] font-medium text-[var(--xt-ink-secondary)] transition-colors hover:bg-[var(--xt-surface-subtle)] hover:text-[var(--xt-ink)]"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign out</span>
              </button>
            </>
          ) : (
            <>
              <Link
                href={loginHref}
                className="rounded-md border border-[var(--xt-border-strong)] bg-white px-4 py-2 text-[13.5px] font-medium text-[var(--xt-ink)] transition-colors hover:bg-[var(--xt-surface-subtle)]"
              >
                Sign in
              </Link>
              <Link
                href={signupHref}
                className="rounded-md bg-[var(--xt-brand)] px-4 py-2 text-[13.5px] font-medium text-white transition-colors hover:bg-[var(--xt-brand-hover)]"
              >
                Start free
              </Link>
            </>
          )}
        </div>

        {/* Mobile menu trigger */}
        <button
          type="button"
          onClick={() => setMobileOpen((open) => !open)}
          aria-expanded={mobileOpen}
          aria-label="Toggle navigation menu"
          className="inline-flex items-center justify-center rounded-md border border-[var(--xt-border)] bg-white p-2 text-[var(--xt-ink)] md:hidden"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="border-b border-[var(--xt-border)] bg-white px-4 pb-5 pt-3 shadow-md md:hidden">
          <nav className="flex flex-col gap-1" aria-label="Mobile navigation">
            {NAV_ITEMS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={cn(
                    "rounded-md px-3 py-2 text-sm font-medium",
                    active
                      ? "bg-[var(--xt-brand-soft)] text-[var(--xt-brand)]"
                      : "text-[var(--xt-ink-secondary)] hover:bg-[var(--xt-surface-subtle)] hover:text-[var(--xt-ink)]"
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <div className="mt-4 flex flex-col gap-2 border-t border-[var(--xt-border)] pt-4">
            {isSignedIn ? (
              <>
                <Link
                  href="/console"
                  onClick={() => setMobileOpen(false)}
                  className="w-full rounded-md bg-[var(--xt-brand)] px-4 py-2 text-center text-sm font-medium text-white"
                >
                  Open Console
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    void handleLogout();
                  }}
                  className="w-full rounded-md border border-[var(--xt-border-strong)] bg-white px-4 py-2 text-center text-sm font-medium text-[var(--xt-ink)]"
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link
                  href={loginHref}
                  onClick={() => setMobileOpen(false)}
                  className="w-full rounded-md border border-[var(--xt-border-strong)] bg-white px-4 py-2 text-center text-sm font-medium text-[var(--xt-ink)]"
                >
                  Sign in
                </Link>
                <Link
                  href={signupHref}
                  onClick={() => setMobileOpen(false)}
                  className="w-full rounded-md bg-[var(--xt-brand)] px-4 py-2 text-center text-sm font-medium text-white"
                >
                  Start free
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
