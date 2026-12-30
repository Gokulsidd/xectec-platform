import { getServerNodeConfig } from "./node-config";
import { verifyEntitlementJwtOffline } from "./ed25519-verifier";
import {
  ensureUsageRecord,
  getTenant,
  isUserRevoked,
  isWorkspaceRevoked,
  type WsTenantRecord,
} from "./workspace-store";

export interface GateCheckFailure {
  allowed: false;
  httpStatus: 401 | 402 | 403 | 413;
  gate: "GATE_1_STATUS_REVOCATION" | "GATE_2_READ_ONLY" | "GATE_3_FEATURE_FLAG" | "GATE_4_STORAGE_QUOTA";
  code: string;
  title: string;
  detail: string;
  billingUrl?: string;
  meta?: Record<string, unknown>;
}

export interface GateCheckSuccess {
  allowed: true;
  tenant: WsTenantRecord;
  verifiedOffline: boolean;
  jwksCacheHit: boolean;
}

export type GateCheckResult = GateCheckSuccess | GateCheckFailure;

export const FEATURE_CATALOG: ReadonlyArray<{
  key: string;
  label: string;
  minTier: string;
  description: string;
  isWrite?: boolean;
  counter?: "ocr" | "ai";
}> = [
  {
    key: "workspace_core",
    label: "Core Workspace & Folder Security",
    minTier: "Free",
    description: "Browse folders, preview files, metadata name/date search.",
  },
  {
    key: "workspace_advanced",
    label: "Column Profiles, Collections & Document Share",
    minTier: "Bronze",
    description: "Custom metadata layouts, virtual collections, and share links.",
  },
  {
    key: "ocr_keyword_search",
    label: "OCR & Scanned Keyword Search",
    minTier: "Bronze",
    description: "Full-text OCR extraction across scanned PDFs and images.",
    counter: "ocr",
  },
  {
    key: "document_chat",
    label: "AI Document Chat",
    minTier: "Bronze",
    description: "Conversational Q&A and summaries grounded in workspace documents.",
    counter: "ai",
  },
  {
    key: "reporting",
    label: "Institutional Reporting Suite",
    minTier: "Bronze",
    description: "Multi-dashboard analytics, custom widgets, and dataset exports.",
  },
  {
    key: "ai_classification",
    label: "AI Document Classification & Auto-Filing",
    minTier: "Silver",
    description: "Context-based classification, auto-metadata tagging, and auto-routing.",
    isWrite: true,
    counter: "ai",
  },
  {
    key: "school_integrations",
    label: "School Systems & Student Pack IDP",
    minTier: "Silver",
    description: "SIS/ERP connectors, Student Pack, and Intelligent Document Processing.",
  },
  {
    key: "lms",
    label: "LMS & Knowledge Pack",
    minTier: "Gold",
    description: "Enterprise LMS module and institutional Knowledge Pack.",
  },
  {
    key: "public_chat",
    label: "Public-Facing AI Chat",
    minTier: "Gold",
    description: "External stakeholder Q&A assistant backed by published knowledge.",
    counter: "ai",
  },
];

/**
 * Reusable 4-Gate enforcement middleware matching the locked XecTec architecture:
 * - Gate 1 (403): Tenant active + user/workspace not in revocation set + valid Ed25519 signature
 * - Gate 2 (402): Block write/upload actions when workspace is in GRACE_READ_ONLY
 * - Gate 3 (403): Check plan + override feature flag in verified Ed25519 claims
 * - Gate 4 (413): Check local workspace_storage_usage against storage_quota_bytes
 */
