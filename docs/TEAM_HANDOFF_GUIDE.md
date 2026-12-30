# XecTec EWS Platform — Complete Team Handoff Documentation

This is the master handoff manual for **DMS / App Backend Engineers**, **Frontend Engineers**, **DevOps**, and **Operations / Finance Staff**. Every technical concept is explained in plain English first, followed by exact file pointers and checklists.

---

## 1. What Is Inside `xectec-platform/`

```text
xectec-platform/
├── docker-compose.yml                        # Local dev Postgres 16 + Redis 7 + Mailpit
├── docker-compose.prod.yml                   # Production multi-container stack (+ optional POC profile)
├── .env.prod.example                         # Production env checklist
├── package.json                              # Monorepo scripts (dev:*, build:*, lint, typecheck, db:reset)
├── docs/
│   ├── SYSTEM_WORKFLOW_PLAIN_ENGLISH.md      # Architecture, Control Plane <-> App Server & Add-On guide
│   ├── TEAM_HANDOFF_GUIDE.md                 # This handoff manual
│   ├── DMS_BACKEND_INTEGRATION_GUIDE.md      # Exact JSON schemas & HTTP wire protocol for DMS devs
│   └── TOMORROW_DEMO_WALKTHROUGH.md          # Presenter coaching & live demo script
├── packages/
│   └── ui/                                   # @xectec/ui shared design system (Fluent-2 tokens + shadcn/ui + composites)
├── apps/
│   ├── xectec-portal/                        # Customer Portal (:3000) — Pricing, Signup, Login, Join, Console, Billing
│   ├── xectec-admin/                         # Isolated Internal Admin Console (:3001) — Ops, Finance, Catalog, Audit
│   └── xectec-workspace-poc/                 # Runnable Reference App Workspace (:3011 app1 & :3012 app2)
└── services/
    └── xectec-control-plane/                 # Python FastAPI Control Plane (:8000) + Alembic + Worker
        ├── src/xectec_cp/
        │   ├── core/                         # Config guardrails, DB, Redis, HMAC, Ed25519 JWKS, RFC 9457 errors
        │   ├── modules/
        │   │   ├── identity/                 # Customer OTP + MS /common + Refresh Rotation + Admin RBAC
        │   │   ├── catalog/                  # DB-versioned plans (THB/INR/USD), tax rules, quote engine
        │   │   ├── app_nodes/                # Regional node pool (app1/app2), capacity & optimistic locking
        │   │   ├── tenants/                  # Personal & Business onboarding, row-locked seats, invites, console
        │   │   ├── subscriptions/            # Lifecycle state machine, overrides, dunning sweep, Gold inquiries
        │   │   ├── billing/                  # Reference-based AR invoices, Maker-Checker payments, credit notes
        │   │   ├── entitlements/             # Ed25519 token compiler, /dp/auth/resolve, /dp/telemetry/usage
        │   │   ├── workspace_bridge/         # Transactional Outbox + signed HMAC webhook relay
        │   │   └── governance/               # Immutable append-only audit logs with before/after JSON diffs
        │   └── worker.py                     # Standalone background Outbox relay + lifecycle cron runner
        ├── alembic/versions/                 # PostgreSQL schema migrations (0001 + 0002)
        ├── scripts/                          # seed.py, reset_db.py, generate_prod_secrets.py, export_openapi.py
        └── docs/openapi.json                 # Exported OpenAPI 3.1 contract (54 endpoints)
```

---

## 2. Plain-English Data Ownership Matrix

Before touching any code, every team should align on **one golden rule**: *never duplicate another system's source of truth.*

