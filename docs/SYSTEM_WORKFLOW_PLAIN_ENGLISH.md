# XecTec EWS Platform — Complete System Workflow & Architecture (Plain English)

This guide explains **how every piece of the XecTec platform works together** in plain English, with special focus on **how the Control Plane talks to the App Workspace servers (`app1`, `app2`, etc.)** and **how Add-Ons & Overrides work**.

---

## 1. The Big-Picture Mental Model (Real-World Analogy)

Think of XecTec like a **modern business park with multiple office buildings**:

| System Component | Real-World Analogy | What It Actually Does |
| :--- | :--- | :--- |
| **Control Plane API** (`:8000`) + **Worker** | **Headquarters & Licensing Office** | The single source of truth. Knows who every customer is, what plan they bought, which building (`app1` or `app2`) they belong to, how many seats/GB they paid for, and whether their bill is paid. |
| **Customer Portal** (`:3000`) | **Public Reception & Billing Desk** | Where new people view pricing, register (Personal or School/Business), accept team invites (`/join`), submit payment references, or pay overdue invoices if locked out (`/billing`). |
| **Internal Admin Console** (`:3001`) | **Internal Ops & Finance Room** | Isolated staff-only workspace where XecTec Finance verifies bank/PromptPay/PO references, Ops assigns buildings (`app1`/`app2`), grants add-ons/overrides, or suspends overdue accounts. |
| **App Workspace Servers** (`app1 :3011`, `app2 :3012`, or `app1.onedrive.in/thai`) | **The Actual Office Buildings** | Where users actually work — uploading files, running OCR search, chatting with documents, and using LMS. **Does NOT handle billing or invoicing.** Just checks the customer's signed digital pass and enforces limits! |

```mermaid
flowchart TD
    User["Customer / School User"]
    Staff["XecTec Ops & Finance Staff"]

    Portal["Customer Portal (:3000)<br/>Pricing, Signup, Join, Billing Recovery"]
    Admin["Internal Admin Console (:3001)<br/>Workspaces, Payments, Inquiries, Nodes, Audit"]
    CP["Control Plane API (:8000) + Postgres + Redis"]
    Worker["Outbox & Lifecycle Worker"]

    App1["App Server Node 1 (th-app-01)<br/>Local :3011 / Prod app1.onedrive.in/thai"]
    App2["App Server Node 2 (th-app-02)<br/>Local :3012 / Prod app2.onedrive.in/thai"]

    User --> Portal
    User --> App1
    User --> App2
    Staff --> Admin

    Portal -->|"Same-origin BFF Proxy"| CP
    Admin -->|"Isolated Admin Auth"| CP
    CP --> Worker

    App1 -->|"1. Login Check + 3. Usage Reports (HMAC)"| CP
    App2 -->|"1. Login Check + 3. Usage Reports (HMAC)"| CP
    Worker -->|"2. Real-Time Push Webhooks (HMAC + Ed25519)"| App1
    Worker -->|"2. Real-Time Push Webhooks (HMAC + Ed25519)"| App2
```

### Why This Separation Matters
1. **No duplicated billing code:** The DMS / App Server team never writes invoice math, VAT/GST rules, seat-limit locks, or admin dashboards. They only plug into a tiny, well-defined protocol.
2. **No fragile per-customer subdomains:** Instead of creating `school1.xectec.app`, `school2.xectec.app` (which breaks SSL certificates, CORS, and Microsoft OAuth redirect URIs), customers share numbered regional servers (`app1`, `app2`, `app3`). When `app1` reaches capacity (e.g., 50 schools), Ops spins up `app3` and registers it in Admin Settings in 10 seconds — zero DNS re-engineering.
3. **App servers stay fast and resilient:** Even if Control Plane goes down for maintenance, App Servers keep verifying user permissions locally in `< 1 ms` using cached cryptographic public keys.

---

## 2. How Registration & Onboarding Work (Two Clean Tracks)

We explicitly separate **Personal / Individual** users from **School / Business Teams** so solo users never suffer through corporate forms.

