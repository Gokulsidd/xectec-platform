# XecTec Platform — Scope Split Summary for Tech Lead (Plain English)

A concise, plain-English breakdown of **what is already built and ready on our side** (`xectec-portal`, `xectec-admin`, `xectec-control-plane`, plus the working POC) versus **what the App Workspace / DMS Backend team needs to plug in** to go live together.

---

## 1. Quick 30-Second Summary (What You Can Tell Your Lead)

- **Our side (`xectec-platform`) already handles 100% of the business, registration, billing, and subscription control layer** — pricing, Personal vs. School/Business signup, team invites, VAT/GST invoices, reference-only Maker-Checker payment verification, `app1`/`app2` regional server capacity assignment, temporary add-on overrides, dunning/suspension automation, audit logs, and Docker production deployment.
- **We also built a runnable reference App Workspace (`apps/xectec-workspace-poc`)** proving the exact login, offline `Ed25519` license check, webhook push, storage limit, and in-app settings protocol live on `app1 (:3011)` and `app2 (:3012)`.
- **The App Workspace / DMS Backend team does NOT need to build any billing, invoicing, pricing, or admin UI.** They only need to implement **6 lightweight integration pieces** (calling 1 login check, verifying our signed license pass offline, exposing 4 webhook endpoints, enforcing 4 local API gates, pushing periodic storage counts, and proxying in-app Settings).

---

## 2. What Is Already Covered on Our Side (100% Built & Tested)

### A. Customer Portal (`xectec-portal`)
- **Live DB-Versioned Pricing (`/pricing`):** Exact `xectec-web` design wired live to PostgreSQL across `THB ฿` (7% VAT), `INR ₹` (18% GST), and `USD $`. Zero hardcoded JSON files.
- **Separated Registration (`/signup`):**
  - **Personal / Individual track:** Solo users sign in with Microsoft (including personal `@gmail.com`/`@hotmail.com`) or Email OTP -> no company name, tax ID, or invoice -> instant Free workspace launch.
  - **School / Business track:** Organization setup, seat sizing, live VAT/GST quote preview, instant 14-day Bronze Free Trial, or Silver/Paid auto-invoicing with inline Bank/PromptPay/PO payment reference submission (no S3 required).
- **Teammate Onboarding (`/join`):** 1-screen tokenized invite acceptance with concurrency-safe seat limit locking (`SELECT ... FOR UPDATE`).
- **Customer Console & Recovery Door (`/console`, `/billing`):** Live seat/storage meters, workspace launcher, plan upgrade requests, invoice reference submission, team management, and an always-open `/billing` recovery page when a workspace is `PENDING_PAYMENT` or `SUSPENDED`.
- **Gold Enterprise Intake (`/contact-sales`):** Captures institutional 1–5 TB / LMS / 5-year leads straight into Admin.

### B. Control Plane Backend & Worker (`xectec-control-plane`)
- **Identity & Security:** Separate customer vs. admin JWT audiences, rotated `HttpOnly` refresh cookies with replay revocation, Microsoft `/common` `ms_oid`/`ms_tid` permanent linking, RFC 9457 error formatting, and production startup guardrails.
- **Regional App Node Pool (`app_nodes`):** Supports shared numbered nodes (`app1`, `app2`, `app3` — no per-tenant subdomains), automatic least-loaded assignment for self-serve trials, and `WRONG_NODE` redirect responses if a user opens the wrong node.
- **Subscription Engine & Add-On Overrides:** Full lifecycle state machine (`PENDING_PAYMENT -> TRIALING -> ACTIVE -> PAST_DUE -> GRACE_READ_ONLY -> SUSPENDED`), immutable plan versions (`v1`, `v2`), and time-bounded add-ons (`feature_flag`, `+GB` storage, `+seats`, forced read-only) that auto-expire cleanly.
- **Signed Offline Licensing (`Ed25519` + `JWKS`):** Stamps tamper-proof entitlement JWTs and publishes public keys at `GET /.well-known/jwks.json`.
- **Reference-Only Maker-Checker Billing:** Auto-numbered invoices (`INV-YYYY-XXXXXX`), duplicate payment reference protection, database-enforced Maker-Checker (submitter cannot approve their own record), credit notes, and a clean `PaymentProvider` interface ready for Stripe/Omise/PromptPay webhooks later.
- **Reliable Push Delivery (`Outbox Worker`):** Transactional PostgreSQL outbox (`FOR UPDATE SKIP LOCKED`) that signs webhooks with `HMAC-SHA256` + 5-minute replay protection and retries automatically with exponential backoff.

