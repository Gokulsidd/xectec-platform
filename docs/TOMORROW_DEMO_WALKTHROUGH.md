# Tomorrow's Live Demo Walkthrough & Personal Coaching Guide

This guide is written **for you** — to teach you every moving part in plain English and give you a smooth, confident, step-by-step script for tomorrow's demo.

Read **Sections 1 & 4** tonight (10 minutes) so the concepts feel natural in your own words. Keep **Section 3** open on a second monitor during the demo!

---

## Section 1: Your 2-Minute Opening Pitch (Say This Before Sharing Your Screen)

> *"Before I click through the live system, here is the 60-second picture of what we built and why it is built for real production, not as a prototype.*
>
> *We separated the business brain — the **Control Plane** — from the actual **DMS App Servers** (`app1`, `app2`).*
>
> *1. **Frictionless for customers:** An individual user signs in with Microsoft (even a personal Gmail/Hotmail Microsoft account) and lands directly in the app with zero organization forms or invoices. A school or business can start a 14-day Bronze trial instantly, or register on Silver/Gold with automated multi-currency VAT/GST invoicing (`THB`, `INR`, `USD`) and simple bank/PromptPay/PO reference tracking.*
>
> *2. **Effortless & safe for our internal team:** Ops and Finance get an isolated Admin Console with strict roles, Maker-Checker payment verification, 1-click server assignment across regional capacity nodes (`app1`/`app2` — no fragile per-tenant subdomains!), temporary add-ons/overrides, and a complete before/after audit log.*
>
> *3. **Zero bottlenecks for the DMS App team:** When a user logs into `app1` or `app2`, the app verifies their signed `Ed25519` license pass **offline** in under a millisecond — so even if our billing server reboots, customers never go down. And whenever Admin suspends an account or grants an add-on, our transactional outbox pushes it to the App Server in under 2 seconds.*
>
> *Let me show you the entire lifecycle live."*

---

## Section 2: 5-Minute Pre-Demo Setup Checklist (Before Joining the Call)

Run these commands in **PowerShell** 5 minutes before the demo so everything is fresh and spotless:

### 1. Start Docker Infra & Reset DB Cleanly
```powershell
cd c:\Users\GOKUL\Desktop\registration\xectec-platform
docker compose up -d
npm run db:reset
```
*(This wipes all old test data, flushes Redis, and seeds fresh `THB`/`INR`/`USD` plans, local `localhost:3011` & `localhost:3012` nodes, and the 4 dev staff accounts.)*

### 2. Boot the 5 Terminals
```powershell
# Terminal 1 — Control Plane API (:8000)
cd c:\Users\GOKUL\Desktop\registration\xectec-platform\services\xectec-control-plane
.\.venv\Scripts\uvicorn.exe xectec_cp.main:app --reload --port 8000

# Terminal 2 — Customer Portal (:3000)
cd c:\Users\GOKUL\Desktop\registration\xectec-platform
npm run dev:portal

# Terminal 3 — Internal Admin Console (:3001)
cd c:\Users\GOKUL\Desktop\registration\xectec-platform
npm run dev:admin

# Terminal 4 — App Server Node 1 (th-app-01 on :3011)
cd c:\Users\GOKUL\Desktop\registration\xectec-platform
npm run dev:app1

# Terminal 5 — App Server Node 2 (th-app-02 on :3012)
cd c:\Users\GOKUL\Desktop\registration\xectec-platform
npm run dev:app2
```
*(Tip: Keeping `xectec-worker` off during the demo lets YOU control the exact moment webhooks fire by clicking **Flush Outbox Now** in Admin — OR run `.\.venv\Scripts\python.exe -m xectec_cp.worker` in a 6th terminal for 100% automatic `< 2s` delivery! Both work smoothly.)*

### 3. Pre-Arrange Your Browser Tabs
- **Tab 1:** `http://localhost:3000/pricing` (Customer Portal)
- **Tab 2:** `http://localhost:3001/login` (Admin Console — sign in ahead of time as `super@xectec.app` / `XecTecAdmin!2026`, or show the login screen briefly)
- **Tab 3:** `http://localhost:3011` (`app1` — Thailand Node 1)
- **Tab 4:** `http://localhost:3012` (`app2` — Thailand Node 2)
- *(Keep one **Incognito Window** ready for testing a second user / teammate `/join` without cookie overlap!)*

