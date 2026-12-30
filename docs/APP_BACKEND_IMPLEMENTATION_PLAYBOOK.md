# App Backend (DMS) — Complete Implementation Playbook

> **Audience:** App Workspace / DMS Backend Developers (`.NET` / C#, Python/FastAPI, or Node.js) integrating regional app servers (`app1.onedrive.in/thai`, `app2.onedrive.in/thai`, `app1.onedrive.in/india`) with **XecTec Control Plane**.  
> **Working Reference Code:** Every service and endpoint below is already built and running live in `apps/xectec-workspace-poc/`.

---

## 1. Naming Conventions & Environment Configuration

Follow these exact conventions so your DMS backend interoperates bit-for-bit with Control Plane (`xectec-control-plane`):

### A. Wire Format Conventions
- **HTTP Request/Response JSON bodies:** Strict **`camelCase`** (`workspaceId`, `snapshotVersion`, `readOnlyMode`, `storageQuotaBytes`, `appNodeCode`, `msOid`, `msTid`).
- **Inside the signed `Ed25519` JWT payload (claims):** Strict **`snake_case`** (`workspace_id`, `org_id`, `plan_code`, `snapshot_version`, `read_only_mode`, `seat_limit`, `storage_quota_bytes`, `features`).
- **UUIDs:** UUIDv7 string format (`36` chars, e.g., `"0195a3d2-..."`), minted by Control Plane and stored verbatim in your DMS database.
- **Storage & Currency Units:** Always **integer bytes** for storage (`1 GB = 1073741824`, `1 TB = 1099511627776`). Never use floating-point GB in quota checks.
- **URL Paths:**
  - Outbound calls to Control Plane start with `/api/v1/dp/...` (plus `/.well-known/jwks.json`).
  - Inbound webhooks exposed by your App Backend start with `/cp-bridge/v1/...`.

### B. Required Environment Variables (Per Regional Server)
```env
CONTROL_PLANE_API_URL=https://api.xectec.app
CONTROL_PLANE_ISSUER=xectec-control-plane
BRIDGE_HMAC_SECRET=<exact-64-byte-shared-secret-matching-control-plane>
APP_NODE_CODE=th-app-01          # th-app-01 on app1, th-app-02 on app2, in-app-01 on india app1
PORTAL_BASE_URL=https://portal.xectec.app
REGIONAL_REDIS_URL=redis://...   # Shared Redis for all replicas/microservices in this region
```

### Easy Way to Remember the Two Keys (No Confusion!)

> **How `BRIDGE_HMAC_SECRET` is deployed:** Generate it **once** offline using `python services/xectec-control-plane/scripts/generate_prod_secrets.py` and place the **exact same string** manually into the server-only env / Secret Manager / IIS App Pool config of **both** Control Plane and every regional App Server backend (`app1`, `app2`). **Never** fetch it from an API, and **never** expose it to any browser or `NEXT_PUBLIC_*` / `public/config.json` file.

| Secret / Key | Saved Manually in Env? | Fetched via API? | Who Holds It? | Purpose (Plain English) |
| :--- | :---: | :---: | :--- | :--- |
| **`BRIDGE_HMAC_SECRET`** *(Shared HMAC secret)* | **Yes — BOTH sides** | **Never** | Control Plane + App Server Backend (`app1`/`app2`) | **Tamper-proof sealed envelope for server-to-server calls.** Proves that login checks (`/dp/auth/resolve`), usage reports (`/dp/telemetry/usage`), and push webhooks (`/cp-bridge/v1/*`) genuinely came from our own trusted server within the last 5 minutes and were not altered in transit. |
| **`ENTITLEMENT_SIGNING_PRIVATE_KEY_PEM`** *(`Ed25519` private stamp)* | **Yes — Control Plane ONLY** | **Never** | Control Plane ONLY | **The master wax-seal stamp.** Lets *only* Control Plane mint and sign a tenant's digital license pass (`capabilityToken` listing their plan, storage quota, and enabled features) so nobody can fake a Gold plan. |
| **`Ed25519` Public Key** *(`/.well-known/jwks.json` stencil)* | **No** | **Yes (Automatic)** | Control Plane publishes it openly; App Server fetches & caches it 1h | **The public verification stencil.** Lets every App Server check the Control Plane's wax seal locally in `< 1 ms` offline — so customers keep working smoothly even if Control Plane is rebooting or under maintenance. |

#### Everyday Team Terminology (Quick Glossary)
- **`BRIDGE_HMAC_SECRET`** -> *"bridge shared secret"* / *"HMAC webhook secret"* (e.g., *"Make sure `app1` and Control Plane share the exact same HMAC bridge secret in Key Vault."*)
- **`ENTITLEMENT_SIGNING_PRIVATE_KEY_PEM`** -> *"Ed25519 private signing key"* (e.g., *"Only Control Plane holds the private signing key."*)
- **`/.well-known/jwks.json`** -> *"JWKS public keys"* (e.g., *"Cache the JWKS public key for 1 hour so token checks stay offline."*)
- **`capabilityToken`** -> *"signed entitlement token"* / *"signed license pass"* (e.g., *"Verify the signed entitlement token on login and on every `entitlements` webhook."*)
- **`/cp-bridge/v1/*`** -> *"bridge webhooks"* / *"outbox push callbacks"* (e.g., *"Expose the 4 bridge webhooks behind the regional load balancer."*)
- **`snapshotVersion`** -> *"monotonic snapshot version"* (e.g., *"Reject any entitlement update whose snapshot version is lower than what's already stored."*)

### C. Canonical Feature Flag Keys (`features` map)
| Feature Key | Minimum Tier | What It Controls in DMS |
| :--- | :---: | :--- |
| `workspace_core` | Free | Folders, uploads, preview, metadata name/date search |
| `workspace_advanced` | Bronze | Column profiles, virtual collections, document share |
| `ocr_keyword_search` | Bronze | Full-text OCR extraction & scanned keyword search |
| `document_chat` | Bronze | AI Document Chat |
| `reporting` | Bronze | Multi-dashboard reporting & exports |
| `ai_classification` | Silver | AI context classification, auto-tagging, auto-filing |
| `school_integrations` | Silver | Student Pack, SIS/ERP connectors, IDP |
| `lms` | Gold | Enterprise LMS & Knowledge Pack |
| `public_chat` | Gold | External Public AI Chat |

---

## 2. Database Tables & Shared Redis Keys (Regional State)

### Why We Use This
In production, a region (`app1`) may run **multiple load-balanced replicas** or **multiple federated microservices** (like DFX's 11 APIs). Storing tenant entitlements and revocations in **shared Regional SQL + shared Regional Redis** ensures that when ONE webhook arrives from Control Plane, **every replica and microservice enforces it immediately in `< 1 ms`**.

### A. SQL Tables (Non-Disruptive to Your Existing DMS Schema)

1. **`ws_tenants`** (New thin table — mirrors active tenant entitlements)
   ```sql
   CREATE TABLE ws_tenants (
       workspace_id        VARCHAR(36) PRIMARY KEY,
       organization_id     VARCHAR(36) NOT NULL,
       organization_name   VARCHAR(180) NOT NULL,
       deployment_mode     VARCHAR(32) NOT NULL DEFAULT 'shared_cloud',
       status              VARCHAR(32) NOT NULL,   -- active | trialing | grace_read_only | suspended | pending_payment
       read_only_mode      BOOLEAN NOT NULL DEFAULT FALSE,
       plan_code           VARCHAR(32) NOT NULL DEFAULT 'free',
       plan_version        INT NOT NULL DEFAULT 1,
       snapshot_version    INT NOT NULL DEFAULT 0, -- STRICTLY MONOTONIC!
       seat_limit          INT NOT NULL DEFAULT 1,
       storage_quota_bytes BIGINT NOT NULL,
       features_json       JSONB NOT NULL DEFAULT '{}',
       capability_token    TEXT,                   -- Raw Ed25519 JWT
       updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
   );
   ```

2. **Link Columns on Your Existing DMS `Users` Table** *(Do NOT drop or break your existing `Users` table!)*
   ```sql
   ALTER TABLE users ADD COLUMN cp_user_id VARCHAR(36) UNIQUE;
   ALTER TABLE users ADD COLUMN ms_oid     VARCHAR(64) UNIQUE;
   -- Plus a thin join table if one user can belong to 2+ workspaces:
   CREATE TABLE ws_user_memberships (
       workspace_id  VARCHAR(36) NOT NULL,
       cp_user_id    VARCHAR(36) NOT NULL,
       dms_user_id   VARCHAR(64) NOT NULL, -- FK to your existing DMS Users.Id
       role          VARCHAR(32) NOT NULL, -- org_owner | org_admin | member
       is_active     BOOLEAN NOT NULL DEFAULT TRUE,
       updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
       PRIMARY KEY (workspace_id, cp_user_id)
   );
   ```

3. **`workspace_storage_usage`** (Real-time byte meter for Gate 4 & Telemetry)
   ```sql
   CREATE TABLE workspace_storage_usage (
       workspace_id       VARCHAR(36) PRIMARY KEY,
       storage_used_bytes BIGINT NOT NULL DEFAULT 0,
       file_count         INT NOT NULL DEFAULT 0,
       active_users_30d   INT NOT NULL DEFAULT 0,
       ocr_pages_month    INT NOT NULL DEFAULT 0,
       ai_queries_month   INT NOT NULL DEFAULT 0,
       updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
   );
   ```

### B. Shared Regional Redis Key Naming Conventions
| Redis Key Pattern | Value / Type | TTL | Purpose |
| :--- | :--- | :---: | :--- |
| `xectec:jwks:cache` | JSON JWKS payload | `3600s` (1h) | Shared public `Ed25519` keys from `/.well-known/jwks.json` |
| `xectec:tenant:{workspaceId}` | JSON `ws_tenants` snapshot | `3600s` | `< 1 ms` read path for the 4 Enforcement Gates |
| `xectec:revoked:ws:{workspaceId}` | `"1"` | Persistent (del on reactivate) | Instant `< 2s` workspace suspension lockout |
| `xectec:revoked:user:{workspaceId}:{cpUserId}` | `"1"` | Persistent (del on re-add) | Instant `< 2s` user removal lockout |
| `xectec:bridge:idem:{idempotencyKey}` | `"1"` | `86400s` (24h) | Deduplicates retried `/cp-bridge/v1/*` webhooks |
| `xectec:lock:telemetry:{appNodeCode}` | `"1"` | `300s` | Ensures only ONE replica pushes usage telemetry per cycle |

---

## 3. Exact Services to Build (7 Clean Modules)

---

### Service 1: `BridgeHmacService`
- **Why we use this:** Proves every server-to-server call between Control Plane and App Server is authentic, untampered, and fresh (not a replayed old request).
- **What it does:**
  - **Signing outbound calls (`Sign(rawBodyBytes)`):**
    1. `timestamp = current Unix epoch seconds as string` (e.g. `"1798568000"`)
    2. `message = utf8(timestamp + ".") + rawBodyBytes`
    3. `signature = lowercase_hex(HMAC_SHA256(BRIDGE_HMAC_SECRET, message))`
    4. Attach headers: `X-XecTec-Timestamp`, `X-XecTec-Signature`, `Content-Type: application/json`.
  - **Verifying inbound webhooks (`Verify(request)`):**
    1. Require both `X-XecTec-Timestamp` and `X-XecTec-Signature` headers -> else return `401`.
    2. Check `abs(now_unix - int(timestamp)) <= 300` (5-minute replay window) -> else return `401`.
    3. Read **exact raw request body bytes** (do NOT re-serialize parsed JSON!).
    4. Recompute expected HMAC and compare with **constant-time equality** (`CryptographicOperations.FixedTimeEquals` in C# / `hmac.compare_digest` in Python / `crypto.timingSafeEqual` in Node) -> else return `401`.
- **Reference:** `apps/xectec-workspace-poc/src/lib/bridge-hmac.ts`.

---

### Service 2: `Ed25519JwksVerifierService`
- **Why we use this:** Allows your App Server to cryptographically verify a tenant's plan, quota, and features **offline in `< 1 ms`** without calling Control Plane on every click — keeping DMS alive even if Control Plane is rebooting.
- **What it does:**
  1. Split JWT into `header.payload.signature`.
  2. Decode header JSON -> **strictly require `alg === "EdDSA"`** (reject `none`, `HS256`, `RS256`!).
  3. Look up `header.kid` in cached JWKS (`GET {CONTROL_PLANE_API_URL}/.well-known/jwks.json`, 1h cache).
     - If cache is empty, expired, or `kid` is unknown -> fetch `/.well-known/jwks.json` once.
     - If Control Plane is unreachable during refresh -> fall back to previously cached key so users stay online.
  4. Verify Ed25519 signature using the JWK's 32-byte raw public key `x` (`kty: "OKP"`, `crv: "Ed25519"`).
     - If verification fails on a cached key -> refresh `/.well-known/jwks.json` **once** and retry (auto-heals key rotations).
  5. Validate `claims.iss === "xectec-control-plane"` and `claims.exp > now_unix - 30` (30s clock skew).
- **Exact JWT Claims Shape (`snake_case`):**
  ```json
  {
    "iss": "xectec-control-plane",
    "sub": "0195a3d2-...",
    "iat": 1798568000,
    "exp": 1798654400,
    "workspace_id": "0195a3d2-...",
    "org_id": "0195a3d1-...",
    "plan_code": "silver",
    "plan_version": 1,
    "snapshot_version": 4,
    "status": "active",
    "read_only_mode": false,
    "seat_limit": 25,
    "storage_quota_bytes": 1099511627776,
    "features": {
      "workspace_core": true,
      "workspace_advanced": true,
      "ocr_keyword_search": true,
      "document_chat": true,
      "reporting": true,
      "ai_classification": true,
      "school_integrations": true,
      "lms": false,
      "public_chat": false
    },
    "trial_ends_at": null,
    "period_end_at": "2027-12-30T00:00:00+00:00"
  }
  ```
- **Reference:** `apps/xectec-workspace-poc/src/lib/ed25519-verifier.ts`.

---

### Service 3: `AuthResolveService` (Exposes `POST /api/auth/resolve` to DFX Frontend)
- **Why we use this:** Microsoft login proves *who* the user is; this endpoint asks Control Plane *whether they belong to a workspace on THIS regional node* and fetches their fresh `Ed25519` license pass.
- **Inbound Request (from DFX Frontend):**
  - Header: `Authorization: Bearer <MICROSOFT_ENTRA_TOKEN>`
  - Optional Body: `{ "workspaceId": "019..." }` (passed on second call if user picked from multi-workspace modal)
- **Outbound Call (to Control Plane):**
  - `POST {CONTROL_PLANE_API_URL}/api/v1/dp/auth/resolve`
  - Headers: `X-XecTec-Timestamp`, `X-XecTec-Signature`, `Content-Type: application/json`
  - Payload:
    ```json
    {
      "email": "director@siamacademy.ac.th",
      "msOid": "84e6f1a1-...",
      "msTid": "9188040d-...",
      "fullName": "Dr. Niran S.",
      "appNodeCode": "th-app-02",
      "workspaceId": null
    }
    ```
- **Handling All 6 Control Plane Responses:**
  1. `allowed: false, reason: "NO_WORKSPACE"` -> return `{ allowed: false, reason, signupUrl }` to DFX Frontend.
  2. `allowed: false, reason: "WRONG_NODE"` -> return `{ allowed: false, reason, assignedNodeCode, redirectUrl }` so DFX redirects to the right node.
  3. `allowed: false, reason: "WORKSPACE_PENDING_PAYMENT"` or `"WORKSPACE_SUSPENDED"` or `"USER_SUSPENDED"` -> return `{ allowed: false, reason, billingUrl }` so DFX shows the billing recovery CTA.
  4. `allowed: true, requiresWorkspaceSelection: true` -> return `{ allowed: true, requiresWorkspaceSelection: true, workspaces: [...] }` for org picker.
  5. `allowed: true` with `capabilityToken`:
     - Verify `capabilityToken` via `Ed25519JwksVerifierService`.
     - Upsert `ws_tenants` (if `snapshot_version >= stored`) and auto-link/upsert user in your existing DMS `Users` table (`cp_user_id` + `ms_oid`).
     - Update Regional Redis (`xectec:tenant:{workspaceId}`).
     - Return `{ allowed: true, workspaceId, organizationName, memberRole, entitlements: { planCode, status, readOnlyMode, seatLimit, storageQuotaBytes, features } }` to DFX Frontend!
- **Reference:** `apps/xectec-workspace-poc/src/app/api/auth/resolve/route.ts`.

---

### Service 4: `CpBridgeWebhookController` (Exposes All 4 `/cp-bridge/v1/*` Endpoints)
- **Why we use this:** Gives real-time (`< 2s`) sync from Control Plane Outbox when Admin verifies payments, grants add-ons, removes users, or suspends overdue accounts — even while users are already logged in.
- **Common Pipeline for All 4 Endpoints:**
  1. Call `BridgeHmacService.Verify(request)` -> reject `401` on failure.
  2. Check Redis `xectec:bridge:idem:{Idempotency-Key}` -> if already exists, return `200 { "status": "deduplicated" }`.
  3. Execute endpoint logic atomically in SQL + Regional Redis.
  4. Mark `xectec:bridge:idem:{Idempotency-Key}` in Redis (TTL 24h) and return `200 OK`.

#### Endpoint 4.1: `POST /cp-bridge/v1/workspaces`
- **Payload:**
  ```json
  {
    "workspaceId": "0195a3d2-...",
    "organizationId": "0195a3d1-...",
    "organizationName": "Siam International Academy",
    "deploymentMode": "shared_cloud",
    "status": "active",
    "seatLimit": 25,
    "storageQuotaBytes": 1099511627776,
    "launchUrl": "https://app2.onedrive.in/thai"
  }
  ```
- **Action:** Upsert `ws_tenants` + ensure `workspace_storage_usage` row exists (`0` bytes) + clear revocation key if `status == "active"`.

#### Endpoint 4.2: `PUT /cp-bridge/v1/workspaces/{workspaceId}/entitlements`
- **Payload:**
  ```json
  {
    "workspaceId": "0195a3d2-...",
    "snapshotVersion": 5,
    "status": "active",
    "readOnlyMode": false,
    "seatLimit": 30,
    "storageQuotaBytes": 1319413953331,
    "features": { "workspace_core": true, "ocr_keyword_search": true, "lms": true },
    "capabilityToken": "<Ed25519-JWT>"
  }
  ```
- **Action:**
  1. Verify `capabilityToken` via `Ed25519JwksVerifierService` -> return `400` if invalid or `claims.workspace_id != workspaceId`.
  2. **Monotonic Guard:** Update SQL `WHERE workspace_id = :id AND snapshot_version <= :incomingVersion`. If incoming is older than stored, ignore safely and return `200 { "status": "stale_ignored" }`.
  3. Write updated tenant JSON to Regional Redis `xectec:tenant:{workspaceId}`.

#### Endpoint 4.3: `POST /cp-bridge/v1/workspaces/{workspaceId}/users/sync`
- **Payload:**
  ```json
  {
    "workspaceId": "0195a3d2-...",
    "userId": "0195a3d9-...",
    "email": "teacher@siamacademy.ac.th",
    "msOid": "84e6f1a1-...",
    "fullName": "Teacher Somchai",
    "role": "member",
    "isActive": false
  }
  ```
- **Action:**
  - If `isActive === true`: Upsert into existing DMS `Users` table (match `cp_user_id` or `LOWER(email)`), upsert `ws_user_memberships`, and `DEL xectec:revoked:user:{workspaceId}:{userId}`.
  - If `isActive === false`: Soft-disable (`is_active = false`, **never hard-delete**!) in DMS `Users`/`ws_user_memberships` AND `SET xectec:revoked:user:{workspaceId}:{userId} "1"` in Redis.

#### Endpoint 4.4: `POST /cp-bridge/v1/workspaces/{workspaceId}/lifecycle`
- **Payload:**
  ```json
  {
    "workspaceId": "0195a3d2-...",
    "status": "suspended",
    "readOnlyMode": true,
    "reason": "Overdue invoice INV-2026-000142"
  }
  ```
- **Action:**
  - Update `ws_tenants.status` and `read_only_mode` + refresh Redis `xectec:tenant:{workspaceId}`.
  - If `status` in `("suspended", "archived", "cancelled")`: `SET xectec:revoked:ws:{workspaceId} "1"`.
  - Else: `DEL xectec:revoked:ws:{workspaceId}`.

---

### Service 5: `EntitlementGateMiddleware` (The 4 Runtime Enforcement Gates)
- **Why we use this:** Enforces subscription limits automatically on every DMS API request with `< 1 ms` latency using Regional Redis (falling back to SQL on cache miss).
- **Execution Order (Strict — Run on Every Authenticated DMS Endpoint):**

| Order | Gate Check | Block Condition | HTTP Status | Error `code` | Required JSON Fields |
| :---: | :--- | :--- | :---: | :--- | :--- |
| **1a** | User Revocation | Redis `EXISTS xectec:revoked:user:{wsId}:{cpUserId}` | **`403`** | `USER_REVOKED` | `{ code, title, detail }` |
| **1b** | Workspace Status | Redis `EXISTS xectec:revoked:ws:{wsId}` OR `status ∈ {suspended, archived, pending_payment}` | **`403`** | `WORKSPACE_SUSPENDED` | `{ code, title, detail, billingUrl }` |
| **2** | Read-Only Grace | Endpoint is a **write/upload/delete** AND (`readOnlyMode === true` OR `status === "grace_read_only"`) | **`402`** | `WORKSPACE_READ_ONLY_GRACE` | `{ code, title, detail, billingUrl }` |
| **3** | Feature Flag | Endpoint requires `featureKey` AND `tenant.features[featureKey] !== true` | **`403`** | `FEATURE_NOT_IN_PLAN` | `{ code, title, detail, featureKey, planCode, billingUrl }` |
| **4** | Storage Quota | Upload endpoint AND `storageUsedBytes + uploadBytes > storageQuotaBytes` | **`413`** | `STORAGE_QUOTA_EXCEEDED` | `{ code, title, detail, storageUsedBytes, storageQuotaBytes, requestedBytes, billingUrl }` |

- **Reference:** `apps/xectec-workspace-poc/src/lib/enforcement-gates.ts`.

---

### Service 6: `UsageTelemetryBackgroundJob`
- **Why we use this:** Control Plane does not store files, so your DMS periodically reports real disk consumption to power customer/admin storage bars and 85%/100% alerts.
- **What it does:**
  1. Runs every **15–30 minutes** on a timer.
  2. Acquires Redis lock `SET xectec:lock:telemetry:{APP_NODE_CODE} 1 NX EX 300` (so only 1 replica reports in a load-balanced farm).
  3. Queries `workspace_storage_usage` for all active workspaces on this node.
  4. Sends HMAC-signed `POST {CONTROL_PLANE_API_URL}/api/v1/dp/telemetry/usage`:
     ```json
     {
       "appNodeCode": "th-app-02",
       "metrics": [
         {
           "workspaceId": "0195a3d2-...",
           "storageUsedBytes": 912680550400,
           "fileCount": 14820,
           "activeUsers30d": 18,
           "ocrPagesMonth": 4200,
           "aiQueriesMonth": 610
         }
       ]
     }
     ```
- **Reference:** `apps/xectec-workspace-poc/src/app/api/gates/telemetry/route.ts`.

---

## 4. End-to-End Sample Scenario (Step-by-Step Trace)

**Scenario:** *Bangkok Prep School buys **Silver** (10 seats, 1 TB) on Portal -> Finance assigns **`th-app-02`** -> Principal tries **`app1`** by mistake -> uploads 900 GB -> Ops grants a 14-day **LMS** add-on -> later Ops suspends for overdue renewal.*

1. **Finance approves payment in Admin (`th-app-02` selected):**
   - Control Plane Outbox Worker pushes 3 HMAC-signed webhooks to `app2.onedrive.in/thai`:
     - `POST /cp-bridge/v1/workspaces` -> `app2` inserts `ws_tenants` (`status="active"`, `storage_quota_bytes=1099511627776`).
     - `POST /cp-bridge/v1/workspaces/{id}/users/sync` -> `app2` creates Principal's row in DMS `Users` linked with `cp_user_id`.
     - `PUT /cp-bridge/v1/workspaces/{id}/entitlements` (`snapshotVersion=1`) -> `app2` verifies `Ed25519` JWT offline, stores `features` (`ai_classification=true`, `lms=false`) in SQL + Redis.
2. **Principal accidentally visits `app1.onedrive.in/thai`:**
   - `app1` validates Microsoft `/common` token -> calls Control Plane `POST /api/v1/dp/auth/resolve` (`appNodeCode="th-app-01"`).
   - Control Plane returns `{ allowed: false, reason: "WRONG_NODE", assignedNodeCode: "th-app-02", redirectUrl: "https://app2.onedrive.in/thai" }`.
   - DFX Frontend redirects cleanly to `app2`!
3. **Principal signs into `app2` and uploads 900 GB of files:**
   - Gate 1 (`active`), Gate 2 (`readOnlyMode=false`), Gate 4 (`900 GB <= 1 TB`) all pass in `< 1 ms` from Redis -> `201 Created`.
   - 15 mins later, `UsageTelemetryBackgroundJob` pushes `storageUsedBytes=966367641600` to `/api/v1/dp/telemetry/usage` -> Control Plane flags `storagePct=88`, `alertLevel="warn_85"` in Admin & Customer Console.
4. **Principal clicks LMS tab (Gold-only feature):**
   - Gate 3 checks `tenant.features.lms === false` -> returns `HTTP 403 { "code": "FEATURE_NOT_IN_PLAN", "featureKey": "lms" }`.
   - DFX Axios interceptor displays *"LMS requires Gold Plan — Upgrade or contact Sales"*.
5. **Ops grants a 14-day LMS pilot override in Admin:**
   - Control Plane compiles `snapshotVersion=2` (`lms: true`), signs new `Ed25519` JWT, pushes `PUT /cp-bridge/v1/workspaces/{id}/entitlements` to `app2`.
   - `app2` verifies `Ed25519`, confirms `2 >= 1`, updates SQL + Redis -> **LMS works immediately across all `app2` replicas!** (And auto-reverts to `lms: false` in `snapshotVersion=3` after 14 days.)
6. **Months later, Ops clicks Suspend for an unpaid renewal:**
   - Control Plane pushes `POST /cp-bridge/v1/workspaces/{id}/lifecycle` (`status="suspended"`, `readOnlyMode=true`) to `app2`.
   - `app2` runs `SET xectec:revoked:ws:{id} "1"` in Redis.
   - On the Principal's very next click (`< 2s`), Gate 1 returns `HTTP 403 { "code": "WORKSPACE_SUSPENDED", "billingUrl": "https://portal.xectec.app/billing" }`.
   - DFX locks the screen and links straight to `/billing` so the Principal can submit their transfer reference and restore access!
