"use client";

import type { CurrencyCode, PlanCatalog } from "@/lib/catalog-types";
import {
  getServiceEndpoint,
  getServiceProxyPrefix,
  interpolateEndpoint,
} from "@/lib/runtime-config";
import { encodeSafeSegment, portalFetch } from "@/services/http/portal-client";

const cpPath = (
  category: string,
  key: string,
  fallback: string,
  params?: Record<string, string>
) => {
  const template = getServiceEndpoint("controlPlane", category, key, fallback);
  return params ? interpolateEndpoint(template, params) : template;
};

export interface CustomerUser {
  id: string;
  email: string;
  fullName: string;
  phone?: string | null;
  msOid?: string | null;
  msTid?: string | null;
  isMsVerified: boolean;
  isEmailVerified: boolean;
  status: string;
  lastLoginAt?: string | null;
  createdAt: string;
}

export interface CustomerAuthResult {
  user: CustomerUser;
  accessToken: string;
  expiresInSeconds: number;
}

export interface SendOtpResult {
  email: string;
  expiresInSeconds: number;
  devOtp?: string | null;
}

export interface QuotePreview {
  planCode: string;
  planVersion: number;
  billingCycle: "monthly" | "yearly";
  seats: number;
  currency: { code: CurrencyCode; symbol: string; locale: string };
  unitPriceMinor: number;
  billingMonths: number;
  subtotalMinor: number;
  taxName: string;
  taxRateBps: number;
  taxMinor: number;
  totalMinor: number;
}

export interface WorkspaceSummary {
  id: string;
  organizationId: string;
  organizationName: string;
  orgType: string;
  countryCode: string;
  taxId?: string | null;
  billingAddress?: string | null;
  requestedPlanCode?: string | null;
  contactPhone?: string | null;
  phoneVerified?: boolean;
  phoneVerifiedAt?: string | null;
  termsAcceptedAt?: string | null;
  trialDaysGranted?: number | null;
  manualLaunchUrl?: string | null;
  onboardingNotes?: string | null;
  rejectedReason?: string | null;
  ownerEmail?: string | null;
  ownerName?: string | null;
  ownerEmailVerified?: boolean;
  appNodeId?: string | null;
  appNodeCode?: string | null;
  launchUrl?: string | null;
  deploymentMode: string;
  status: string;
  seatLimit: number;
  activeSeats: number;
  storageQuotaBytes: number;
  version: number;
  createdAt: string;
}

export interface SubscriptionSummary {
  id: string;
  planCode: string;
  planName: string;
  planVersion: number;
  billingCycle: "monthly" | "yearly";
  paymentMode: string;
  currencyCode: CurrencyCode;
  seatCount: number;
  status: string;
  trialEndsAt?: string | null;
  periodStartAt?: string | null;
  periodEndAt?: string | null;
  contractEndAt?: string | null;
  graceEndsAt?: string | null;
  daysRemaining?: number | null;
  features: Record<string, boolean>;
}

export interface InvoiceLine {
  id: string;
  description: string;
  quantity: number;
  unitPriceMinor: number;
  amountMinor: number;
}

export interface PaymentRecord {
  id: string;
  invoiceId: string;
  method: string;
  transactionRef?: string | null;
  submittedMinor: number;
  receivedMinor: number;
  transferDate?: string | null;
  payerNote?: string | null;
  submittedByActor: string;
  status: string;
  verifiedByAdminId?: string | null;
  verificationNote?: string | null;
  verifiedAt?: string | null;
  hasReceipt?: boolean;
  receiptName?: string | null;
  receiptMime?: string | null;
  receiptSize?: number | null;
  createdAt: string;
}

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  invoiceDate?: string | null;
  workspaceId: string;
  subscriptionId?: string | null;
  invoiceType: string;
  planCode: string;
  billingCycle: string;
  seatCount: number;
  currencyCode: CurrencyCode;
  subtotalMinor: number;
  taxName: string;
  taxRateBps: number;
  taxMinor: number;
  totalMinor: number;
  amountPaidMinor: number;
  balanceMinor: number;
  status: string;
  notes?: string | null;
  hasAttachment?: boolean;
  attachmentName?: string | null;
  attachmentMime?: string | null;
  attachmentSize?: number | null;
  dueAt: string;
  paidAt?: string | null;
  createdAt: string;
  lines: InvoiceLine[];
  payments: PaymentRecord[];
}

