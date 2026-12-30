import crypto from "node:crypto";
import type { EntitlementJwtClaims } from "./ed25519-verifier";

export interface WsTenantRecord {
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

export interface WsUserRecord {
  workspaceId: string;
  userId: string;
  email: string;
  msOid: string | null;
  fullName: string;
  role: string;
  isActive: boolean;
  updatedAt: string;
}

export interface SimulatedFile {
  id: string;
  name: string;
  sizeBytes: number;
  uploadedBy: string;
  uploadedAt: string;
}

export interface WorkspaceUsageRecord {
  workspaceId: string;
  storageUsedBytes: number;
  fileCount: number;
  activeUsers30d: number;
  ocrPagesMonth: number;
  aiQueriesMonth: number;
  files: SimulatedFile[];
  lastReportedAt: string | null;
}

export interface BridgeEventLogEntry {
  id: string;
  direction: "inbound" | "outbound";
  endpoint: string;
  eventType: string;
  workspaceId: string | null;
  status: "ok" | "rejected" | "deduplicated";
  summary: string;
  timestamp: string;
}

export interface NodeApiActivityEntry {
  id: string;
  timestamp: string;
  direction: "browser->node" | "node->cp" | "cp->node";
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  summary: string;
  detail?: string | null;
}

interface NodeMemoryState {
  tenants: Map<string, WsTenantRecord>;
  users: Map<string, WsUserRecord>;
  usage: Map<string, WorkspaceUsageRecord>;
  revokedUsers: Set<string>;
  revokedWorkspaces: Set<string>;
  seenIdempotencyKeys: Set<string>;
  bridgeEvents: BridgeEventLogEntry[];
  apiActivity: NodeApiActivityEntry[];
}

declare global {
  var __XECTEC_WS_NODE_STATE__: NodeMemoryState | undefined;
}

function getState(): NodeMemoryState {
  if (!globalThis.__XECTEC_WS_NODE_STATE__) {
    globalThis.__XECTEC_WS_NODE_STATE__ = {
      tenants: new Map(),
      users: new Map(),
      usage: new Map(),
      revokedUsers: new Set(),
      revokedWorkspaces: new Set(),
      seenIdempotencyKeys: new Set(),
      bridgeEvents: [],
      apiActivity: [],
    };
  }
  if (!globalThis.__XECTEC_WS_NODE_STATE__.apiActivity) {
    globalThis.__XECTEC_WS_NODE_STATE__.apiActivity = [];
  }
  return globalThis.__XECTEC_WS_NODE_STATE__;
}

export function recordApiActivity(
  entry: Omit<NodeApiActivityEntry, "id" | "timestamp">
): void {
  const state = getState();
  state.apiActivity.unshift({
    ...entry,
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
  });
  if (state.apiActivity.length > 200) {
    state.apiActivity.length = 200;
  }
}

export function clearNodeLogs(): { bridgeEventsCleared: number; apiActivityCleared: number } {
  const state = getState();
  const bridgeEventsCleared = state.bridgeEvents.length;
  const apiActivityCleared = state.apiActivity.length;
  state.bridgeEvents = [];
  state.apiActivity = [];
  return { bridgeEventsCleared, apiActivityCleared };
}

export function recordBridgeEvent(
  entry: Omit<BridgeEventLogEntry, "id" | "timestamp">
): void {
  const state = getState();
  state.bridgeEvents.unshift({
    ...entry,
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
  });
  if (state.bridgeEvents.length > 60) {
    state.bridgeEvents.length = 60;
  }
}

export function checkAndMarkIdempotencyKey(key: string | null): boolean {
  if (!key) return false;
  const state = getState();
  if (state.seenIdempotencyKeys.has(key)) {
    return true;
  }
  state.seenIdempotencyKeys.add(key);
  if (state.seenIdempotencyKeys.size > 2000) {
    const first = state.seenIdempotencyKeys.values().next().value;
    if (first) state.seenIdempotencyKeys.delete(first);
  }
  return false;
}

export function upsertTenantProvision(input: {
  workspaceId: string;
  organizationId: string;
  organizationName: string;
  deploymentMode?: string;
  status: string;
  seatLimit: number;
  storageQuotaBytes: number;
  launchUrl?: string | null;
}): WsTenantRecord {
  const state = getState();
  const existing = state.tenants.get(input.workspaceId);
  const next: WsTenantRecord = {
    workspaceId: input.workspaceId,
    organizationId: input.organizationId,
    organizationName: input.organizationName,
    deploymentMode: input.deploymentMode ?? existing?.deploymentMode ?? "shared_node",
    status: input.status,
    readOnlyMode:
      input.status === "grace_read_only" || input.status === "suspended",
    planCode: existing?.planCode ?? "free",
    planVersion: existing?.planVersion ?? 1,
    snapshotVersion: existing?.snapshotVersion ?? 0,
    seatLimit: input.seatLimit,
    storageQuotaBytes: input.storageQuotaBytes,
    features: existing?.features ?? { workspace_core: true },
    capabilityToken: existing?.capabilityToken ?? null,
    trialEndsAt: existing?.trialEndsAt ?? null,
    periodEndAt: existing?.periodEndAt ?? null,
    launchUrl: input.launchUrl ?? existing?.launchUrl ?? null,
    updatedAt: new Date().toISOString(),
  };
  state.tenants.set(input.workspaceId, next);
  syncWorkspaceRevocationFlag(input.workspaceId, next.status);
  ensureUsageRecord(input.workspaceId);
  return next;
}

export function applyVerifiedEntitlementSnapshot(input: {
  claims: EntitlementJwtClaims;
  capabilityToken: string;
  organizationName?: string;
}): { applied: boolean; tenant: WsTenantRecord; reason?: string } {
  const state = getState();
  const wsId = input.claims.workspace_id;
  const existing = state.tenants.get(wsId);

  // Enforce strict monotonic snapshot_version so out-of-order replays never regress entitlements
  if (existing && input.claims.snapshot_version < existing.snapshotVersion) {
    return {
      applied: false,
      tenant: existing,
      reason: `Ignored stale snapshot v${input.claims.snapshot_version} (current is v${existing.snapshotVersion}).`,
    };
  }

  const next: WsTenantRecord = {
    workspaceId: wsId,
    organizationId: input.claims.org_id,
    organizationName:
      input.organizationName ?? existing?.organizationName ?? "XecTec Workspace",
    deploymentMode: existing?.deploymentMode ?? "shared_node",
    status: input.claims.status,
    readOnlyMode: Boolean(input.claims.read_only_mode),
    planCode: input.claims.plan_code,
    planVersion: input.claims.plan_version,
    snapshotVersion: input.claims.snapshot_version,
    seatLimit: input.claims.seat_limit,
    storageQuotaBytes: input.claims.storage_quota_bytes,
    features: { ...(input.claims.features ?? {}) },
    capabilityToken: input.capabilityToken,
    trialEndsAt: input.claims.trial_ends_at ?? null,
    periodEndAt: input.claims.period_end_at ?? null,
    launchUrl: existing?.launchUrl ?? null,
    updatedAt: new Date().toISOString(),
  };

  state.tenants.set(wsId, next);
  syncWorkspaceRevocationFlag(wsId, next.status);
  ensureUsageRecord(wsId);
  return { applied: true, tenant: next };
}

export function applyLifecycleChange(input: {
  workspaceId: string;
  status: string;
  readOnlyMode: boolean;
}): WsTenantRecord | null {
  const state = getState();
  const existing = state.tenants.get(input.workspaceId);
  syncWorkspaceRevocationFlag(input.workspaceId, input.status);

  if (!existing) {
    // Still track revocation even if tenant hasn't logged into this node yet
    return null;
  }

  const next: WsTenantRecord = {
    ...existing,
    status: input.status,
    readOnlyMode: input.readOnlyMode,
    updatedAt: new Date().toISOString(),
  };
  state.tenants.set(input.workspaceId, next);
  return next;
}

export function syncWorkspaceUser(input: {
  workspaceId: string;
  userId: string;
  email: string;
  msOid?: string | null;
  fullName?: string;
  role: string;
  isActive: boolean;
}): WsUserRecord {
  const state = getState();
  const key = `${input.workspaceId}:${input.userId}`;
  const rec: WsUserRecord = {
    workspaceId: input.workspaceId,
    userId: input.userId,
    email: input.email.toLowerCase(),
    msOid: input.msOid ?? null,
    fullName: input.fullName || input.email,
    role: input.role,
    isActive: input.isActive,
    updatedAt: new Date().toISOString(),
  };
  state.users.set(key, rec);

  if (input.isActive) {
    state.revokedUsers.delete(key);
  } else {
    state.revokedUsers.add(key);
  }

  // Update activeUsers30d floor on usage record
  const usage = ensureUsageRecord(input.workspaceId);
  const activeCount = Array.from(state.users.values()).filter(
    (u) => u.workspaceId === input.workspaceId && u.isActive
  ).length;
  usage.activeUsers30d = Math.max(usage.activeUsers30d, activeCount);
  return rec;
}

function syncWorkspaceRevocationFlag(workspaceId: string, status: string): void {
  const state = getState();
  const lower = status.toLowerCase();
  if (lower === "suspended" || lower === "archived" || lower === "cancelled") {
    state.revokedWorkspaces.add(workspaceId);
  } else {
    state.revokedWorkspaces.delete(workspaceId);
  }
}

export function ensureUsageRecord(workspaceId: string): WorkspaceUsageRecord {
  const state = getState();
  let rec = state.usage.get(workspaceId);
  if (!rec) {
    rec = {
      workspaceId,
      storageUsedBytes: 0,
      fileCount: 0,
      activeUsers30d: 1,
      ocrPagesMonth: 0,
      aiQueriesMonth: 0,
      files: [],
      lastReportedAt: null,
    };
    state.usage.set(workspaceId, rec);
  }
  return rec;
}

export function addSimulatedUpload(
  workspaceId: string,
  fileName: string,
  sizeBytes: number,
  uploadedBy: string
): { file: SimulatedFile; usage: WorkspaceUsageRecord } {
  const usage = ensureUsageRecord(workspaceId);
  const file: SimulatedFile = {
    id: crypto.randomUUID(),
    name: fileName,
    sizeBytes,
    uploadedBy,
    uploadedAt: new Date().toISOString(),
  };
  usage.files.unshift(file);
  usage.storageUsedBytes += sizeBytes;
  usage.fileCount = usage.files.length;
  return { file, usage };
}

export function deleteSimulatedUpload(
  workspaceId: string,
  fileId: string
): WorkspaceUsageRecord {
  const usage = ensureUsageRecord(workspaceId);
  const idx = usage.files.findIndex((f) => f.id === fileId);
  if (idx >= 0) {
    const [removed] = usage.files.splice(idx, 1);
    usage.storageUsedBytes = Math.max(0, usage.storageUsedBytes - removed.sizeBytes);
    usage.fileCount = usage.files.length;
  }
  return usage;
}

export function incrementFeatureCounter(
  workspaceId: string,
  kind: "ocr" | "ai"
): WorkspaceUsageRecord {
  const usage = ensureUsageRecord(workspaceId);
  if (kind === "ocr") usage.ocrPagesMonth += 12;
  if (kind === "ai") usage.aiQueriesMonth += 1;
  return usage;
}

export function markUsageReported(workspaceId: string): void {
  const usage = ensureUsageRecord(workspaceId);
  usage.lastReportedAt = new Date().toISOString();
}

export function getTenant(workspaceId: string): WsTenantRecord | null {
  return getState().tenants.get(workspaceId) ?? null;
}

export function isUserRevoked(workspaceId: string, userId: string): boolean {
  return getState().revokedUsers.has(`${workspaceId}:${userId}`);
}

export function isWorkspaceRevoked(workspaceId: string): boolean {
  return getState().revokedWorkspaces.has(workspaceId);
}

export function getInspectorSnapshot() {
  const state = getState();
  return {
    tenants: Array.from(state.tenants.values()),
    users: Array.from(state.users.values()),
    usage: Array.from(state.usage.values()),
    revokedUsers: Array.from(state.revokedUsers.values()),
    revokedWorkspaces: Array.from(state.revokedWorkspaces.values()),
    bridgeEvents: state.bridgeEvents,
    apiActivity: state.apiActivity,
  };
}