---

## Section 3: The 7-Act Live Demo Script (~15 Minutes)

### Act 1 — Live Database-Driven Pricing (2 mins)
- **Where:** Tab 1 (`http://localhost:3000/pricing`)
- **What to click:**
  1. Show the preserved `xectec-web` pricing UI.
  2. Switch currency **THB ฿ -> INR ₹ -> USD $** and toggle **Monthly / Yearly**.
- **What to say:**
  > *"Every price, seat rule, storage limit, and tax rate (7% Thailand VAT, 18% India GST) comes live from PostgreSQL — nothing is hardcoded in JSON files on disk. If management updates pricing next year, Super Admin publishes a `v2` snapshot in the Admin Console; new buyers see `v2` immediately while existing schools keep their locked `v1` contract."*
- **Understand this yourself:** `plan_versions` is immutable. Publishing `v2` adds a new row and flips `is_current=true` without ever mutating `v1` rows that active `subscriptions` point to.

---

### Act 2 — Personal / Individual Instant Signup (2 mins)
- **Where:** Tab 1 (`http://localhost:3000/signup?plan=free`)
- **What to click:**
  1. Point out the clean 2-card choice at the top: **Personal / Individual** vs **School / Business Team**.
  2. Keep **Personal / Individual** selected. Enter a personal Gmail (e.g., `alice.personal@gmail.com`, Name: `Alice`), click **Verify & Continue with Microsoft**.
  3. On Step 2, point out there is **NO Organization Name, NO Tax ID, NO Invoice** — just Display Name + Region (**Thailand**). Click **Launch My Personal Workspace**.
  4. Click **Open XecTec App Now** (opens `http://localhost:3012`, auto-assigned because `th-app-02` is least-loaded!).
- **What to say:**
  > *"Notice how personal users never see corporate fields or invoices. They verify with their Microsoft account — even a personal Gmail Microsoft account — and immediately get assigned to our least-loaded regional server (`app2`) with a 100 GB Free workspace."*

---

### Act 3 — Paid Business (Silver) Signup + Reference-Only Billing (3 mins)
- **Where:** Incognito Window -> `http://localhost:3000/signup?plan=silver`
- **What to click:**
  1. Point out it opens in the **School / Business Team** track.
  2. Verify identity (e.g., `director@siamacademy.ac.th`, Name: `Dr. Niran`).
  3. Enter Org Name: `Siam International Academy`, Type: `School`, Seats: `10`, Currency: `THB`, Yearly. Point out the live quote breakdown on the right (10 seats × 12 mo × ฿590 + 7% VAT = **฿75,756**).
  4. Click **Generate Silver Tax Invoice**.
  5. Point out status is `PENDING_PAYMENT` and invoice `INV-2026-...` is created with bank/PromptPay details.
  6. Right on that screen, enter a Bank Transfer reference (`KBANK-20261230-7788`) and click **Submit Payment Reference**.
- **What to say:**
  > *"No credit card or S3 receipt bucket needed today — schools pay via normal Thai bank wire, PromptPay, or corporate PO and simply type their transfer reference against the `INV-` invoice number. The system blocks duplicate reference numbers automatically."*

---

### Act 4 — Effortless Admin Finance Verification & Node Selection (2 mins)
- **Where:** Tab 2 (`http://localhost:3001/payments`)
- **What to click:**
  1. Click **Refresh** (show the live badge count update!).
  2. Click **Verify** on `Siam International Academy`'s payment reference.
  3. Point out the expected vs submitted amount check, and open the **Assign Regional App Node** dropdown — point out the live capacity view (`th-app-01 localhost:3011` vs `th-app-02 localhost:3012`).
  4. Pick **`th-app-02` (`localhost:3012`)**, add note `"Matched KBank statement"`, and click **Confirm Verification**.
  5. Go to **Action Queue (`/`)** and click **Flush Outbox Now** *(skip this click if `xectec-worker` is running automatically)*.
- **What to say:**
  > *"In one screen, Finance verifies the reference and assigns the school to `app2` based on live server capacity. Under the hood, that single click atomically marks the invoice paid, activates the subscription, stamps a new `Ed25519` license pass, and pushes the provisioning event to `app2`. Also, our database enforces **Maker-Checker**: if a Finance admin manually records an offline PO themselves, the system blocks them from approving their own entry — a second reviewer must verify it."*