### C. Internal Admin Console (`xectec-admin`)
- **Isolated Ops & Finance Workbench:** Role-based access (`super_admin`, `ops_admin`, `finance_admin`, `support_readonly`), Action Queue cockpit, Workspaces Control Sheet (assign `app1`/`app2`, change plan/seats, grant add-ons, suspend/reactivate in 2 clicks), Finance Payment Reference Verification Queue, Gold Lead 1-Click Conversion, Live App Node Registration/URL Editor, DB Plan Version Publisher, Outbox Retry Monitor, and Immutable Audit Log with before/after JSON diffs.

### D. Working Reference POC & Production Packaging
- **`apps/xectec-workspace-poc`:** Live reference App Node proving the exact protocol end-to-end on `app1 (:3011)` and `app2 (:3012)`.
- **Production Deployment Kit:** Multi-stage non-root Dockerfiles, `docker-compose.prod.yml`, secret + `Ed25519` key generator, and automated test suite.

---

## 3. What Needs to Be Done by the App Workspace / DMS Backend Team

Everything below is already demonstrated line-by-line in `apps/xectec-workspace-poc/` and specified in `docs/DMS_BACKEND_INTEGRATION_GUIDE.md`.

| # | Task for App Backend Team | Plain-English Explanation | Why It Matters | Reference File in POC |
| :- | :--- | :--- | :--- | :--- |
| **1** | **Microsoft `/common` Login + Call `/api/v1/dp/auth/resolve`** | Keep handling Microsoft login (MSAL `/common` so both M365 and personal Gmail/Hotmail Microsoft accounts work). Right after Microsoft login succeeds, send `{ email, msOid, msTid, appNodeCode }` to Control Plane (HMAC-signed). | Control Plane tells the app if the user is allowed, needs to pick an org, is on the wrong server (`WRONG_NODE` -> redirect to `app2`), or is `SUSPENDED` / `PENDING_PAYMENT` (-> show `/billing` link). | `apps/xectec-workspace-poc/src/app/api/auth/resolve/route.ts` |
| **2** | **Verify Our `Ed25519` License Pass Offline (`JWKS`)** | Download Control Plane's public key once per hour from `GET /.well-known/jwks.json` and verify the signed `capabilityToken` locally (pinning `EdDSA`). | **Zero latency** (`< 1 ms`) on every DMS API request, and **customers stay online even if Control Plane restarts**. | `apps/xectec-workspace-poc/src/lib/ed25519-verifier.ts` |
| **3** | **Add 3 Thin Local Tables (Using Our Exact UUIDs)** | Store thin mirrors of `ws_tenants` (status, read-only, quota, features, `snapshot_version`), `ws_users` (role, `is_active`), and `workspace_storage_usage` using Control Plane's exact `workspace_id` & `user_id`. | Keeps DMS queries 100% local and fast with zero ID mismatch between systems. | `apps/xectec-workspace-poc/src/lib/workspace-store.ts` |
| **4** | **Expose 4 HMAC-Verified Webhook Endpoints (`/cp-bridge/v1/*`)** | Accept 4 signed push calls from our Outbox worker: `POST /workspaces` (create tenant), `PUT /workspaces/{id}/entitlements` (update plan/add-ons), `POST /workspaces/{id}/users/sync` (add/revoke user), `POST /workspaces/{id}/lifecycle` (read-only/suspend/active). Deduplicate by `Idempotency-Key`. | Gives **< 2 second real-time sync** when Admin suspends a workspace, removes a user, or unlocks a temporary LMS/storage add-on. | `apps/xectec-workspace-poc/src/app/cp-bridge/v1/` |
| **5** | **Enforce the 4 Local Runtime Gates in DMS Middleware** | Check locally before executing DMS actions:<br>• **Gate 1 (`403`):** User revoked or workspace suspended<br>• **Gate 2 (`402`):** Block uploads/writes in `GRACE_READ_ONLY` (allow downloads)<br>• **Gate 3 (`403`):** Block features not in plan/overrides (OCR, Doc Chat, AI Classify, LMS)<br>• **Gate 4 (`413`):** Block file upload if `used + file > storage_quota_bytes` | Turns subscription control from "paper policy" into real, automatic product enforcement. | `apps/xectec-workspace-poc/src/lib/enforcement-gates.ts` |
| **6** | **Push Periodic Usage Telemetry + Proxy In-App Settings** | Every 15–30 minutes, POST `{ storageUsedBytes, fileCount, activeUsers30d, ocrPagesMonth, aiQueriesMonth }` to `POST /api/v1/dp/telemetry/usage` (HMAC-signed). On the DMS frontend, embed `Settings -> Team & Subscription` via a thin BFF proxy to Control Plane `/api/v1/console/*`. | Keeps Admin & Customer storage meters accurate (triggers 85%/100% alerts) and lets org owners invite teammates or check invoices without leaving the DMS app. | `apps/xectec-workspace-poc/src/app/api/gates/telemetry/route.ts` & `src/features/settings/embedded-settings-panel.tsx` |