### Track A: Personal / Individual (Zero Friction)
1. User clicks **Get Started** on Free (or selects **Personal / Individual** on `/signup`).
2. Verifies identity via **Microsoft Account (`/common`)** — works for personal `@gmail.com` / `@hotmail.com` Microsoft accounts AND work accounts — or a 6-digit **Email OTP**.
3. Confirms only their **Display Name** and **Preferred Region** (e.g., Thailand or India).
   - **Never asked for:** Organization Name, Tax ID/VAT, Billing Address, Seat Count, or Payment/Invoice.
4. Control Plane automatically creates a 1-seat Free workspace (`"{Name}'s Personal Workspace"`), marks it `ACTIVE`, assigns the least-loaded regional App Node, stamps an `Ed25519` pass, and shows a big **Open XecTec App Now** button.

### Track B: School / Business Team (Bronze Trial, Silver, Gold)
1. User selects **School / Business Team** on `/signup`.
2. Verifies Microsoft or Email OTP identity.
3. Enters Organization Name, Type (`School` or `Business`), Country/Currency (`THB ฿` 7% VAT / `INR ₹` 18% GST / `USD $`), Seat Count, and Billing Cycle (`Yearly` / `Monthly`) with a live tax quote computed from PostgreSQL.
4. Three outcomes depending on plan:
   - **Free Team Pilot (up to 2 seats) or Bronze 14-Day Free Trial:** Activates immediately (`ACTIVE` or `TRIALING`), auto-assigns the least-loaded regional App Node, and launches right away — no invoice today.
   - **Silver / Paid Bronze:** Starts in `PENDING_PAYMENT` and generates a tax invoice (`INV-2026-XXXXXX`) with Bank Wire / PromptPay / PO instructions. Customer enters their payment reference ID right on screen (no file/S3 upload required). Finance verifies it in Admin (`:3001`), picks `app1` or `app2` from the capacity dropdown, and clicks **Confirm Verification** -> workspace activates automatically!
   - **Gold Enterprise (1–5 TB, LMS, Public Chat, 5-year term):** Submitted via `/contact-sales`. Appears in Admin **Gold Inquiries**, where Ops clicks **Convert** to create the workspace, assign a node, and issue a custom negotiated invoice in one click.

---

## 3. Deep Dive: How Control Plane Connects to App Servers (`app1` / `app2`)

This is the heart of the entire architecture. The Control Plane and the App Servers talk over **exactly 3 secure channels**, using **two simple cryptographic tools**.

### First: The Two Security Tools Explained Simply

#### Tool 1: `HMAC-SHA256` ("The Tamper-Proof Sealed Envelope")
Whenever an App Server calls Control Plane (or Control Plane pushes a webhook to an App Server), both servers share a secret password (`BRIDGE_HMAC_SECRET`).
- Before sending a JSON message, the sender grabs the **current clock time** (`X-XecTec-Timestamp`) and scrambles `timestamp + "." + raw_json_body` using the shared secret to produce a unique fingerprint (`X-XecTec-Signature`).
- When the receiver gets the message:
  1. It checks the timestamp — if the message is older than **5 minutes**, it rejects it immediately (stops hackers from recording and replaying old requests).
  2. It computes the fingerprint itself using the shared secret and compares them safely (`timingSafeEqual`). If even one letter of the JSON was altered in transit, the fingerprints don't match -> `HTTP 401 Rejected`.

#### Tool 2: `Ed25519` Asymmetric Signatures + `JWKS` ("The Wax Seal Stamp & Public Stencil")
- **Control Plane holds the Private Key (the stamp).** Only Control Plane can stamp an Entitlement Capability Token (a JWT containing `plan_code`, `status`, `read_only_mode`, `seat_limit`, `storage_quota_bytes`, `features`, and `snapshot_version`).
- **Control Plane publishes the Public Key (the stencil)** openly at `GET /.well-known/jwks.json`.
- **Every App Server downloads the Public Key once and caches it for 1 hour.**
- Because the App Server can check the stamp mathematically on its own machine:
  - It takes **< 1 millisecond** per request (zero network round-trip to Control Plane!).
  - **If Control Plane goes offline for maintenance, every customer keeps working normally** on `app1` and `app2` with full plan enforcement!
  - Nobody (not even a compromised user or rogue script) can forge a "Gold Plan" token because they don't have Control Plane's private stamp.

