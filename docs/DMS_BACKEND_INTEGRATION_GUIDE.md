# XecTec App Workspace / DMS Backend Integration Guide

This handoff guide documents the **exact wire protocol** between the **XecTec Control Plane (`xectec-control-plane`)** and any regional **App Workspace / DMS Backend** (e.g., `.NET` / FastAPI / Node running at `app1.onedrive.in/thai`, `app2.onedrive.in/thai`, `app1.onedrive.in/india`).

A live, runnable reference implementation of every single requirement below is included in this repository at **`apps/xectec-workspace-poc/`**.

---

## 1. Architectural Ownership Split

| Concern | Owner | Notes |
| :--- | :--- | :--- |
| **Microsoft Login (`/common`) & MSAL Session** | **App Workspace** | Supports both Work M365 and Personal Microsoft accounts (`@gmail.com`, `@hotmail.com`) via `https://login.microsoftonline.com/common`. |
| **Tenant Registry, Regional Node Assignment (`app1`/`app2`), Plans, Invoices, Seat Limits & Overrides** | **Control Plane** | Single source of truth. No per-tenant DNS subdomains; routing is driven by `app_nodes`. |
| **Documents, Folders, OCR Index, AI Chat, Storage Metering** | **App Workspace** | Enforces 4 Gates locally using cached `Ed25519` entitlements; reports storage/OCR/AI counts back periodically. |
| **UUID Identity Continuity** | **Shared** | `workspace_id`, `organization_id`, and `user_id` (UUIDv7) are minted by Control Plane and mirrored verbatim into `ws_tenants` and `ws_users`. |

---

## 2. Shared Service Authentication (`HMAC-SHA256`)

All server-to-server requests in **both directions** (`App Node -> Control Plane /api/v1/dp/*` and `Control Plane Outbox -> App Node /cp-bridge/v1/*`) use identical HMAC signing with a shared secret (`BRIDGE_HMAC_SECRET`):

### Headers
- `Content-Type: application/json`
- `X-XecTec-Timestamp`: Unix epoch seconds as ASCII integer string (e.g. `"1798562000"`)
- `X-XecTec-Signature`: Lowercase hex digest of:
  ```text
  HMAC_SHA256(BRIDGE_HMAC_SECRET, utf8(timestamp + ".") + raw_request_body_bytes)
  ```
- `Idempotency-Key` (sent on all Control Plane -> App Node webhooks): deduplicate replayed deliveries and return `200 OK`.

### Mandatory Replay & Constant-Time Rules
1. Reject requests where `abs(now_unix - int(X-XecTec-Timestamp)) > 300` (5-minute replay window) with `HTTP 401`.
2. Compare hex digests with a constant-time equality function (`CryptographicOperations.FixedTimeEquals` in .NET, `hmac.compare_digest` in Python, `crypto.timingSafeEqual` in Node).
3. Reference implementation: `apps/xectec-workspace-poc/src/lib/bridge-hmac.ts`.

---

## 3. Login Flow (`POST /api/v1/dp/auth/resolve`)

After Microsoft `/common` login succeeds inside the App Workspace and yields `(email, ms_oid, ms_tid, full_name)`, your backend calls Control Plane:

**Request (`HMAC-signed`):**
```http
POST {CONTROL_PLANE_URL}/api/v1/dp/auth/resolve
Content-Type: application/json
X-XecTec-Timestamp: 1798562000
X-XecTec-Signature: <hex>

{
  "email": "principal@school.ac.th",
  "msOid": "84e6f1a1-...",
  "msTid": "9188040d-...",
  "fullName": "Dr. Niran S.",
  "appNodeCode": "th-app-01",
  "workspaceId": null
}
```

### Required Handling for All 6 Response Outcomes