---

## 4. Simple "Who Owns What" Boundary Table

| Responsibility | Our Side (Portal + Control Plane + Admin) | App Backend Side (DMS `app1`/`app2`) |
| :--- | :---: | :---: |
| Pricing page, currencies (`THB`/`INR`/`USD`), VAT/GST math | **Owns** | None |
| Personal & Business signup, invites, seat-limit locking | **Owns** | None |
| Invoices, bank/PromptPay/PO refs, Maker-Checker verification | **Owns** | None |
| Admin Ops UI, node assignment (`app1`/`app2`), add-on overrides, audit log | **Owns** | None |
| Microsoft `/common` MSAL login session inside the DMS | None | **Owns** |
| Documents, folders, ACLs, OCR engine, AI Chat, file storage | None | **Owns** |
| Local enforcement of the 4 Gates using signed `Ed25519` pass | Issues signed pass | **Enforces locally** |
| Real-time sync (suspend, user revoke, plan/add-on change) | Pushes HMAC webhooks | **Receives 4 webhooks** |
| Storage & OCR/AI usage reporting | Stores & displays meters/alerts | **Sends periodic counts** |

---

## 5. Exact Day-1 Endpoint Checklist (Backend & Frontend)

### A. App Backend (DMS) — 5 Endpoints to **Expose** (Build These)

**Inbound from Control Plane Outbox (4 Webhooks — verify `X-XecTec-Timestamp` ±5 min, `X-XecTec-Signature` HMAC-SHA256, and deduplicate `Idempotency-Key`):**
| Method | Endpoint Path | Purpose |
| :--- | :--- | :--- |
| `POST` | `/cp-bridge/v1/workspaces` | Upsert `ws_tenants` row when a workspace is provisioned or assigned to this node. |
| `PUT` | `/cp-bridge/v1/workspaces/{workspaceId}/entitlements` | Verify `Ed25519` `capabilityToken` offline, enforce monotonic `snapshotVersion`, update `ws_tenants` + regional Redis. |
| `POST` | `/cp-bridge/v1/workspaces/{workspaceId}/users/sync` | Upsert user link into existing DMS `Users` table; when `isActive: false`, soft-disable and add to Redis Revocation Set (`< 2s` logout). |
| `POST` | `/cp-bridge/v1/workspaces/{workspaceId}/lifecycle` | Immediately apply `ACTIVE`, `GRACE_READ_ONLY`, or `SUSPENDED` to `ws_tenants` + regional Redis Revocation Set. |

**Inbound from DFX Frontend (1 Endpoint — authenticated by Microsoft `/common` Bearer token):**
| Method | Endpoint Path | Purpose |
| :--- | :--- | :--- |
| `POST` | `/api/auth/resolve` *(or enhance existing `App/UserDataOnly`)* | Validates MS token, calls Control Plane `/api/v1/dp/auth/resolve`, verifies `Ed25519` offline, and returns `{ allowed, reason, redirectUrl, signupUrl, billingUrl, workspaces, entitlements }`. |