---

### Act 5 — `WRONG_NODE` Redirect + Offline `Ed25519` Verification + 4-Gate Proof (3 mins)
- **Where:** Tab 3 (`http://localhost:3011` — **`app1`**!)
- **What to click:**
  1. Deliberately sign into **`app1` (`:3011`)** as `director@siamacademy.ac.th` (even though we assigned them to **`app2` (`:3012`)**!).
  2. **WOW MOMENT #1:** Show the yellow **`WRONG_NODE`** box! Control Plane says *"Siam International Academy is hosted on `th-app-02` (`http://localhost:3012`)"*. Click **Open Assigned Node (`http://localhost:3012`)**.
  3. Sign in on **`app2` (`:3012`)** as `director@siamacademy.ac.th` -> **Instant Green `Ed25519 Offline Verified` Badge!**
  4. Open the **Bridge & Ed25519 Inspector** tab briefly to show the real decoded cryptographic claims and live webhook log.
  5. Back on **4-Gate Enforcement Workbench**:
     - Click **Execute Feature (200)** on **AI Classification** (included in Silver) -> `HTTP 200`!
     - Click **Test Gate Block (403)** on **LMS & Knowledge Pack** (Gold only) -> `HTTP 403 FEATURE_NOT_IN_PLAN`!
     - Click **+350 GB** upload burst 3 times -> watch the storage bar hit amber (`>=85%`) and then the 3rd burst blocks with **`HTTP 413 STORAGE_QUOTA_EXCEEDED`**!
     - Click **Push Telemetry Now** -> sends live storage stats back to Control Plane.
- **What to say:**
  > *"Because we use shared regional servers (`app1`, `app2`) instead of subdomains, if a teacher bookmarks the wrong server link, Control Plane gracefully redirects them to their right server. Once inside, every feature check and storage check runs locally against the verified `Ed25519` pass in under 1 millisecond."*

---

### Act 6 — Live Add-On Override, Read-Only Grace (`402`), & Instant Suspend (`403`) (3 mins)
Keep **Tab 2 (Admin `:3001/workspaces`)** and **Tab 4 (`app2 :3012`)** ready to flip back and forth!
- **What to click:**
  1. In Admin **Workspaces**, click **Refresh** -> show `Siam International Academy`'s storage bar updated live from Act 5's telemetry!
  2. Click **Manage** -> **Overrides** tab -> Grant `feature_flag` = **`lms`** for **14 days**, reason `"2-week LMS pilot approved by Sales"` -> **Apply Override** -> Flush Outbox.
  3. **WOW MOMENT #2:** Flip to Tab 4 (`app2 :3012`) -> Within 3 seconds, **LMS & Knowledge Pack** turns green **Enabled**! Click **Execute Feature (200)** -> **Works live!**
  4. Flip back to Admin **Manage -> Controls** tab -> Change status to **Grace (Read-only)**, reason `"Renewal overdue"` -> Apply -> Flush Outbox.
  5. Flip to `app2 :3012` -> Show the warning banner! Click **+10 GB Upload** -> **`HTTP 402 WORKSPACE_READ_ONLY_GRACE`** (while read features like OCR search still work!).
  6. Flip back to Admin -> Change status to **Suspended**, reason `"Unpaid invoice"` -> Apply -> Flush Outbox.
  7. **WOW MOMENT #3:** Flip to `app2 :3012` -> Within 3 seconds, the workspace switches to an **Immediate Lockout Screen** with a direct button to `http://localhost:3000/billing`!
  8. Flip back to Admin -> Set status back to **Active** -> Flush Outbox -> Workspace unlocks immediately!
  9. Finish in Admin **Settings -> Audit Log** -> Expand one row to show the immutable `Before` / `After` JSON diff and operator reason!
- **What to say:**
  > *"Notice two critical enterprise safeguards: first, temporary add-ons like a 14-day LMS pilot unlock in seconds without touching the school's Silver contract and auto-expire cleanly. Second, when we suspend an account, they lose DMS access immediately, but the Billing Portal stays open so they can settle their invoice and restore access without calling support."*

---

