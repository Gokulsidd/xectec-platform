"use client";

import type { CurrencyCode, PlanCatalog } from "@/lib/catalog-types";
import { encodeSafeSegment, portalFetch } from "@/services/http/portal-client";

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
  transactionRef: string;
  submittedMinor: number;
  receivedMinor: number;
  transferDate: string;
  payerNote?: string | null;
  submittedByActor: string;
  status: string;
  verifiedByAdminId?: string | null;
  verificationNote?: string | null;
  verifiedAt?: string | null;
  createdAt: string;
}

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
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
  organizationName?: string;
  orgType: "school" | "business" | "individual";
  countryCode: string;
  taxId?: string;
  billingAddress?: string;
  fullName: string;
  phone?: string;
  planCode: "free" | "bronze" | "silver";
  billingCycle: "monthly" | "yearly";
  currencyCode: CurrencyCode;
  seatCount: number;
  activationChoice: "instant" | "trial" | "manual_invoice";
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
  // Public Catalog & Quote Preview
  getPublicCatalog: (currency: CurrencyCode) =>
    portalFetch<PlanCatalog>(
      `/api/v1/public/catalog?currency=${encodeURIComponent(currency)}`,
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
    return portalFetch<QuotePreview>(`/api/v1/public/catalog/quote-preview?${qs}`, {
      skipAuthRefresh: true,
    });
  },

  // Customer Auth (Microsoft /common + Email OTP)
  sendOtp: (email: string) =>
    portalFetch<SendOtpResult>("/api/v1/auth/otp/send", {
      method: "POST",
      body: { email },
      skipAuthRefresh: true,
    }),

  verifyOtp: (payload: { email: string; code: string; fullName?: string }) =>
    portalFetch<CustomerAuthResult>("/api/v1/auth/otp/verify", {
      method: "POST",
      body: payload,
      skipAuthRefresh: true,
    }),

  verifyMicrosoft: (payload: {
    email: string;
    fullName: string;
    msOid: string;
    msTid: string;
  }) =>
    portalFetch<CustomerAuthResult>("/api/v1/auth/microsoft/verify", {
      method: "POST",
      body: payload,
      skipAuthRefresh: true,
    }),

  getMe: () => portalFetch<CustomerUser>("/api/v1/auth/me"),

  logout: () =>
    portalFetch<{ status: string }>("/api/v1/auth/logout", {
      method: "POST",
      skipAuthRefresh: true,
    }),

  // Onboarding & Sales Inquiries
  registerWorkspace: (payload: RegisterWorkspacePayload, idempotencyKey: string) =>
    portalFetch<RegisterWorkspaceResult>("/api/v1/onboarding/register", {
      method: "POST",
      body: payload,
      idempotencyKey,
    }),

  createSalesInquiry: (payload: {
    fullName: string;
    workEmail: string;
    phone?: string;
    organizationName: string;
    countryCode: string;
    planCode: "bronze" | "silver" | "gold";
    estimatedUsers: number;
    billingCycle: "monthly" | "yearly";
    currencyCode: CurrencyCode;
    notes?: string;
  }) =>
    portalFetch<{ id: string; status: string }>("/api/v1/sales/inquiries", {
      method: "POST",
      body: payload,
      skipAuthRefresh: true,
    }),

  // Customer Console (Overview, Billing Ref Submission, Upgrade, Team)
  getConsoleOverview: (workspaceId?: string) => {
    const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return portalFetch<ConsoleOverview>(`/api/v1/console/overview${qs}`);
  },

  submitPaymentReference: (
    invoiceRef: string,
    payload: {
      method: "bank_transfer" | "promptpay" | "corporate_po";
      transactionRef: string;
      amountMinor: number;
      transferDate: string;
      payerNote?: string;
    },
    workspaceId?: string
  ) => {
    const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return portalFetch<PaymentRecord>(
      `/api/v1/console/invoices/${encodeSafeSegment(invoiceRef)}/payments${qs}`,
      { method: "POST", body: payload }
    );
  },

  requestUpgrade: (
    payload: {
      targetPlanCode: "bronze" | "silver" | "gold";
      billingCycle: "monthly" | "yearly";
      seatCount: number;
      currencyCode?: CurrencyCode;
      notes?: string;
    },
    workspaceId?: string
  ) => {
    const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return portalFetch<InvoiceRecord>(`/api/v1/console/subscription/upgrade${qs}`, {
      method: "POST",
      body: payload,
    });
  },

  getMembers: (workspaceId?: string) => {
    const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return portalFetch<MembersAndInvites>(`/api/v1/console/members${qs}`);
  },

  createInvite: (
    payload: { email: string; fullName: string; role: "org_admin" | "member" },
    workspaceId?: string
  ) => {
    const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return portalFetch<WorkspaceInvite>(`/api/v1/console/invites${qs}`, {
      method: "POST",
      body: payload,
    });
  },

  revokeInvite: (inviteId: string, workspaceId?: string) => {
    const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return portalFetch<void>(
      `/api/v1/console/invites/${encodeSafeSegment(inviteId)}${qs}`,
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
      `/api/v1/console/members/${encodeSafeSegment(membershipId)}${qs}`,
      { method: "PATCH", body: payload }
    );
  },

  removeMember: (membershipId: string, workspaceId?: string) => {
    const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return portalFetch<void>(
      `/api/v1/console/members/${encodeSafeSegment(membershipId)}${qs}`,
      { method: "DELETE" }
    );
  },

  // Public Tokenized Invites
  getInviteInfo: (rawToken: string) =>
    portalFetch<InviteInfo>(`/api/v1/invites/${encodeSafeSegment(rawToken)}`, {
      skipAuthRefresh: true,
    }),

  acceptInvite: (
    rawToken: string,
    payload: { code?: string; msOid?: string; msTid?: string; fullName?: string }
  ) =>
    portalFetch<CustomerAuthResult>(
      `/api/v1/invites/${encodeSafeSegment(rawToken)}/accept`,
      { method: "POST", body: payload, skipAuthRefresh: true }
    ),
};