| Outcome | Control Plane Payload | Required App Workspace Behavior |
| :--- | :--- | :--- |
| **1. Allowed** | `allowed: true`, `capabilityToken`, `workspaceId`, `userId`, `memberRole`, `status`, `readOnlyMode`, `snapshotVersion` | Verify `capabilityToken` offline with cached `Ed25519` JWKS, upsert `ws_tenants` & `ws_users`, and establish the user's app session. |
| **2. Multi-Workspace Picker** | `allowed: true`, `requiresWorkspaceSelection: true`, `workspaces: [...]` | Render org switcher modal; re-call `/api/v1/dp/auth/resolve` passing the chosen `workspaceId`. |
| **3. Wrong Regional Node** | `allowed: false`, `reason: "WRONG_NODE"`, `redirectUrl` | Gracefully redirect the browser to `redirectUrl` (e.g., `app1.onedrive.in/thai` -> `app2.onedrive.in/thai`). |
| **4. Pending Payment** | `allowed: false`, `reason: "WORKSPACE_PENDING_PAYMENT"`, `billingUrl` | Show clear pending-payment screen with CTA linking to `billingUrl`. |
| **5. Suspended** | `allowed: false`, `reason: "WORKSPACE_SUSPENDED"` or `"USER_SUSPENDED"`, `billingUrl` | Block app entry and link org owners to `billingUrl` recovery door. |
| **6. No Workspace** | `allowed: false`, `reason: "NO_WORKSPACE"`, `signupUrl` | Show onboarding CTA linking to `signupUrl`. |

Reference implementation: `apps/xectec-workspace-poc/src/app/api/auth/resolve/route.ts`.

---

## 4. Offline `Ed25519` (`EdDSA`) Entitlement Verification

1. Fetch Control Plane's RFC 7517 public key set from `GET {CONTROL_PLANE_URL}/.well-known/jwks.json` (cache for 1 hour).
   - Key format: `kty: "OKP"`, `crv: "Ed25519"`, `alg: "EdDSA"`, `kid`, `x` (base64url raw 32-byte Ed25519 public key).
2. On every token received (from `/dp/auth/resolve` or `/cp-bridge/v1/workspaces/{id}/entitlements`):
   - **Pin algorithm strictly to `EdDSA`** (reject `none`, `HS256`, `RS256`).
   - Match `kid` in local JWKS cache; if unknown, refresh JWKS **once** (zero-downtime key rotation).
   - Validate `iss === "xectec-control-plane"` and `exp > now - 30s`.
   - Enforce **monotonic `snapshot_version`**: ignore any payload whose `snapshot_version < stored.snapshot_version`.
3. Because verification is asymmetric and cached, your App Workspace continues enforcing plan entitlements with **0 ms Control Plane latency** even during Control Plane maintenance.

Reference implementation: `apps/xectec-workspace-poc/src/lib/ed25519-verifier.ts`.

---

## 5. Required Inbound Webhook Endpoints (`/cp-bridge/v1/*`)

Control Plane's transactional Outbox worker (`xectec-worker`) pushes signed HMAC webhooks with exponential backoff to each node's configured `bridge_api_url`. Implement these 4 idempotent endpoints:

### 1. Provision Workspace
`POST /cp-bridge/v1/workspaces`
```json
{
  "workspaceId": "019...",
  "organizationId": "019...",
  "organizationName": "Siam International School",
  "deploymentMode": "shared_node",
  "status": "active",
  "seatLimit": 25,
  "storageQuotaBytes": 1099511627776,
  "launchUrl": "https://app1.onedrive.in/thai"
}
```
Action: Idempotently create/update `ws_tenants` and initialize root folder / storage row.

### 2. Push Verified Entitlement Snapshot
`PUT /cp-bridge/v1/workspaces/{workspaceId}/entitlements`
```json
{
  "workspaceId": "019...",
  "snapshotVersion": 4,
  "status": "active",
  "readOnlyMode": false,
  "seatLimit": 30,
  "storageQuotaBytes": 1099511627776,
  "features": {
    "workspace_core": true,
    "ocr_keyword_search": true,
    "document_chat": true,
    "reporting": true,
    "ai_classification": true,
    "school_integrations": true,
    "lms": false,
    "public_chat": false
  },
  "capabilityToken": "<Ed25519-JWT>"
}
```
Action: Verify HMAC -> verify `capabilityToken` offline with Ed25519 JWKS -> enforce `claims.workspace_id == workspaceId` -> enforce monotonic `snapshotVersion` -> update `ws_tenants`.