### Act 7 — Hybrid In-App Settings & Teammate Invite (2 mins, Optional If Time Permits)
- **Where:** Tab 4 (`app2 :3012`) -> **Settings → Team & Subscription** tab
- **What to click:**
  1. Click **Connect as director@siamacademy.ac.th (MS SSO Bridge)**.
  2. Show live seats, reported cloud storage, and invoices right inside the App Workspace!
  3. Invite a teacher (`teacher1@siamacademy.ac.th`) -> click **Copy `/join` link** -> open it in a new private tab to show 1-screen teammate onboarding!

---

## Section 4: Tough Q&A Cheat Sheet (So You Never Get Caught Off Guard)

### Q1: *"What if the Control Plane goes down — do all schools get locked out of the DMS?"*
**Your Answer:**
> *"No! That is specifically why we use asymmetric `Ed25519` tokens and cached public keys (`JWKS`). Every App Server caches the Control Plane's public key and each tenant's signed license pass locally. Even if Control Plane is rebooting or under maintenance, active users keep uploading, searching, and chatting with documents at zero latency. Only brand-new signups or billing edits wait until Control Plane is back."*

### Q2: *"Why didn't we give each school its own subdomain like `siam.xectec.app`?"*
**Your Answer:**
> *"Per-tenant subdomains create huge operational headaches: wildcard SSL management, CORS sprawl, and Microsoft OAuth redirect URI limits. Instead, we use numbered regional servers (`app1.onedrive.in/thai`, `app2.onedrive.in/thai`). If someone visits the wrong server, Control Plane returns `WRONG_NODE` and redirects them automatically. When `app1` fills up, Ops registers `app3` in the Admin UI in 10 seconds with zero code or DNS changes."*

### Q3: *"What if a school or solo user uses `@gmail.com` or `@hotmail.com` instead of paid Microsoft 365?"*
**Your Answer:**
> *"We use Microsoft Entra's `/common` multi-tenant endpoint, which accepts BOTH work/school M365 accounts AND personal Microsoft accounts (`@gmail.com`, `@hotmail.com`, `@outlook.com`). That avoids the classic `AADSTS50020` tenant-block error. And for individual users, our signup skips all organization and invoice steps completely."*

### Q4: *"How do we give a VIP customer an add-on (extra 500 GB or temporary LMS) without breaking pricing?"*
**Your Answer:**
> *"Through our time-bounded **Entitlement Overrides** engine. Base plans stay clean and immutable. Ops attaches an override (`feature_flag`, `storage_bonus_bytes`, or `seat_bonus`) with a mandatory audit reason and an auto-expiry date. Control Plane merges Base Plan + Overrides, stamps a new `Ed25519` snapshot (`v+1`), pushes it to the App Server in seconds, and automatically reverts it when the expiry date passes."*

### Q5: *"Can one Finance staff member fake a bank transfer approval?"*
**Your Answer:**
> *"No. We enforce **Maker-Checker** both in the Admin UI and at the PostgreSQL database constraint level (`submitted_by_actor <> verified_by_actor`). If an admin records an offline payment reference themselves, the database rejects any attempt by that same admin to verify or settle it — a second Finance or Super Admin must approve."*

### Q6: *"Why no S3 / receipt upload right now, and can we add online card / PromptPay webhooks later?"*
**Your Answer:**
> *"Right now billing is streamlined around Invoice Number (`INV-...`) + Bank/PromptPay/PO transaction reference IDs with duplicate-reference protection — zero S3 cost or storage complexity. And our backend uses a clean `PaymentProvider` interface, so plugging in Stripe, Omise, or automated PromptPay QR webhooks later drops straight into the exact same invoice settlement and webhook idempotency table."*

### Q7: *"How much effort is it for our DMS Backend team to integrate with this?"*
**Your Answer:**
> *"Very lightweight — we built `apps/xectec-workspace-poc` as a working reference implementation and wrote a complete `DMS_BACKEND_INTEGRATION_GUIDE.md`. They only need 3 small mirror tables, a 20-line HMAC helper, an Ed25519 verifier, 1 login call (`/dp/auth/resolve`), 4 webhook endpoints (`/cp-bridge/v1/*`), and a periodic usage reporter. They don't have to build any billing, pricing, or admin UI."*