---

### Channel 1: When a User Logs Into an App Server (`App Server -> Control Plane`)

**Important rule:** The **App Server** owns Microsoft login (`/common` MSAL). The **Control Plane** never touches the user's Microsoft password or DMS files — it only answers: *"Is this Microsoft user allowed in this building, and what can they do?"*

```mermaid
sequenceDiagram
    actor User
    participant App1 as "App Server (app1 :3011)"
    participant MS as "Microsoft Entra (/common)"
    participant CP as "Control Plane (:8000)"

    User->>App1: 1. Clicks "Sign in with Microsoft"
    App1->>MS: 2. Standard OIDC/MSAL login (Work M365 or Personal Gmail/Hotmail)
    MS-->>App1: 3. Verified email + immutable ms_oid + ms_tid
    App1->>CP: 4. POST /api/v1/dp/auth/resolve (HMAC-signed + appNodeCode="th-app-01")
    CP->>CP: 5. Look up user, workspace, assigned node & latest Ed25519 token
    alt User belongs to app2 (WRONG_NODE)
        CP-->>App1: allowed=false, reason="WRONG_NODE", redirectUrl=".../app2"
        App1-->>User: Friendly redirect button to app2
    else Workspace is PENDING_PAYMENT or SUSPENDED
        CP-->>App1: allowed=false, reason="WORKSPACE_SUSPENDED", billingUrl=".../billing"
        App1-->>User: Blocked screen with "Open Billing Portal" button
    else User has 2+ Workspaces
        CP-->>App1: requiresWorkspaceSelection=true, workspaces=[...]
        App1-->>User: Organization Picker -> re-calls resolve with workspaceId
    else Allowed on this Node
        CP-->>App1: allowed=true, workspaceId, userId, memberRole, capabilityToken (Ed25519)
        App1->>App1: 6. Verify Ed25519 token offline via cached JWKS
        App1->>App1: 7. Cache tenant & user locally, set HttpOnly session cookie
        App1-->>User: 8. Enter App Workspace!
    end
```

**Why IDs never drift:** Control Plane mints UUIDv7 IDs for `organization_id`, `workspace_id`, and `user_id` and sends those exact IDs to the App Server. Both databases share identical UUIDs.

---

### Channel 2: Real-Time Push From Control Plane to App Servers (`Control Plane Outbox -> App Server`)

What happens if an Admin clicks **Suspend**, removes a teammate, upgrades a plan, or grants a temporary Add-On while the user is **already logged into `app1`**? We cannot wait for their login session to expire hours later!

Here is how Control Plane updates App Servers reliably in **under 2 seconds**:

1. **Transactional Outbox Pattern (Zero Lost Updates):**
   - Whenever anything important happens in Control Plane (payment verified, plan upgraded, add-on override granted, user removed, workspace suspended), Control Plane writes the database change **AND** inserts an `outbox_events` row **inside the exact same PostgreSQL transaction**.
   - Even if `app1` is temporarily restarting or the network blinks, the event is safely saved on disk in PostgreSQL.
2. **Reliable Delivery (`xectec-worker` or Admin "Flush Outbox Now"):**
   - The worker reads due `outbox_events` (using PostgreSQL `FOR UPDATE SKIP LOCKED` so multiple workers never double-send), signs the JSON with `HMAC-SHA256`, attaches an `Idempotency-Key`, and pushes it to the assigned node's `bridge_api_url`.
   - If the App Server is temporarily unreachable, the worker automatically retries with **exponential backoff** (`15s -> 30s -> 60s -> ...`) and flags any permanent failures in the Admin **Outbox Sync** tab for 1-click retry.