*(Optional Day 2: `ALL /api/cp/{*path}` allowlisted BFF proxy if embedding `Settings -> Team & Subscription` directly inside DFX instead of linking to `portal.xectec.app/console`.)*

### B. App Backend (DMS) — 3 Control Plane Endpoints to **Call** (Already Built)
| Method | Control Plane Endpoint | Auth | When Called |
| :--- | :--- | :--- | :--- |
| `GET` | `/.well-known/jwks.json` | Public (1h cache) | Cold start, hourly expiry, unknown `kid`, or cached signature mismatch. |
| `POST` | `/api/v1/dp/auth/resolve` | `HMAC-SHA256` | Once per user login (and once on multi-workspace selection). |
| `POST` | `/api/v1/dp/telemetry/usage` | `HMAC-SHA256` | One scheduled regional job every 15–30 mins (`storageUsedBytes`, `fileCount`). |

### C. App Frontend (`DocumentWorkspace / DFX`) — Day-1 Calls & Handlers
| Method | Endpoint | Where in DFX | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `DMS_API/api/auth/resolve` *(or `App/UserDataOnly`)* | `AppInitializer.jsx` + `useAuthStore.js` | Runs after MSAL `/common` login; handles `WRONG_NODE`, org picker, `NO_WORKSPACE`, `WORKSPACE_PENDING_PAYMENT`, `WORKSPACE_SUSPENDED`, and stores `entitlements`. |
| `ALL` | Existing DMS APIs (`dfxApi`, `odServicesApi`, `pefApi`, etc.) | `src/services/api.js` (`attachAuthInterceptor`) | Attach `Authorization: Bearer <MS_TOKEN>` + `X-Workspace-Id`; handle `402` (`WORKSPACE_READ_ONLY_GRACE`), `403` (`WORKSPACE_SUSPENDED` / `USER_REVOKED` / `FEATURE_NOT_IN_PLAN`), and `413` (`STORAGE_QUOTA_EXCEEDED`). |

*(Multi-instance note: if a region runs multiple load-balanced replicas or multiple microservices like DFX's 11 backend services, Control Plane still pushes **once** per regional node; that webhook writes to the region's **shared SQL DB + shared Redis**, and all backend instances read from that shared Redis in `< 1 ms`.)*

### D. Deep Plain-English Breakdown of the 4 Inbound Webhooks (`/cp-bridge/v1/*`)

Why do these 4 push webhooks exist? Because if a school is **already logged into `app1`**, and 5 minutes later Admin suspends them, removes a departing teacher, or unlocks a 14-day LMS add-on, we cannot wait hours for their session to expire — Control Plane's Transactional Outbox pushes only that change to `app1` in `< 2 seconds` (retrying automatically if `app1` is briefly restarting).

Every webhook includes `X-XecTec-Timestamp` (±5 min replay check), `X-XecTec-Signature` (`HMAC-SHA256`), and `Idempotency-Key` (dedup retries safely):

1. **`POST /cp-bridge/v1/workspaces` ("New Tenant Moves In")** — Fires when a Free/Trial org signs up, Finance approves Silver/Gold and picks `app1`/`app2`, or Ops moves a tenant. App Server upserts `ws_tenants` and initializes the tenant's storage row (`0` bytes).
2. **`PUT /cp-bridge/v1/workspaces/{workspaceId}/entitlements` ("Updated License Pass")** — Fires on activation, plan upgrade, seat change, or when Ops grants/revokes/expires an Add-On (`lms=true`, `+200 GB`). App Server verifies HMAC + verifies `Ed25519` JWT offline + checks **monotonic `snapshotVersion`** (ignores older out-of-order packets so plans never downgrade by mistake!) + updates `ws_tenants` and regional Redis.
3. **`POST /cp-bridge/v1/workspaces/{workspaceId}/users/sync` ("Employee Joined / Left")** — Fires on owner signup, `/join` invite acceptance, role change, or user removal. When `isActive: true`, upserts into DMS `Users` (linked via `cp_user_id`/`email`). When `isActive: false`, **soft-disables** the user (never hard-delete!) and adds `(workspaceId, userId)` to Redis Revocation Set for `< 2s` logout (`HTTP 403 USER_REVOKED`).
4. **`POST /cp-bridge/v1/workspaces/{workspaceId}/lifecycle` ("Master Access Switch")** — Fires when trials end, overdue invoices enter grace/suspension, or Admin clicks Force Read-Only / Suspend / Reactivate. Immediately flips `ws_tenants` & Redis between `active`, `grace_read_only` (uploads blocked with `402`, downloads allowed), and `suspended` (full lockout with `403` + link to `portal.xectec.app/billing`).