| Data Domain | Single Source of Truth | How the Other Side Sees It |
| :--- | :--- | :--- |
| **Users, Orgs, Workspaces, Seat Limits, Plans, Invoices, Payments, Add-On Overrides** | **Control Plane (`xectec-control-plane`)** | App Workspace receives a signed `Ed25519` snapshot and thin mirrors (`ws_tenants`, `ws_users`) using the **exact same UUIDv7 IDs**. |
| **Microsoft Entra (`/common`) Login Session (MSAL)** | **App Workspace** | App Workspace authenticates the user via Microsoft, then calls Control Plane `/api/v1/dp/auth/resolve` to authorize workspace entry. |
| **Documents, Folders, ACLs, OCR Index, Vector/AI Chat Data, Actual Storage Bytes** | **App Workspace (DMS)** | App Workspace sends aggregated usage numbers (bytes used, file count, OCR pages, AI queries) to Control Plane `/api/v1/dp/telemetry/usage`. |
| **Audit Trail of Every Billing / Plan / Node Change** | **Control Plane (`audit_logs`)** | Append-only DB table visible in Admin Console **Settings -> Audit Log** with mandatory operator reasons & JSON diffs. |

---

## 3. Handoff for the DMS / App Workspace Backend Team (`.NET` / FastAPI / Node)

**Good news for the DMS team:** You do NOT have to guess any signature format or JSON schema. Every single piece you need to build is **already running live and tested** in `apps/xectec-workspace-poc/`. Treat that folder as your working reference code, alongside the strict wire specification in `docs/DMS_BACKEND_INTEGRATION_GUIDE.md`.

### Your 6-Item Integration Checklist (Typically 1–3 Days of Work)

1. **Add 3 Thin Local Tables to the DMS Database**
   - `ws_tenants` (`workspace_id` PK, `organization_id`, `organization_name`, `status`, `read_only_mode`, `plan_code`, `snapshot_version`, `seat_limit`, `storage_quota_bytes`, `features_json`, `capability_token`)
   - `ws_users` (`workspace_id`, `user_id`, `email`, `ms_oid`, `role`, `is_active`)
   - `workspace_storage_usage` (`workspace_id` PK, `storage_used_bytes`, `file_count`, `ocr_pages_month`, `ai_queries_month`)
   - Reference shape: `apps/xectec-workspace-poc/src/lib/workspace-store.ts`.