### 3. Sync or Immediately Revoke User
`POST /cp-bridge/v1/workspaces/{workspaceId}/users/sync`
```json
{
  "workspaceId": "019...",
  "userId": "019...",
  "email": "teacher@school.ac.th",
  "msOid": "84e6f1a1-...",
  "fullName": "Teacher Somchai",
  "role": "member",
  "isActive": false
}
```
Action: Upsert `ws_users`. When `isActive === false`, add `(workspaceId, userId)` to your fast Redis/in-memory revocation set so active sessions are blocked in `< 2 seconds`.

### 4. Instant Lifecycle Transition (Grace Read-Only / Suspend / Reactivate)
`POST /cp-bridge/v1/workspaces/{workspaceId}/lifecycle`
```json
{
  "workspaceId": "019...",
  "status": "suspended",
  "readOnlyMode": true,
  "reason": "Overdue invoice INV-2026-000142"
}
```
Action: Update `ws_tenants.status`, `ws_tenants.read_only_mode`, and workspace revocation set immediately.

Reference implementations: `apps/xectec-workspace-poc/src/app/cp-bridge/v1/`.

---

## 6. The 4 Mandatory Runtime Enforcement Gates

Wrap your DMS API routes with a single middleware pipeline executing in this exact order:

1. **Gate 1 — Active Status & Revocation (`HTTP 403`)**
   - Reject with `USER_REVOKED` if `(workspaceId, userId)` is revoked.
   - Reject with `WORKSPACE_SUSPENDED` if `status ∈ {suspended, archived, cancelled, expired, pending_payment}`.
   - Verify cached `Ed25519` token signature/expiry offline.
2. **Gate 2 — Read-Only Grace Guard (`HTTP 402 Payment Required`)**
   - On write/upload/delete/edit endpoints, reject with `WORKSPACE_READ_ONLY_GRACE` when `read_only_mode === true` or `status === "grace_read_only"`.
   - Allow read/preview/download endpoints so customers retain access to their documents while renewing.
3. **Gate 3 — Plan & Override Feature Flag (`HTTP 403`)**
   - Check `features[featureKey] === true` (`workspace_core`, `workspace_advanced`, `ocr_keyword_search`, `document_chat`, `reporting`, `ai_classification`, `school_integrations`, `lms`, `public_chat`).
   - Reject with `FEATURE_NOT_IN_PLAN` when false.
4. **Gate 4 — Storage Quota Guard (`HTTP 413 Payload Too Large`)**
   - Before persisting an uploaded file, verify `storage_used_bytes + upload_bytes <= storage_quota_bytes`.
   - Reject with `STORAGE_QUOTA_EXCEEDED` when exceeded.

Reference implementation: `apps/xectec-workspace-poc/src/lib/enforcement-gates.ts`.

---

## 7. Periodic Usage Telemetry (`POST /api/v1/dp/telemetry/usage`)

Every 15–30 minutes (or after large uploads), push a batched HMAC-signed telemetry report per regional node:

```json
{
  "appNodeCode": "th-app-01",
  "metrics": [
    {
      "workspaceId": "019...",
      "storageUsedBytes": 912680550400,
      "fileCount": 14820,
      "activeUsers30d": 18,
      "ocrPagesMonth": 4200,
      "aiQueriesMonth": 610
    }
  ]
}
```
Control Plane updates customer/admin usage meters and computes `alertLevel` (`none`, `warn_85`, `limit_100`).

---

## 8. Hybrid In-App `Settings -> Team & Subscription`

Daily org administration (inviting teammates, checking seat/storage meters, requesting plan upgrades, submitting bank/PromptPay/PO invoice references) works **inside your App Workspace** by reverse-proxying a narrow allowlist (`/api/v1/console/*`, `/api/v1/billing/*`, `/api/v1/auth/*`) to Control Plane via a same-origin BFF proxy.

- Keep `https://portal.xectec.app/billing` linked as the always-open recovery door when a workspace is `PENDING_PAYMENT` or `SUSPENDED`.
- Reference BFF proxy & UI:
  - `apps/xectec-workspace-poc/src/app/api/cp/[...path]/route.ts`
  - `apps/xectec-workspace-poc/src/features/settings/embedded-settings-panel.tsx`