> For the complete developer-level backend blueprint (exact services, tables, Redis keys, naming conventions, payloads, headers, and sample scenarios), see [`docs/APP_BACKEND_IMPLEMENTATION_PLAYBOOK.md`](./APP_BACKEND_IMPLEMENTATION_PLAYBOOK.md).

---

## 6. How to Handle Your Existing DMS `Users` Table (Zero Breaking Changes)

**Do NOT drop or rewrite your existing DMS `Users` table** — keep your existing `UserId`, Security Groups, Teams, Folder ACLs, and Document audit history 100% intact. Use the **Non-Disruptive Link-Column Pattern**:

1. **Add 2–3 Link Columns** to your existing `Users` table *(or a small 1-to-1 `user_cp_links` mapping table if you prefer not to alter the legacy table)*:
   - `cp_user_id` (`VARCHAR(36)`, nullable, unique index) — stores Control Plane's UUIDv7 `userId`
   - `ms_oid` (`VARCHAR(64)`, nullable, unique index) — stores Microsoft Entra's immutable Object ID
   - *(And a small `ws_user_memberships(dms_user_id, cp_workspace_id, cp_user_id, role, is_active)` join table if one user can belong to multiple workspaces.)*
2. **Auto-Link Existing Legacy Users on First Login:**
   - When an existing DMS user signs in via Microsoft, look up by `cp_user_id` first; if not linked yet, match by `LOWER(email)` and **auto-backfill `cp_user_id` and `ms_oid`** onto their existing DMS `Users` row. Zero manual data migration!
3. **Auto-Create New Users via `/cp-bridge/v1/workspaces/{id}/users/sync`:**
   - When a new user registers on Portal or accepts a `/join` invite, Control Plane pushes `users/sync` (`isActive: true`). Your DMS backend upserts into your existing `Users` table (creating a new row + default workspace Security Group if missing) and saves `cp_user_id`.
4. **Soft-Disable on Removal (Never Hard-Delete):**
   - When an Org Admin removes a user in Portal/Admin, Control Plane pushes `users/sync` with `isActive: false`. Your DMS backend finds the user by `cp_user_id`, sets `is_active = false` (preserving all document history/FKs), and adds `(workspaceId, cp_user_id)` to Redis Revocation Set for `< 2s` session lockout.
5. **Clean Ownership Split Going Forward:**
   - **Licensed Seat Creation / Invite / Removal:** Controlled by **Control Plane** (so seat limits can never be bypassed) -> synced down to DMS `Users` automatically.
   - **DMS-Specific Permissions (Security Groups, Folder ACLs, DMS Teams):** Stay 100% in your **DMS Backend** using your existing `UserId`! *(In DFX `/user-maintenance`, keep Security Group/Team editing, and disable or redirect the "Create User" button to Control Plane's Invite flow so nobody bypasses seat counts.)*

---

## 7. Joint Go-Live Steps (Together With App Backend Lead)

1. **Share 1 Shared Secret + URLs:** Agree on `BRIDGE_HMAC_SECRET` and register the real staging/prod URLs for `app1` and `app2` inside Admin **Settings -> App Nodes**.
2. **Share Microsoft Entra `/common` Client ID:** Ensure both Portal and App Nodes use the same multi-tenant + personal-account Entra app registration (`/common`).
3. **Run One Joint Integration Test:** Sign up Silver on Portal -> Finance verifies & assigns `app2` -> verify `WRONG_NODE` redirect from `app1 -> app2` -> verify `403` / `402` / `413` gates -> verify `< 2s` live LMS override and suspend/reactivate!
