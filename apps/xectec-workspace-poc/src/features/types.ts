export interface NodeMeta {
  nodeCode: string;
  nodeLabel: string;
  portalUrl: string;
  peerNodeUrl: string | null;
  controlPlaneUrl: string;
}

export interface WorkspaceSessionData {
  workspaceId: string;
  organizationName: string;
  userId: string;
  email: string;
  fullName: string;
  msOid: string;
  memberRole: string;
  nodeCode: string;
  issuedAt: number;
  expiresAt: number;
}

export interface TenantCacheRecord {
  workspaceId: string;
  organizationId: string;
  organizationName: string;
  deploymentMode: string;
  status: string;
  readOnlyMode: boolean;
  planCode: string;
  planVersion: number;
  snapshotVersion: number;
  seatLimit: number;
  storageQuotaBytes: number;
  features: Record<string, boolean>;
  capabilityToken: string | null;
  trialEndsAt: string | null;
  periodEndAt: string | null;
  launchUrl: string | null;
  updatedAt: string;
}

export interface UsageRecord {
  workspaceId: string;
  storageUsedBytes: number;
  fileCount: number;
  activeUsers30d: number;
  ocrPagesMonth: number;
  aiQueriesMonth: number;
  files: Array<{
    id: string;
    name: string;
    sizeBytes: number;
    uploadedBy: string;
    uploadedAt: string;
  }>;
  lastReportedAt: string | null;
}

export interface SessionApiResponse {
  authenticated: boolean;
  node: NodeMeta;
  session?: WorkspaceSessionData;
  tenant?: TenantCacheRecord | null;
  usage?: UsageRecord;
  revocation?: {
    userRevoked: boolean;
    workspaceRevoked: boolean;
  };
  jwtMeta?: {
    verifiedOffline: boolean;
    alg?: string;
    kid?: string;
    cacheHit?: boolean;
    cacheAgeSeconds?: number;
    error?: string;
  } | null;
  decodedClaims?: Record<string, unknown> | null;
}

export interface ResolveApiResponse {
  allowed: boolean;
  reason?: string | null;
  requiresWorkspaceSelection?: boolean;
  workspaces?: Array<{
    workspaceId: string;
    organizationName: string;
    role: string;
    status: string;
    launchUrl?: string | null;
  }>;
  assignedNodeCode?: string | null;
  redirectUrl?: string | null;
  localPeerNodeUrl?: string | null;
  signupUrl?: string | null;
  billingUrl?: string | null;
  organizationName?: string | null;
  status?: string | null;
  detail?: string;
  code?: string;
}

export interface BridgeInspectorResponse {
  node: {
    nodeCode: string;
    nodeLabel: string;
    controlPlaneUrl: string;
    portalUrl: string;
  };
  jwks: {
    loaded: boolean;
    sourceUrl: string;
    fetchedAt: string | null;
    ageSeconds: number | null;
    kids: string[];
  };
  state: {
    tenants: TenantCacheRecord[];
    users: Array<{
      workspaceId: string;
      userId: string;
      email: string;
      msOid: string | null;
      fullName: string;
      role: string;
      isActive: boolean;
      updatedAt: string;
    }>;
    usage: UsageRecord[];
    revokedUsers: string[];
    revokedWorkspaces: string[];
    bridgeEvents: Array<{
      id: string;
      direction: "inbound" | "outbound";
      endpoint: string;
      eventType: string;
      workspaceId: string | null;
      status: "ok" | "rejected" | "deduplicated";
      summary: string;
      timestamp: string;
    }>;
    apiActivity?: Array<{
      id: string;
      timestamp: string;
      direction: "browser->node" | "node->cp" | "cp->node";
      method: string;
      path: string;
      statusCode: number;
      durationMs: number;
      summary: string;
      detail?: string | null;
    }>;
  };
}
