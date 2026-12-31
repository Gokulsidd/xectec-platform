"use client";

import type { AppNodeOption } from "@xectec/ui";
import type { AdminRole } from "@/config/route-manifest";
import {
  getServiceEndpoint,
  getServiceProxyPrefix,
  interpolateEndpoint,
} from "@/lib/runtime-config";
import { adminFetch, encodeSegment } from "@/services/http/admin-client";

const cpPath = (
  category: string,
  key: string,
  fallback: string,
  params?: Record<string, string>
) => {
  const template = getServiceEndpoint("controlPlane", category, key, fallback);
  return params ? interpolateEndpoint(template, params) : template;
};

export interface AdminUser {
  id: string;
  email: string;
  fullName: string;
  role: AdminRole;
  isActive: boolean;
  lastLoginAt?: string | null;
  createdAt: string;
}

export interface AdminOverview {
  totalWorkspaces: number;
  queuedRegistrations: number;
  activeWorkspaces: number;
  trialingWorkspaces: number;
  trialExpiredWorkspaces: number;
  pendingPaymentWorkspaces: number;
  graceReadOnlyWorkspaces: number;
  suspendedWorkspaces: number;
  rejectedWorkspaces: number;
  pendingInvoices: number;
  pendingPayments: number;
  openInquiries: number;
  expiringIn14Days: number;
  highStorageWorkspaces: number;
  failedOutboxEvents: number;
  totalLicensedSeats: number;
}

