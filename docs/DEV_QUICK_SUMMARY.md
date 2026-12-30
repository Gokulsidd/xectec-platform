# XecTec Platform — Quick Dev Summary (Plain English)

Short, no-fluff summary of **what's already built**, **which backend endpoints the App/DMS team needs**, **why each one exists**, and **when it runs**.

---

## 1. What Is Already Completed on Our Side (`xectec-platform`)

- **Customer Portal (`apps/xectec-portal`, `:3000`):**
  - Live DB-driven `/pricing` (`THB ฿` 7% VAT, `INR ₹` 18% GST, `USD $`) keeping exact `xectec-web` UI.
  - Separate **Personal / Individual** signup (instant Free launch, zero org/tax/invoice fields) vs **School / Business** signup (Bronze 14-day trial, Silver/Paid tax invoice `INV-...` + Bank/PromptPay/PO ref submission, no S3).
  - Passwordless auth (**Continue with Microsoft `/common`** + **Email 6-Digit OTP** fallback), teammate `/join` invites with row-locked seat counts, Customer Console (`/console`), and always-open `/billing` recovery page.
- **Control Plane API & Worker (`services/xectec-control-plane`, `:8000`):**
  - Full Postgres + Alembic schema (`28` tables), DB-versioned plans (`v1`, `v2`), regional `app_nodes` (`app1`/`app2` — no per-tenant subdomains), subscription lifecycle (`PENDING_PAYMENT -> TRIALING -> ACTIVE -> PAST_DUE -> GRACE_READ_ONLY -> SUSPENDED`), time-bounded add-on overrides (`+GB`, `+seats`, `lms`, etc.), reference-only Maker-Checker billing, `Ed25519` license token signer + `/.well-known/jwks.json`, and Transactional Outbox webhook worker.
- **Internal Admin Console (`apps/xectec-admin`, `:3001`):**
  - Isolated staff app with 4 RBAC roles, Action Queue, Workspaces Control Sheet (assign `app1`/`app2`, change plan/seats, grant add-ons, suspend/reactivate), Finance Payment Verification queue (Maker-Checker enforced), Gold Lead 1-click convert, App Node manager, Plan v+1 publisher, Outbox retry monitor, and immutable Audit Log with JSON diffs.
- **Working Reference App Node (`apps/xectec-workspace-poc`, `:3011` & `:3012`):**
  - Live reference implementation proving Microsoft `/common` login, `WRONG_NODE` redirect, offline `Ed25519` verification, all 4 `/cp-bridge/v1/*` webhooks, all 4 enforcement gates, usage telemetry, and embedded Settings.
- **Production Packaging:** Multi-stage non-root Dockerfiles, `docker-compose.prod.yml`, secret + `Ed25519` key generator, and `npm run db:reset` for local testing.

---

## 2. Backend Endpoints Needed on the App / DMS Side (5 to Build)

### A. 4 Inbound Webhooks from Control Plane Outbox (`/cp-bridge/v1/*`)
*All 4 verify `X-XecTec-Timestamp` (±5 min), `X-XecTec-Signature` (`HMAC-SHA256` using `BRIDGE_HMAC_SECRET`), and deduplicate `Idempotency-Key`. Write to shared Regional SQL + Regional Redis so all load-balanced replicas/microservices see updates immediately.*