2. **Implement HMAC-SHA256 Helper (20 Lines of Code)**
   - Outbound calls (`DMS -> Control Plane`) and inbound webhooks (`Control Plane -> DMS`) sign `timestamp + "." + rawBody` with `BRIDGE_HMAC_SECRET`.
   - Enforce a 5-minute replay window (`abs(now - timestamp) <= 300`) and constant-time comparison (`CryptographicOperations.FixedTimeEquals` in C# / `hmac.compare_digest` in Python).
   - Reference code: `apps/xectec-workspace-poc/src/lib/bridge-hmac.ts`.

3. **Implement Offline `Ed25519` (`EdDSA`) JWKS Verifier**
   - Fetch `GET {CONTROL_PLANE_URL}/.well-known/jwks.json`, cache public keys for 1 hour, pin algorithm strictly to `EdDSA` (never accept `none` or `HS256`), and auto-refresh once if an unknown `kid` or cached signature mismatch occurs.
   - Reference code: `apps/xectec-workspace-poc/src/lib/ed25519-verifier.ts`.

4. **Wire Login Callback to `POST /api/v1/dp/auth/resolve`**
   - Right after Microsoft `/common` login succeeds in your DMS, call Control Plane with `{ email, msOid, msTid, fullName, appNodeCode }`.
   - Handle all 6 responses cleanly:
     - `allowed: true` -> verify `Ed25519` token, save `ws_tenants`/`ws_users`, start user session!
     - `requiresWorkspaceSelection: true` -> show org picker modal.
     - `WRONG_NODE` -> redirect browser to `redirectUrl` (e.g., `app1` -> `app2`).
     - `WORKSPACE_PENDING_PAYMENT` / `WORKSPACE_SUSPENDED` -> show clear message linking to `billingUrl`.
     - `NO_WORKSPACE` -> link to `signupUrl`.
   - Reference code: `apps/xectec-workspace-poc/src/app/api/auth/resolve/route.ts`.

5. **Expose the 4 Signed Inbound Webhook Endpoints (`/cp-bridge/v1/*`)**
   - `POST /cp-bridge/v1/workspaces` (provision tenant row)
   - `PUT /cp-bridge/v1/workspaces/{workspaceId}/entitlements` (verify Ed25519 JWT + enforce monotonic `snapshotVersion`!)
   - `POST /cp-bridge/v1/workspaces/{workspaceId}/users/sync` (sync user; if `isActive: false`, add to Redis revocation set for `< 2s` logout!)
   - `POST /cp-bridge/v1/workspaces/{workspaceId}/lifecycle` (instant `GRACE_READ_ONLY` / `SUSPENDED` / `ACTIVE` update)
   - Deduplicate by `Idempotency-Key` header so retries always return `200 OK`.
   - Reference code: `apps/xectec-workspace-poc/src/app/cp-bridge/v1/`.

6. **Add the 4-Gate Middleware + Periodic Usage Telemetry Job**
   - Middleware order: Gate 1 Active/Revoked (`403`) -> Gate 2 Read-Only writes (`402`) -> Gate 3 Plan Feature Flag (`403 FEATURE_NOT_IN_PLAN`) -> Gate 4 Storage Quota (`413 STORAGE_QUOTA_EXCEEDED`).
   - Background job every 15–30 minutes calling `POST /api/v1/dp/telemetry/usage` with each workspace's live byte/file/OCR/AI totals.
   - Reference code: `apps/xectec-workspace-poc/src/lib/enforcement-gates.ts` & `src/app/api/gates/telemetry/route.ts`.

---

## 4. Handoff for Frontend Engineers

### Shared Design System (`@xectec/ui`)
- **Location:** `packages/ui/`
- **Visual DNA:** Preserves `xectec-web`'s exact Fluent-2 Enterprise aesthetic (`Plus Jakarta Sans` headings, `IBM Plex Sans` body, `IBM Plex Mono` numeric/code values, `#0f6cbd` brand blue, crisp `8px` cards / `6px` inputs).
- **3-Layer Structure:**
  1. `src/styles/tokens.css` & `src/styles/theme-classes.css` — All CSS custom properties (`--xt-*`), `shadcn/ui` variable bridge, and reusable `.xt-*` classes.
  2. `src/primitives/` — 20 Radix/shadcn primitives (`Button`, `Dialog`, `Sheet`, `Select`, `Table`, `Tabs`, etc.).
  3. `src/composites/` — 12 enterprise composites (`PageHeader`, `KpiCard`, `StatusBadge`, `UsageMeter`, `DataTableFrame`, `FilterToolbar`, `FormField`, `AppNodeCapacitySelect`, `SubscriptionBanner`, `CopyChip`, `ConfirmActionDialog`, `XecTecLogo`).

### Security Standards Enforced Across All Frontends
- **Zero `localStorage` tokens or PII:** Auth uses `HttpOnly` cookies via same-origin BFF proxies (`/api/cp/[...path]`).
- **Isolated Origins:** Customer Portal (`portal.xectec.app`) and Admin Console (`admin.xectec.app`) MUST remain separate apps/domains with separate JWT audiences (`xectec_customer` vs `xectec_admin`).
- **Fail-Closed Guards & Idle Timeout:** Protected pages never flash content before verifying auth, enforce 30-min inactivity logout, and sync logout across tabs via `BroadcastChannel`.
- **Hybrid In-App Settings:** Copy the pattern in `apps/xectec-workspace-poc/src/features/settings/embedded-settings-panel.tsx` and `/api/cp/[...path]/route.ts` to embed `Settings -> Team & Subscription` directly inside the production DMS frontend.

---

## 5. Handoff for DevOps & Infrastructure (Production Go-Live)

### Production Architecture Checklist
1. **Separate HTTPS Subdomains Behind Reverse Proxy (Nginx / Cloudflare / ALB / IIS):**
   - `https://portal.xectec.app` -> `portal:3000`
   - `https://admin.xectec.app` -> `admin:3001` (optional IP allowlist / VPN!)
   - `https://api.xectec.app` -> `control-plane-api:8000` (only expose `/api/v1/dp/*` and `/.well-known/jwks.json` to App Nodes or via private VPC!)
   - `https://app1.onedrive.in/thai`, `https://app2.onedrive.in/thai`, etc. -> Regional DMS nodes.

2. **Microsoft Entra ID (`/common`) App Registration:**
   - Supported account types MUST be set to **"Accounts in any organizational directory (Any Microsoft Entra ID tenant - Multitenant) and personal Microsoft accounts (e.g. Skype, Xbox)"** (`/common`).
   - Why: This solves `AADSTS50020` so small schools and personal users on `@gmail.com` / `@hotmail.com` Microsoft accounts sign in cleanly alongside M365 schools.

3. **Generate Production Secrets & Ed25519 Keypair (Zero Manual OpenSSL):**
   ```powershell
   copy .env.prod.example .env.prod
   python services/xectec-control-plane/scripts/generate_prod_secrets.py
   ```
   Paste the generated 64-byte secrets and `ENTITLEMENT_SIGNING_PRIVATE_KEY_PEM` into `.env.prod` (or your cloud secret manager).

4. **Built-In Production Safety Guardrails (Hard-Blocked Automatically):**
   When `APP_ENV=production`, `xectec-control-plane` refuses to boot if ANY of these are misconfigured:
   - `AUTH_ECHO_DEV_OTP=true` or `AUTH_ALLOW_DEV_MS_SIMULATOR=true`
   - `COOKIE_SECURE=false`
   - Any JWT / OTP / HMAC secret contains `"dev-"` or is shorter than 32 characters
   - `ENTITLEMENT_SIGNING_PRIVATE_KEY_PEM` is blank
   - And `scripts/reset_db.py` hard-refuses to execute when `APP_ENV=production`!

5. **Single-Command Production Boot:**
   ```powershell
   docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
   ```
   This automatically runs `alembic upgrade head && python scripts/seed.py` via `control-plane-migrate` before booting `control-plane-api`, `control-plane-worker`, `portal`, and `admin`.

---

## 6. Day-2 Operations & Finance Runbook (Plain English)

| Task | Who Can Do It | How To Do It in `xectec-admin` (`:3001`) |
| :--- | :--- | :--- |
| **Verify a Bank / PromptPay / PO Payment** | `finance_admin`, `super_admin` | Open **Payment Queue** -> Click **Verify** on the `INV-...` row -> Confirm amount received -> Pick `app1` or `app2` from the capacity dropdown -> Enter note -> **Confirm Verification**. *(Note: Maker-Checker prevents an admin from verifying an offline reference they recorded themselves!)* |
| **Grant a Temporary Add-On (LMS Trial / +200 GB / +5 Seats)** | `ops_admin`, `super_admin` | Open **Workspaces & Plans** -> Click **Manage** -> **Overrides** tab -> Select override type, value, auto-expiry days (e.g., `14`), and mandatory audit reason -> **Apply Override**. Automatically pushes to the App Node and auto-reverts upon expiry. |
| **Suspend or Put Account in Read-Only Grace** | `ops_admin`, `super_admin` | Open **Workspaces & Plans** -> **Manage** -> **Controls** tab -> Set Status -> Enter mandatory audit reason -> **Apply**. Locks out App Workspace in `< 2s` while leaving Portal `/billing` open. |
| **Add a New Server (`app3`) When `app1`/`app2` Fill Up** | `ops_admin`, `super_admin` | Open **Settings -> App Nodes** -> Click **Register App Node** -> Enter `th-app-03`, region, Launch URL, Bridge URL, and max tenants. Immediately appears in all assignment dropdowns. |
| **Update Prices or Storage Quotas Without Breaking Existing Contracts** | `super_admin` | Open **Settings -> Plans & Tax** -> Click **Publish v2** on any plan -> Enter audit reason. Public `/pricing` updates immediately; existing customers keep their locked `v1` terms until renewal. |
| **Recover a Failed Webhook Delivery** | `ops_admin`, `super_admin` | Open **Settings -> Outbox Sync** -> Inspect `lastError` -> Click **Retry** on the failed row (or **Flush Outbox Now**). |
| **Audit Who Changed What & Why** | All Staff (read-only) | Open **Settings -> Audit Log** -> Filter by action -> Click the chevron arrow to inspect exact `Before` vs `After` JSON snapshots and the mandatory reason. |