export interface UsageMetric {
  workspaceId: string;
  storageUsedBytes: number;
  storageQuotaBytes: number;
  storagePct: number;
  fileCount: number;
  activeUsers30d: number;
  ocrPagesMonth: number;
  aiQueriesMonth: number;
  alertLevel: string;
  reportedAt: string;
}

export interface RegisterWorkspacePayload {
  accountType: "individual" | "organization";
  fullName: string;
  organizationName?: string;
  phone: string;
  countryCode: string;
  termsAccepted: boolean;
  requestedPlanCode?: "individual" | "bronze" | "silver" | "gold";
}

export interface RegisterWorkspaceResult {
  workspace: WorkspaceSummary;
  subscription: SubscriptionSummary;
  invoice?: InvoiceRecord | null;
  paymentInstructions?: Record<string, string | number> | null;
}

export interface ConsoleOverview {
  workspace: WorkspaceSummary;
  subscription: SubscriptionSummary;
  usage?: UsageMetric | null;
  invoices: InvoiceRecord[];
  paymentInstructions?: Record<string, string | number> | null;
  myRole: string;
  availableWorkspaces: Array<{
    workspaceId: string;
    organizationName: string;
    role: string;
    status: string;
  }>;
}

export interface WorkspaceMember {
  membershipId: string;
  userId: string;
  email: string;
  fullName: string;
  phone?: string | null;
  isMsVerified: boolean;
  role: "org_owner" | "org_admin" | "member";
  status: "active" | "suspended" | "removed";
  joinedAt: string;
}

export interface WorkspaceInvite {
  id: string;
  email: string;
  fullName: string;
  role: string;
  status: string;
  expiresAt: string;
  createdAt: string;
  joinUrl?: string | null;
}

export interface MembersAndInvites {
  workspaceId: string;
  myRole: string;
  seatLimit: number;
  activeSeats: number;
  pendingInvites: number;
  members: WorkspaceMember[];
  invites: WorkspaceInvite[];
}

export interface InviteInfo {
  workspaceId: string;
  organizationName: string;
  email: string;
  fullName: string;
  role: string;
  status: string;
  expiresAt: string;
}