| # | Endpoint to Build | Why It's Needed | When It Triggers |
| :- | :--- | :--- | :--- |
| **1** | `POST /cp-bridge/v1/workspaces` | Tells this regional server a new tenant belongs here so it can create `ws_tenants` + init storage row (`0` bytes). | Right when a Free/Trial user signs up, or Finance approves a Silver/Gold payment and assigns `app1`/`app2`. |
| **2** | `PUT /cp-bridge/v1/workspaces/{id}/entitlements` | Delivers a fresh `Ed25519`-signed license pass (plan, seats, GB quota, feature flags). Enforces monotonic `snapshotVersion` so older retries never overwrite newer plans. | On activation, plan/seat upgrade, when Ops grants/revokes a temporary add-on (`lms`, `+200 GB`), or when an add-on auto-expires. |
| **3** | `POST /cp-bridge/v1/workspaces/{id}/users/sync` | Keeps your existing DMS `Users` table linked (`cp_user_id` + `ms_oid`) and **immediately kicks out removed users** via Redis Revocation Set (`isActive: false` -> soft-disable, never hard-delete). | When an owner signs up, a teammate accepts `/join`, Admin adds a member, or someone is removed/suspended. |
| **4** | `POST /cp-bridge/v1/workspaces/{id}/lifecycle` | Master access switch (`ACTIVE`, `GRACE_READ_ONLY`, `SUSPENDED`) so overdue/suspended orgs get blocked in `< 2 seconds` even if already logged in. | When a trial/grace period expires, Admin clicks Suspend/Read-Only/Reactivate, or an overdue invoice gets paid. |

### B. 1 Endpoint for Your App Frontend (`DocumentWorkspace / DFX`)
| # | Endpoint to Build | Why It's Needed | When It Triggers |
| :- | :--- | :--- | :--- |
| **5** | `POST /api/auth/resolve` *(or enhance existing `App/UserDataOnly`)* | Validates the user's Microsoft `/common` Bearer token, calls Control Plane `/api/v1/dp/auth/resolve`, verifies the returned `Ed25519` token offline, and tells the frontend whether to enter the app, redirect (`WRONG_NODE`), pick an org, or link to `/signup` or `/billing`. | Once right after MSAL Microsoft login on your App Frontend (and once if picking an org from multi-org picker). |

---

## 3. Control Plane Endpoints Your App Backend Calls (3 — Already Built!)

| # | Control Plane Endpoint | Why Your App Calls It | When Your App Calls It |
| :- | :--- | :--- | :--- |
| **1** | `GET /.well-known/jwks.json` *(Public)* | Downloads Control Plane's `Ed25519` public key so your App Server can verify license tokens **offline in `< 1 ms`** even if Control Plane is rebooting. | Only on cold start, once every 1 hour, on key rotation (`kid` miss), or cached signature mismatch — **never** on normal user clicks. |
| **2** | `POST /api/v1/dp/auth/resolve` *(HMAC-signed)* | Asks Control Plane: *"Is this Microsoft user allowed on THIS regional node, and what is their signed license pass?"* | Once per user login (from your `/api/auth/resolve` handler). |
| **3** | `POST /api/v1/dp/telemetry/usage` *(HMAC-signed)* | Reports real disk/file usage back to Control Plane so Customer & Admin storage meters and 85%/100% alerts stay accurate. | One scheduled regional cron job every 15–30 minutes (guarded by a Redis lock so replicas don't double-send). |

---

## 4. The 4 Local API Gates (Enforced in DMS Middleware in `< 1 ms`)

Run these 4 checks from Regional Redis on every DMS request (**zero network calls to Control Plane**):
1. **Gate 1 (`403`):** User revoked (`USER_REVOKED`) or Workspace suspended (`WORKSPACE_SUSPENDED` -> link to `/billing`).
2. **Gate 2 (`402`):** Block uploads/writes if `readOnlyMode === true` (`WORKSPACE_READ_ONLY_GRACE`; reads/downloads still work).
3. **Gate 3 (`403`):** Block locked tier features (`FEATURE_NOT_IN_PLAN` for OCR, Doc Chat, Reporting, AI Classify, LMS, etc.).
4. **Gate 4 (`413`):** Block file upload if `storageUsedBytes + fileBytes > storageQuotaBytes` (`STORAGE_QUOTA_EXCEEDED`).

---

## 5. Two Keys — Zero Confusion
- **`BRIDGE_HMAC_SECRET`** (*bridge shared secret*): Saved manually in server env/Key Vault on **both** Control Plane & App Backend. Signs/verifies server-to-server HTTP calls (±5 min replay window). Never in browser.
- **`Ed25519` Keypair** (*signing key / JWKS public key*): Private key stays **only** on Control Plane to stamp license passes (`capabilityToken`); App Backend auto-fetches the public key from `/.well-known/jwks.json` and verifies offline.