### Q8: *"What happens when we raise prices next year — will existing schools get overcharged?"*
**Your Answer:**
> *"Never. Every plan is database-versioned (`v1`, `v2`, `v3`). Existing subscriptions stay pinned to the exact `plan_version_id` they signed up under until renewal, while new visitors on `/pricing` immediately see the newly published version."*

### Easy Way to Remember the Two Keys (No Confusion!)

| Secret / Key | Saved Manually in Env? | Fetched via API? | Who Holds It? | Purpose (Plain English) |
| :--- | :---: | :---: | :--- | :--- |
| **`BRIDGE_HMAC_SECRET`** *(Shared HMAC secret)* | **Yes — BOTH sides** | **Never** | Control Plane + App Server Backend (`app1`/`app2`) | **Tamper-proof sealed envelope** for server-to-server calls (login check, usage telemetry, and 4 push webhooks). Proves the call genuinely came from our trusted server within the last 5 minutes. |
| **`ENTITLEMENT_SIGNING_PRIVATE_KEY_PEM`** *(`Ed25519` private stamp)* | **Yes — Control Plane ONLY** | **Never** | Control Plane ONLY | **Master wax-seal stamp.** Only Control Plane can sign a tenant's license pass (`capabilityToken`), so nobody can fake a paid plan or extra storage. |
| **`Ed25519` Public Key** *(`/.well-known/jwks.json` stencil)* | **No** | **Yes (Automatic)** | Control Plane publishes it; App Server fetches & caches it 1h | **Public verification stencil.** Lets App Servers verify the license pass offline in `< 1 ms` with zero calls to Control Plane on normal user clicks. |

### How Developers Call These in Normal Conversation (With Sample Sentences)

Use these exact phrases when talking with your lead or backend team — they sound natural, clear, and senior:

| Technical Name | What Devs Call It in Conversation | Sample Sentence You Can Say Tomorrow |
| :--- | :--- | :--- |
| **`BRIDGE_HMAC_SECRET`** | *"the bridge shared secret"*, *"webhook signing secret"*, *"HMAC secret"* | *"DevOps puts the same **HMAC bridge secret** in Control Plane and `app1`/`app2` so only our own servers can call the bridge or auth-resolve APIs."* |
| **`ENTITLEMENT_SIGNING_PRIVATE_KEY_PEM`** | *"the Ed25519 private signing key"*, *"entitlement signing key"* | *"Only Control Plane holds the **private signing key** in Key Vault — no App Server can ever forge a Gold license."* |
| **`/.well-known/jwks.json`** | *"the JWKS endpoint"*, *"public verification keys"* | *"Each App Server caches the **JWKS public key** for an hour and verifies tenant licenses offline."* |
| **`capabilityToken`** (`Ed25519` JWT) | *"signed entitlement token"*, *"capability token"*, *"signed license pass"* | *"Instead of hitting Control Plane on every file upload, `app1` checks the **signed entitlement token** locally in under a millisecond."* |
| **`/cp-bridge/v1/*`** | *"bridge webhooks"*, *"outbox push webhooks"*, *"sync callbacks"* | *"When Ops clicks Suspend, our outbox worker pushes the **lifecycle bridge webhook** and locks the tenant out in under 2 seconds."* |
| **`snapshotVersion`** | *"monotonic snapshot version"*, *"entitlement version"* | *"We enforce **monotonic snapshot versions** so an older `v4` retry can never overwrite `v5`."* |
| **`X-XecTec-Timestamp` (±5 min)** | *"replay-attack window"*, *"timestamp window"* | *"Every HMAC request has a **5-minute replay window**, so even if someone sniffed a request they couldn't replay it later."* |

---

## Section 5: Emergency Demo Recovery Cheat Sheet

If anything weird happens mid-demo, stay calm — every fix takes under 10 seconds:
- **Stale login cookie from earlier test:** Click **Sign out** (or open a fresh Incognito window).
- **Webhook didn't appear on `app1`/`app2` yet:** Click **Flush Outbox Now** on Admin Action Queue (`http://localhost:3001`), then wait 2 seconds (or click **Refresh** in `app1`/`app2`).
- **Want to wipe everything and start fresh before the call:** Run `npm run db:reset` in `xectec-platform/`.
- **Check if Control Plane is healthy:** Open `http://localhost:8000/api/v1/health` and `http://localhost:8000/.well-known/jwks.json`.