export async function evaluateWorkspaceGates(params: {
  workspaceId: string;
  userId: string;
  requireWrite?: boolean;
  requiredFeatureKey?: string;
  uploadBytes?: number;
}): Promise<GateCheckResult> {
  const { portalUrl } = getServerNodeConfig();
  const billingUrl = `${portalUrl}/billing`;

  // Gate 1a: Instant local revocation checks (populated in <2s by /cp-bridge/v1/*)
  if (isUserRevoked(params.workspaceId, params.userId)) {
    return {
      allowed: false,
      httpStatus: 403,
      gate: "GATE_1_STATUS_REVOCATION",
      code: "USER_REVOKED",
      title: "Workspace Access Revoked",
      detail:
        "Your membership in this workspace was removed or suspended by an administrator. Immediate revocation took effect via /cp-bridge/v1/users/sync.",
      billingUrl,
    };
  }

  const tenant = getTenant(params.workspaceId);
  if (!tenant) {
    return {
      allowed: false,
      httpStatus: 401,
      gate: "GATE_1_STATUS_REVOCATION",
      code: "TENANT_CACHE_EMPTY",
      title: "Workspace Entitlement Not Loaded",
      detail: "Sign in again to fetch a fresh Ed25519 entitlement snapshot from Control Plane.",
    };
  }

  if (
    isWorkspaceRevoked(params.workspaceId) ||
    ["suspended", "archived", "cancelled", "expired", "pending_payment"].includes(
      tenant.status.toLowerCase()
    )
  ) {
    return {
      allowed: false,
      httpStatus: 403,
      gate: "GATE_1_STATUS_REVOCATION",
      code: "WORKSPACE_SUSPENDED",
      title: "Workspace Suspended",
      detail: `Workspace status is '${tenant.status}'. Complete invoice settlement on the Customer Portal to restore immediate access.`,
      billingUrl,
      meta: { status: tenant.status, snapshotVersion: tenant.snapshotVersion },
    };
  }

  // Gate 1b: Offline cryptographic verification of cached Ed25519 capability token
  let jwksCacheHit = true;
  if (tenant.capabilityToken) {
    const check = await verifyEntitlementJwtOffline(tenant.capabilityToken);
    if (!check.valid) {
      return {
        allowed: false,
        httpStatus: 403,
        gate: "GATE_1_STATUS_REVOCATION",
        code: "ENTITLEMENT_TOKEN_INVALID",
        title: "Signed Entitlement Token Invalid",
        detail: check.error,
        billingUrl,
      };
    }
    jwksCacheHit = check.cacheHit;
  }

  // Gate 2: Read-Only Grace Period Guard (402 Payment Required on write/upload)
  if (
    params.requireWrite &&
    (tenant.readOnlyMode || tenant.status.toLowerCase() === "grace_read_only")
  ) {
    return {
      allowed: false,
      httpStatus: 402,
      gate: "GATE_2_READ_ONLY",
      code: "WORKSPACE_READ_ONLY_GRACE",
      title: "Workspace In Read-Only Grace Mode",
      detail:
        "Your trial or billing period ended. You can still view and download existing files, but uploads and write operations are blocked until renewal is settled.",
      billingUrl,
      meta: { status: tenant.status, readOnlyMode: tenant.readOnlyMode },
    };
  }

  // Gate 3: Feature Flag Entitlement Check (403 FEATURE_NOT_IN_PLAN)
  if (params.requiredFeatureKey) {
    const enabled = Boolean(tenant.features[params.requiredFeatureKey]);
    if (!enabled) {
      const def = FEATURE_CATALOG.find((f) => f.key === params.requiredFeatureKey);
      return {
        allowed: false,
        httpStatus: 403,
        gate: "GATE_3_FEATURE_FLAG",
        code: "FEATURE_NOT_IN_PLAN",
        title: `${def?.label ?? params.requiredFeatureKey} Requires ${def?.minTier ?? "Higher"} Plan`,
        detail: `Current plan '${tenant.planCode.toUpperCase()}' (snapshot v${tenant.snapshotVersion}) does not enable '${params.requiredFeatureKey}'. Upgrade in Settings -> Team & Subscription or request a temporary Admin override.`,
        billingUrl,
        meta: {
          planCode: tenant.planCode,
          featureKey: params.requiredFeatureKey,
          requiredTier: def?.minTier ?? "Higher",
          snapshotVersion: tenant.snapshotVersion,
        },
      };
    }
  }

  // Gate 4: Storage Quota Guard (413 Payload Too Large)
  if (typeof params.uploadBytes === "number" && params.uploadBytes > 0) {
    const usage = ensureUsageRecord(params.workspaceId);
    const projected = usage.storageUsedBytes + params.uploadBytes;
    if (projected > tenant.storageQuotaBytes) {
      return {
        allowed: false,
        httpStatus: 413,
        gate: "GATE_4_STORAGE_QUOTA",
        code: "STORAGE_QUOTA_EXCEEDED",
        title: "Workspace Storage Quota Exceeded",
        detail:
          "This upload would exceed your licensed workspace storage quota. Upgrade your plan or request a temporary storage bonus override.",
        billingUrl,
        meta: {
          storageUsedBytes: usage.storageUsedBytes,
          requestedBytes: params.uploadBytes,
          projectedBytes: projected,
          storageQuotaBytes: tenant.storageQuotaBytes,
        },
      };
    }
  }

  return {
    allowed: true,
    tenant,
    verifiedOffline: Boolean(tenant.capabilityToken),
    jwksCacheHit,
  };
}