export const portalApi = {
  getPublicCatalog: (currency: CurrencyCode) =>
    portalFetch<PlanCatalog>(
      () =>
        `${cpPath("catalog", "publicCatalog", "/api/v1/public/catalog")}?currency=${encodeURIComponent(currency)}`,
      { skipAuthRefresh: true }
    ),

  getQuotePreview: (params: {
    plan: string;
    cycle: "monthly" | "yearly";
    seats: number;
    currency: CurrencyCode;
  }) => {
    const qs = new URLSearchParams({
      plan: params.plan,
      cycle: params.cycle,
      seats: String(params.seats),
      currency: params.currency,
    });
    return portalFetch<QuotePreview>(
      () => `${cpPath("catalog", "quotePreview", "/api/v1/public/catalog/quote-preview")}?${qs}`,
      { skipAuthRefresh: true }
    );
  },

  // Customer Auth (Email OTP Only)
  sendOtp: (email: string) =>
    portalFetch<SendOtpResult>(
      () => cpPath("auth", "sendOtp", "/api/v1/auth/otp/send"),
      {
        method: "POST",
        body: { email },
        skipAuthRefresh: true,
      }
    ),

  verifyOtp: (payload: { email: string; code: string; fullName?: string }) =>
    portalFetch<CustomerAuthResult>(
      () => cpPath("auth", "verifyOtp", "/api/v1/auth/otp/verify"),
      {
        method: "POST",
        body: payload,
        skipAuthRefresh: true,
      }
    ),

  getMe: () =>
    portalFetch<CustomerUser>(() => cpPath("auth", "me", "/api/v1/auth/me")),

  logout: () =>
    portalFetch<{ status: string }>(
      () => cpPath("auth", "logout", "/api/v1/auth/logout"),
      {
        method: "POST",
        skipAuthRefresh: true,
      }
    ),

  // Simplified Registration Queue Submission
  registerWorkspace: (payload: RegisterWorkspacePayload, idempotencyKey: string) =>
    portalFetch<RegisterWorkspaceResult>(
      () => cpPath("onboarding", "register", "/api/v1/onboarding/register"),
      {
        method: "POST",
        body: payload,
        idempotencyKey,
      }
    ),

  // Customer Console (Overview, Read-Only Invoices + Attachment Download, Team)
  getConsoleOverview: (workspaceId?: string) => {
    const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return portalFetch<ConsoleOverview>(
      () => `${cpPath("console", "overview", "/api/v1/console/overview")}${qs}`
    );
  },

  getInvoiceAttachmentUrl: (
    invoiceId: string,
    opts?: { download?: boolean; workspaceId?: string }
  ) => {
    const qs = new URLSearchParams();
    if (opts?.download) qs.set("download", "true");
    if (opts?.workspaceId) qs.set("workspaceId", opts.workspaceId);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    const proxyPrefix = getServiceProxyPrefix("controlPlane", "/api/cp");
    const ep = cpPath(
      "console",
      "invoiceAttachment",
      "/api/v1/console/invoices/{invoiceId}/attachment",
      { invoiceId: encodeSafeSegment(invoiceId) }
    );
    return `${proxyPrefix}${ep}${suffix}`;
  },

  getMembers: (workspaceId?: string) => {
    const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return portalFetch<MembersAndInvites>(
      () => `${cpPath("console", "members", "/api/v1/console/members")}${qs}`
    );
  },

  createInvite: (
    payload: { email: string; fullName: string; role: "org_admin" | "member" },
    workspaceId?: string
  ) => {
    const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return portalFetch<WorkspaceInvite>(
      () => `${cpPath("console", "invites", "/api/v1/console/invites")}${qs}`,
      {
        method: "POST",
        body: payload,
      }
    );
  },

  revokeInvite: (inviteId: string, workspaceId?: string) => {
    const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return portalFetch<void>(
      () =>
        `${cpPath("console", "inviteById", "/api/v1/console/invites/{inviteId}", {
          inviteId: encodeSafeSegment(inviteId),
        })}${qs}`,
      { method: "DELETE" }
    );
  },

  updateMember: (
    membershipId: string,
    payload: { role?: string; status?: string },
    workspaceId?: string
  ) => {
    const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return portalFetch<WorkspaceMember>(
      () =>
        `${cpPath("console", "memberById", "/api/v1/console/members/{membershipId}", {
          membershipId: encodeSafeSegment(membershipId),
        })}${qs}`,
      { method: "PATCH", body: payload }
    );
  },

  removeMember: (membershipId: string, workspaceId?: string) => {
    const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return portalFetch<void>(
      () =>
        `${cpPath("console", "memberById", "/api/v1/console/members/{membershipId}", {
          membershipId: encodeSafeSegment(membershipId),
        })}${qs}`,
      { method: "DELETE" }
    );
  },

  // Public Tokenized Invites (Email OTP only)
  getInviteInfo: (rawToken: string) =>
    portalFetch<InviteInfo>(
      () =>
        cpPath("invites", "info", "/api/v1/invites/{token}", {
          token: encodeSafeSegment(rawToken),
        }),
      { skipAuthRefresh: true }
    ),

  acceptInvite: (
    rawToken: string,
    payload: { code: string; fullName?: string }
  ) =>
    portalFetch<CustomerAuthResult>(
      () =>
        cpPath("invites", "accept", "/api/v1/invites/{token}/accept", {
          token: encodeSafeSegment(rawToken),
        }),
      { method: "POST", body: payload, skipAuthRefresh: true }
    ),
};