3. **The 4 Exact Webhook Endpoints on Every App Server (`/cp-bridge/v1/*`):**
   - `POST /cp-bridge/v1/workspaces` — Creates/updates the tenant row (`ws_tenants`) when a new workspace is provisioned or assigned to this node.
   - `PUT /cp-bridge/v1/workspaces/{id}/entitlements` — Delivers the new `Ed25519`-signed capability token. The App Server verifies the signature offline AND checks **monotonic `snapshot_version`** (e.g., ignores an older `v3` message if it already has `v4`!).
   - `POST /cp-bridge/v1/workspaces/{id}/users/sync` — Adds/updates a user in `ws_users`. If `isActive: false`, adds the user to the local **Revocation Set**, blocking their active session immediately!
   - `POST /cp-bridge/v1/workspaces/{id}/lifecycle` — Instantly updates `status` (`ACTIVE`, `GRACE_READ_ONLY`, `SUSPENDED`) and the workspace Revocation Set in `< 2 seconds`.

---

### Channel 3: Usage Reporting (`App Server -> Control Plane`)

Control Plane does **not** store customer files — the App Server does. So every 15–30 minutes (or on demand via **Push Telemetry Now** in the POC), each App Server sends a single batched HMAC-signed report:

- `POST /api/v1/dp/telemetry/usage` containing `{ workspaceId, storageUsedBytes, fileCount, activeUsers30d, ocrPagesMonth, aiQueriesMonth }`.
- Control Plane compares `storageUsedBytes` against the workspace's `storage_quota_bytes` (base plan + any storage add-on overrides) and updates:
  - Storage percentage bars in Customer Console, Embedded In-App Settings, and Admin Workspaces.
  - Alert badges: `none` (<85%), `warn_85` (amber warning >=85%), and `limit_100` (red alert at 100%).

---

## 4. How Add-Ons & Time-Bounded Overrides Work (Plain English!)

In real B2B SaaS (especially schools & enterprises), rigid plans are never enough. You will constantly get requests like:
- *"We are on Bronze, can we test **LMS** for 14 days before buying Gold?"*
- *"We hit 100% storage right before exam week — can Ops give us **+200 GB** for 30 days while our upgrade PO gets signed?"*
- *"We need **+5 temporary seats** for external auditors this month."*
- *"Finance requested putting this account into **Forced Read-Only** temporarily."*

If you hacked their base `Plan` table to do this, you'd corrupt pricing, break renewals, and forget to turn off the free trial!

### How XecTec Solves Add-Ons Cleanly (Zero Plan Corruption)

```mermaid
flowchart LR
    Base["Base Plan Version<br/>(e.g. Bronze v1:<br/>300 GB, 10 seats, LMS=false)"]
    Sub["Active Subscription<br/>(Status: ACTIVE,<br/>Seats: 15)"]
    Addons["Active Add-On Overrides<br/>(e.g. +200 GB for 30d,<br/>LMS=true for 14d)"]
    Engine["Entitlement Compiler<br/>(Recomputes Snapshot v+1)"]
    Token["Signed Ed25519 Pass<br/>(500 GB, 15 seats, LMS=true,<br/>snapshot_version=5)"]
    Push["Outbox Push -> app1/app2<br/>(Unlocks in < 2s!)"]

    Base --> Engine
    Sub --> Engine
    Addons --> Engine
    Engine --> Token
    Token --> Push
```

1. **Base Plan stays untouched:** The customer stays cleanly on `Bronze v1` in billing and renewals.
2. **Admin grants an Override in 2 clicks:** In Admin -> **Workspaces -> Manage -> Overrides**, Ops picks the override type:
   - `feature_flag` — Unlock any specific feature (`ocr_keyword_search`, `document_chat`, `reporting`, `ai_classification`, `school_integrations`, `lms`, `public_chat`)
   - `storage_bonus_bytes` — Add extra storage (`+GB` stacked on top of base plan quota)
   - `seat_bonus` — Add extra licensed seats (`+seats` stacked on top of subscription seats)
   - `read_only_force` — Force read-only mode regardless of subscription status
3. **Mandatory Audit Reason + Optional Auto-Expiry (`expiresInDays`):** Every override records *who* granted it, *why*, and *when it automatically expires*.
4. **Instant Merge & Push:** Control Plane immediately merges `Base Plan + Active Non-Expired Overrides`, increments `snapshot_version` (`v4 -> v5`), stamps a new `Ed25519` token, and queues `entitlement.updated` to the App Server. Within seconds, the customer's DMS unlocks LMS or the extra +200 GB!
5. **Automatic Rollback (Zero Forgotten Freebies!):** When `expires_at` passes, the automated Lifecycle Sweep (`xectec-worker` cron or Admin **Run Lifecycle Sweep Now**) automatically revokes the expired override, recomputes `snapshot_version` (`v5 -> v6`), stamps a fresh token without the add-on, and pushes it to the App Server!