export interface AdminAppNode extends AppNodeOption {
  bridgeApiUrl: string;
  maxUsers: number;
  utilizationPct: number;
  isRecommended: boolean;
  isSelfServeEligible: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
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
  billingCycle: string;
  paymentMode: string;
  currencyCode: string;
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

export interface AdminWorkspaceListItem {
  workspace: WorkspaceSummary;
  subscription: SubscriptionSummary;
  usage?: UsageMetric | null;
  statusStage?: string;
  statusDetail?: string;
}

export interface EntitlementSnapshot {
  id: string;
  snapshotVersion: number;
  planCode: string;
  status: string;
  readOnlyMode: boolean;
  seatLimit: number;
  storageQuotaBytes: number;
  features: Record<string, boolean>;
  issuedAt: string;
  expiresAt: string;
}

export interface EntitlementOverride {
  id: string;
  overrideType: string;
  overrideKey: string;
  overrideValueJson: Record<string, unknown>;
  reason: string;
  expiresAt?: string | null;
  revokedAt?: string | null;
  createdAt: string;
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
  invoiceType: string;
  planCode: string;
  billingCycle: string;
  seatCount: number;
  currencyCode: string;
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
  payments?: PaymentRecord[];
}

export interface WorkspaceMember {
  membershipId: string;
  userId: string;
  email: string;
  fullName: string;
  phone?: string | null;
  isMsVerified: boolean;
  role: string;
  status: string;
  joinedAt: string;
}

export interface AdminWorkspaceDetail {
  workspace: WorkspaceSummary;
  subscription: SubscriptionSummary;
  statusStage?: string;
  statusDetail?: string;
  latestEntitlement?: EntitlementSnapshot | null;
  overrides: EntitlementOverride[];
  usage?: UsageMetric | null;
  invoices: InvoiceRecord[];
  members: WorkspaceMember[];
  timeline: Array<{
    id: string;
    eventType: string;
    fromStatus?: string | null;
    toStatus?: string | null;
    actorType: string;
    actorId: string;
    reason?: string | null;
    createdAt: string;
  }>;
}

export interface StartTrialResponse {
  customer: AdminWorkspaceDetail;
  appUrl: string;
  emailSent: boolean;
  emailError?: string | null;
}

export interface ResendAppUrlResponse {
  appUrl: string;
  toEmail: string;
  emailSent: boolean;
  emailError?: string | null;
}

export interface PaymentQueueItem {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  invoiceTotalMinor: number;
  invoicePaidMinor: number;
  invoiceStatus: string;
  currencyCode: string;
  workspaceId: string;
  organizationName: string;
  planCode: string;
  assignedAppNodeId?: string | null;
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
  createdAt: string;
  statusReason?: string;
}

export interface AdminInvoiceQueueItem {
  id: string;
  invoiceNumber: string;
  invoiceDate?: string | null;
  invoiceType: string;
  workspaceId: string;
  organizationName: string;
  workspaceStatus: string;
  ownerEmail?: string | null;
  contactPhone?: string | null;
  assignedAppNodeCode?: string | null;
  planCode: string;
  billingCycle: string;
  seatCount: number;
  currencyCode: string;
  subtotalMinor: number;
  taxName: string;
  taxRateBps: number;
  taxMinor: number;
  totalMinor: number;
  amountPaidMinor: number;
  balanceMinor: number;
  status: string;
  statusStage: string;
  statusReason: string;
  notes?: string | null;
  hasAttachment?: boolean;
  attachmentName?: string | null;
  attachmentMime?: string | null;
  attachmentSize?: number | null;
  paymentsCount: number;
  pendingPaymentsCount: number;
  latestPaymentId?: string | null;
  latestPaymentMethod?: string | null;
  latestPaymentRef?: string | null;
  latestPaymentDate?: string | null;
  latestPaymentStatus?: string | null;
  latestPaymentNote?: string | null;
  hasReceipt?: boolean;
  receiptName?: string | null;
  dueAt: string;
  paidAt?: string | null;
  createdAt: string;
}

export interface ApiActivityItem {
  id: string;
  timestamp: string;
  direction: "inbound" | "outbound" | string;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  category: string;
  actorType: string;
  summary: string;
  detail?: string | null;
}

export interface AdminPlanSummary {
  id: string;
  code: string;
  displayOrder: number;
  isPublic: boolean;
  isActive: boolean;
  versionsCount: number;
  currentVersion: {
    id: string;
    planCode: string;
    versionNumber: number;
    name: string;
    badge?: string | null;
    tagline: string;
    priceMode: "free" | "per_user" | "starting_at";
    minUsers: number;
    maxUsers?: number | null;
    storageLabel: string;
    storageQuotaBytes: number;
    minTermMonths: number;
    trialDays: number;
    popular: boolean;
    features: Record<string, boolean>;
    prices: Array<{
      currencyCode: "THB" | "INR" | "USD";
      monthlyMinor: number;
      yearlyMinor: number;
    }>;
  };
}

export interface TaxRule {
  countryCode: string;
  currencyCode: "THB" | "INR" | "USD";
  taxName: string;
  rateBps: number;
}

export interface OutboxEvent {
  id: string;
  workspaceId: string;
  appNodeId?: string | null;
  eventType: string;
  idempotencyKey: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  lastError?: string | null;
  createdAt: string;
  deliveredAt?: string | null;
}

export interface AuditLogItem {
  id: string;
  actorType: string;
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  reason?: string | null;
  beforeJson?: Record<string, unknown> | null;
  afterJson?: Record<string, unknown> | null;
  createdAt: string;
}

export const adminApi = {
  login: (email: string, password: string) =>
    adminFetch<{ admin: AdminUser; accessToken: string }>(
      () => cpPath("auth", "login", "/api/v1/admin/auth/login"),
      {
        method: "POST",
        body: { email, password },
      }
    ),

  logout: () =>
    adminFetch<{ status: string }>(
      () => cpPath("auth", "logout", "/api/v1/admin/auth/logout"),
      { method: "POST" }
    ),

  getMe: () =>
    adminFetch<AdminUser>(() => cpPath("auth", "me", "/api/v1/admin/auth/me")),

  getOverview: () =>
    adminFetch<AdminOverview>(() =>
      cpPath("overview", "summary", "/api/v1/admin/overview")
    ),

  // Customers & Plans (Full-page Onboarding + Subscription Control)
  listCustomers: (params: { search?: string; status?: string; plan?: string }) => {
    const qs = new URLSearchParams();
    if (params.search) qs.set("search", params.search);
    if (params.status && params.status !== "all") qs.set("status", params.status);
    if (params.plan && params.plan !== "all") qs.set("plan", params.plan);
    const suffix = qs.toString() ? `?${qs}` : "";
    return adminFetch<AdminWorkspaceListItem[]>(
      () => `${cpPath("customers", "list", "/api/v1/admin/customers")}${suffix}`
    );
  },

  listWorkspaces: (params: { search?: string; status?: string; plan?: string }) =>
    adminApi.listCustomers(params),

  getCustomerDetail: (id: string) =>
    adminFetch<AdminWorkspaceDetail>(() =>
      cpPath("customers", "detail", "/api/v1/admin/customers/{id}", {
        id: encodeSegment(id),
      })
    ),

  getWorkspaceDetail: (id: string) => adminApi.getCustomerDetail(id),

  startCustomerTrial: (
    id: string,
    payload: {
      phone?: string;
      phoneVerified: boolean;
      taxId?: string;
      billingAddress?: string;
      planCode: "individual" | "bronze" | "silver" | "gold";
      billingCycle: "monthly" | "yearly";
      currencyCode: "THB" | "INR" | "USD";
      seatLimit: number;
      trialDays: number;
      appNodeId?: string;
      manualLaunchUrl?: string;
      onboardingNotes?: string;
      sendAppUrlEmail?: boolean;
    }
  ) =>
    adminFetch<StartTrialResponse>(
      () =>
        cpPath("customers", "startTrial", "/api/v1/admin/customers/{id}/start-trial", {
          id: encodeSegment(id),
        }),
      { method: "POST", body: payload }
    ),

  resendAppUrlEmail: (id: string) =>
    adminFetch<ResendAppUrlResponse>(
      () =>
        cpPath(
          "customers",
          "resendAppUrl",
          "/api/v1/admin/customers/{id}/resend-app-url",
          { id: encodeSegment(id) }
        ),
      { method: "POST" }
    ),

  rejectRegistration: (id: string, reason: string) =>
    adminFetch<AdminWorkspaceDetail>(
      () =>
        cpPath("customers", "reject", "/api/v1/admin/customers/{id}/reject", {
          id: encodeSegment(id),
        }),
      { method: "POST", body: { reason } }
    ),

  updateCustomerProfile: (
    id: string,
    payload: {
      organizationName?: string;
      contactPhone?: string;
      phoneVerified?: boolean;
      taxId?: string;
      billingAddress?: string;
      manualLaunchUrl?: string;
      onboardingNotes?: string;
    }
  ) =>
    adminFetch<AdminWorkspaceDetail>(
      () =>
        cpPath("customers", "profile", "/api/v1/admin/customers/{id}/profile", {
          id: encodeSegment(id),
        }),
      { method: "PATCH", body: payload }
    ),

  controlWorkspace: (
    id: string,
    payload: {
      expectedVersion: number;
      appNodeId?: string;
      planCode?: string;
      seatLimit?: number;
      status?: string;
      extendDays?: number;
      reason: string;
    }
  ) =>
    adminFetch<AdminWorkspaceDetail>(
      () =>
        cpPath("customers", "control", "/api/v1/admin/customers/{id}/control", {
          id: encodeSegment(id),
        }),
      { method: "PATCH", body: payload }
    ),

  createOverride: (
    workspaceId: string,
    payload: {
      overrideType: string;
      overrideKey: string;
      overrideValue: Record<string, unknown>;
      reason: string;
      expiresInDays?: number;
    }
  ) =>
    adminFetch<EntitlementOverride>(
      () =>
        cpPath(
          "customers",
          "overrides",
          "/api/v1/admin/customers/{workspaceId}/overrides",
          { workspaceId: encodeSegment(workspaceId) }
        ),
      { method: "POST", body: payload }
    ),

  revokeOverride: (workspaceId: string, overrideId: string) =>
    adminFetch<void>(
      () =>
        cpPath(
          "customers",
          "overrideById",
          "/api/v1/admin/customers/{workspaceId}/overrides/{overrideId}",
          {
            workspaceId: encodeSegment(workspaceId),
            overrideId: encodeSegment(overrideId),
          }
        ),
      { method: "DELETE" }
    ),

  addMember: (
    workspaceId: string,
    payload: { email: string; fullName: string; role: string }
  ) =>
    adminFetch<WorkspaceMember>(
      () =>
        cpPath(
          "customers",
          "members",
          "/api/v1/admin/customers/{workspaceId}/members",
          { workspaceId: encodeSegment(workspaceId) }
        ),
      { method: "POST", body: payload }
    ),

  removeMember: (workspaceId: string, membershipId: string) =>
    adminFetch<void>(
      () =>
        cpPath(
          "customers",
          "memberById",
          "/api/v1/admin/customers/{workspaceId}/members/{membershipId}",
          {
            workspaceId: encodeSegment(workspaceId),
            membershipId: encodeSegment(membershipId),
          }
        ),
      { method: "DELETE" }
    ),

  runLifecycleSweep: () =>
    adminFetch<{
      trialsToGrace: number;
      activeToPastDue: number;
      pastDueToGrace: number;
      graceToSuspended: number;
      expiredOverridesRecomputed: number;
    }>(
      () =>
        cpPath(
          "subscriptions",
          "runLifecycleSweep",
          "/api/v1/admin/subscriptions/run-lifecycle-sweep"
        ),
      { method: "POST" }
    ),

  // Manual Payments & Invoices (with File Attachments)
  listInvoices: (status?: string) => {
    const qs = status && status !== "all" ? `?status=${encodeURIComponent(status)}` : "";
    return adminFetch<AdminInvoiceQueueItem[]>(
      () => `${cpPath("invoices", "list", "/api/v1/admin/invoices")}${qs}`
    );
  },

  listPayments: (status?: string) => {
    const qs = status && status !== "all" ? `?status=${encodeURIComponent(status)}` : "";
    return adminFetch<PaymentQueueItem[]>(
      () => `${cpPath("payments", "list", "/api/v1/admin/payments")}${qs}`
    );
  },

  createManualInvoice: (formData: FormData) =>
    adminFetch<InvoiceRecord>(
      () => cpPath("invoices", "createManual", "/api/v1/admin/invoices/manual"),
      {
        method: "POST",
        body: formData,
      }
    ),

  updateManualInvoicePayment: (invoiceId: string, formData: FormData) =>
    adminFetch<InvoiceRecord>(
      () =>
        cpPath(
          "invoices",
          "paymentStatus",
          "/api/v1/admin/invoices/{invoiceId}/payment-status",
          { invoiceId: encodeSegment(invoiceId) }
        ),
      { method: "PATCH", body: formData }
    ),

  getInvoiceAttachmentUrl: (invoiceId: string, download = false) => {
    const proxyPrefix = getServiceProxyPrefix("controlPlane", "/api/cp");
    const ep = cpPath(
      "invoices",
      "attachment",
      "/api/v1/admin/invoices/{invoiceId}/attachment",
      { invoiceId: encodeSegment(invoiceId) }
    );
    return `${proxyPrefix}${ep}${download ? "?download=true" : ""}`;
  },

  getPaymentReceiptUrl: (paymentId: string, download = false) => {
    const proxyPrefix = getServiceProxyPrefix("controlPlane", "/api/cp");
    const ep = cpPath(
      "payments",
      "receipt",
      "/api/v1/admin/payments/{paymentId}/receipt",
      { paymentId: encodeSegment(paymentId) }
    );
    return `${proxyPrefix}${ep}${download ? "?download=true" : ""}`;
  },

  issueCreditNote: (
    invoiceRef: string,
    payload: { amountMinor: number; reason: string }
  ) =>
    adminFetch<{ creditNoteNumber: string }>(
      () =>
        cpPath(
          "invoices",
          "creditNotes",
          "/api/v1/admin/invoices/{invoiceRef}/credit-notes",
          { invoiceRef: encodeSegment(invoiceRef) }
        ),
      { method: "POST", body: payload }
    ),

  // App Nodes (app1/app2)
  listAppNodes: () =>
    adminFetch<AdminAppNode[]>(() =>
      cpPath("appNodes", "list", "/api/v1/admin/app-nodes")
    ),

  createAppNode: (payload: {
    code: string;
    displayName: string;
    regionCode: string;
    launchUrl: string;
    bridgeApiUrl: string;
    maxTenants: number;
    isSelfServeEligible: boolean;
  }) =>
    adminFetch<AdminAppNode>(
      () => cpPath("appNodes", "create", "/api/v1/admin/app-nodes"),
      {
        method: "POST",
        body: payload,
      }
    ),

  updateAppNode: (
    nodeId: string,
    payload: {
      expectedVersion: number;
      displayName?: string;
      launchUrl?: string;
      bridgeApiUrl?: string;
      maxTenants?: number;
      status?: string;
      isSelfServeEligible?: boolean;
      reason: string;
    }
  ) =>
    adminFetch<AdminAppNode>(
      () =>
        cpPath("appNodes", "update", "/api/v1/admin/app-nodes/{nodeId}", {
          nodeId: encodeSegment(nodeId),
        }),
      {
        method: "PATCH",
        body: payload,
      }
    ),

  // Catalog, Tax, Outbox, Staff & Audit
  listCatalogPlans: () =>
    adminFetch<AdminPlanSummary[]>(() =>
      cpPath("catalog", "plans", "/api/v1/admin/catalog/plans")
    ),

  publishPlanVersion: (planCode: string, payload: Record<string, unknown>) =>
    adminFetch<unknown>(
      () =>
        cpPath(
          "catalog",
          "planVersions",
          "/api/v1/admin/catalog/plans/{planCode}/versions",
          { planCode: encodeSegment(planCode) }
        ),
      { method: "POST", body: payload }
    ),

  listTaxRules: () =>
    adminFetch<TaxRule[]>(() =>
      cpPath("catalog", "taxRules", "/api/v1/admin/catalog/tax-rules")
    ),

  upsertTaxRule: (
    countryCode: string,
    payload: {
      currencyCode: "THB" | "INR" | "USD";
      taxName: string;
      rateBps: number;
      isActive: boolean;
      reason: string;
    }
  ) =>
    adminFetch<TaxRule>(
      () =>
        cpPath(
          "catalog",
          "taxRuleByCountry",
          "/api/v1/admin/catalog/tax-rules/{countryCode}",
          { countryCode: encodeSegment(countryCode) }
        ),
      { method: "PUT", body: payload }
    ),

  listOutbox: (status?: string) => {
    const qs = status && status !== "all" ? `?status=${encodeURIComponent(status)}` : "";
    return adminFetch<OutboxEvent[]>(
      () => `${cpPath("outbox", "list", "/api/v1/admin/outbox")}${qs}`
    );
  },

  retryOutbox: (eventId: string) =>
    adminFetch<OutboxEvent>(
      () =>
        cpPath("outbox", "retry", "/api/v1/admin/outbox/{eventId}/retry", {
          eventId: encodeSegment(eventId),
        }),
      {
        method: "POST",
      }
    ),

  relayOutboxNow: () =>
    adminFetch<{
      processed: number;
      delivered: number;
      failed: number;
      deadLetter: number;
    }>(() => cpPath("outbox", "relayNow", "/api/v1/admin/outbox/relay-now"), {
      method: "POST",
    }),

  listStaff: () =>
    adminFetch<AdminUser[]>(() => cpPath("staff", "list", "/api/v1/admin/staff")),

  createStaff: (payload: {
    email: string;
    fullName: string;
    password: string;
    role: AdminRole;
  }) =>
    adminFetch<AdminUser>(
      () => cpPath("staff", "create", "/api/v1/admin/staff"),
      { method: "POST", body: payload }
    ),

  listAuditLogs: (action?: string) => {
    const qs = action ? `?action=${encodeURIComponent(action)}&limit=80` : "?limit=80";
    return adminFetch<{ items: AuditLogItem[]; total: number }>(
      () => `${cpPath("audit", "logs", "/api/v1/admin/audit-logs")}${qs}`
    );
  },

  listApiActivity: (category?: string, limit = 150) => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (category && category !== "all") qs.set("category", category);
    return adminFetch<{ items: ApiActivityItem[]; total: number }>(
      () => `${cpPath("apiActivity", "list", "/api/v1/admin/api-activity")}?${qs}`
    );
  },

  clearApiActivity: () =>
    adminFetch<{ cleared: number }>(
      () => cpPath("apiActivity", "clear", "/api/v1/admin/api-activity"),
      {
        method: "DELETE",
      }
    ),
};