---

## 5. Subscription Lifecycle & The 4 Runtime Enforcement Gates

### Automatic Subscription State Machine

```mermaid
stateDiagram-v2
    [*] --> PENDING_PAYMENT: "Paid Signup (Silver / Manual Bronze)"
    [*] --> TRIALING: "Bronze 14-Day Free Trial"
    [*] --> ACTIVE: "Free Personal / Free Team"

    PENDING_PAYMENT --> ACTIVE: "Finance Verifies Payment Ref"
    TRIALING --> ACTIVE: "Upgrades & Pays Invoice"
    TRIALING --> GRACE_READ_ONLY: "Trial Ends (Auto Sweep)"

    ACTIVE --> PAST_DUE: "Renewal Period Ends (7d Grace)"
    PAST_DUE --> ACTIVE: "Renewal Invoice Paid"
    PAST_DUE --> GRACE_READ_ONLY: "7d Past-Due Window Ends"

    GRACE_READ_ONLY --> ACTIVE: "Invoice Paid"
    GRACE_READ_ONLY --> SUSPENDED: "14d Read-Only Grace Ends"

    ACTIVE --> SUSPENDED: "Admin Manual Suspend"
    SUSPENDED --> ACTIVE: "Invoice Paid or Admin Reactivate"
```

### The 4 Enforcement Gates Inside Every App Server
Every API call inside the DMS/App Server passes through 4 fast local checks in exact order:

| Gate | Question Asked Locally | HTTP Status When Blocked | Real-World Effect |
| :--- | :--- | :--- | :--- |
| **Gate 1: Active & Not Revoked** | Is this user removed, or is this workspace `SUSPENDED` / invalid signature? | **`403 Forbidden`** (`WORKSPACE_SUSPENDED` / `USER_REVOKED`) | Immediate lockout in `< 2s`. Portal `/billing` stays open so org owner can settle invoice and unlock! |
| **Gate 2: Read-Only Grace** | Is this a **write/upload** call while workspace is in `GRACE_READ_ONLY`? | **`402 Payment Required`** (`WORKSPACE_READ_ONLY_GRACE`) | Customers can still **view & download** their files safely during grace period, but cannot upload or edit until they renew. |
| **Gate 3: Plan & Add-On Feature** | Does the verified `Ed25519` token enable this feature (`ocr_keyword_search`, `lms`, etc.)? | **`403 Forbidden`** (`FEATURE_NOT_IN_PLAN`) | Clean upgrade prompt naming the required tier (or unlocked immediately if Admin grants a temporary override). |
| **Gate 4: Storage Quota** | Does `current_storage + new_file_size > storage_quota_bytes`? | **`413 Payload Too Large`** (`STORAGE_QUOTA_EXCEEDED`) | Protects server disk from abuse and triggers upgrade or `+GB` storage add-on workflow. |

---

## 6. Hybrid UI: Why Both Customer Portal AND In-App Settings Exist

- **Inside the App Workspace (`Settings -> Team & Subscription`):** For everyday tasks (inviting a new teacher, viewing storage usage, upgrading seats, submitting a renewal payment reference), org owners shouldn't have to leave the DMS app! The App Workspace proxies `/api/v1/console/*` directly to Control Plane behind the scenes.
- **Standalone Customer Portal (`portal.xectec.app` / `:3000`):** Always remains open for:
  1. New public visitors browsing `/pricing` and signing up (`/signup`)
  2. Invited teammates accepting links (`/join`)
  3. **Recovery Door (`/billing`):** When an org is `PENDING_PAYMENT` or `SUSPENDED` and locked out of `app1`/`app2`, the org owner can ALWAYS still log into the Portal, see their open `INV-...` invoice, submit their payment reference, and get unlocked!
