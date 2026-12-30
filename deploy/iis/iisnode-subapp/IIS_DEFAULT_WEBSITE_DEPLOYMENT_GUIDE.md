# XecTec Platform — IIS `Default Web Site` Deployment Guide (`XECTECAPPSERVER`)

This guide walks step-by-step through deploying **XecTec Customer Portal**, **XecTec Admin Console**, and the **XecTec Control Plane (FastAPI + Worker)** directly under **`Sites -> Default Web Site`** on **`XECTECAPPSERVER`** using the exact same **`iisnode` + `NEXT_PUBLIC_BASE_PATH_URL` + standalone ZIP** architecture used by `DocumentWorkspace` and `EWS_Portal`.

> **Dual-Mode Architecture:** Enabling IIS sub-application builds (`npm run build:iis:all`) does **not** affect standard root-path (`/`), local development, ARR subdomain, or Docker (`docker-compose.prod.yml`) deployments. When `NEXT_PUBLIC_BASE_PATH_URL` is unset, both Next.js apps run cleanly at `/`.

---

## 1. Target Topology on `XECTECAPPSERVER`

```text
Browser (HTTPS :443)
  │
  ▼
IIS — XECTECAPPSERVER -> Sites -> Default Web Site (Existing HTTPS binding)
  ├── /XecTecPortal  ──► IIS Application (AppPool: XecTecPortalPool, No Managed Code)
  │                      └── iisnode -> C:\inetpub\wwwroot\XecTecPortal\server.js
  │                                     (loads .env -> apps/xectec-portal/server.js)
  │
  ├── /XecTecAdmin   ──► IIS Application (AppPool: XecTecAdminPool, No Managed Code)
  │                      └── iisnode -> C:\inetpub\wwwroot\XecTecAdmin\server.js
  │                                     (loads .env -> apps/xectec-admin/server.js)
  │
  └── (Existing apps such as /DocumentWorkspace, /EWS_Portal remain completely untouched)
          │
          │  Internal BFF proxy (HTTP loopback, configured in .env)
          ▼
    http://127.0.0.1:8000  ──► NSSM Service: XecTecControlPlaneAPI (FastAPI / Uvicorn)
                               NSSM Service: XecTecControlPlaneWorker (Outbox & Trial Sweeper)
                                 ├── PostgreSQL 16 (localhost now; Linux DB server later)
                                 ├── SMTP (Email OTP & Trial Activated + App URL emails ONLY)
                                 └── Uploads: C:\XecTec\data\uploads (outside C:\inetpub\wwwroot)
```

### Cookie & Session Isolation
Even though `/XecTecPortal` and `/XecTecAdmin` share the `Default Web Site` domain, they never collide:
- **Customer Portal** uses `xt_portal_access` / `xt_portal_refresh` signed with `JWT_CUSTOMER_SECRET`.
- **Admin Console** uses `xt_admin_access` / `xt_admin_refresh` signed with `JWT_ADMIN_SECRET`.
- `COOKIE_SECURE=true` is enforced over the existing `Default Web Site` HTTPS (`:443`) binding.

---

## 2. Server Prerequisites (`XECTECAPPSERVER`)

Most IIS modules are already installed for `DocumentWorkspace` and `EWS_Portal`. Verify these on `XECTECAPPSERVER`:

| Component | Required Version | Verification Command / Check |
| :--- | :--- | :--- |
| **IIS + URL Rewrite 2.1** | Installed | Visible under `Default Web Site Home -> URL Rewrite` |
| **`iisnode` for IIS** | Installed (`x64`) | Visible in IIS Manager `Modules` / `Handler Mappings` (same module used by `DocumentWorkspace` / `EWS_Portal`) |
| **Node.js LTS** | `20.x` or `22.x` (`x64`) | `node -v` (must be in System `PATH` for `iisnode`) |
| **Python** | `3.12+` (`x64`) | `python --version` |
| **PostgreSQL** | `15` or `16` | Running locally on `127.0.0.1:5432` (or later on Linux DB server) |
| **NSSM** | `2.24` (64-bit) | `nssm version` (download `nssm.exe` to `C:\Tools\nssm\` and add to `PATH`) |

---

## 3. Step 1 — Build the 3 Deployment ZIPs (Dev / CI Machine)

From the root of `xectec-platform` (in PowerShell):

```powershell
# 1. Install frontend workspace dependencies (once)
npm ci

# 2. Build & package BOTH IIS iisnode frontend ZIPs:
#    - dist\iis-subapp\XecTecPortal_<timestamp>.zip  (basePath: /XecTecPortal)
#    - dist\iis-subapp\XecTecAdmin_<timestamp>.zip   (basePath: /XecTecAdmin)
npm run build:iis:all

# 3. Package the FastAPI Control Plane backend ZIP:
#    - dist\iis-subapp\XecTecControlPlane_<timestamp>.zip
.\deploy\iis\iisnode-subapp\package-control-plane.ps1
```

> **Customizing IIS Virtual Path Names:** To deploy under a different IIS alias (for example `/MyPortal`), run:
> ```powershell
> node scripts/prepare-iis-subapp.mjs --app portal --base-path /MyPortal
> ```
> Because Next.js bakes `basePath` into static asset manifests at compile time, the IIS Application alias **must** match the `--base-path` used at build time (case-preserving).

### What Each Frontend ZIP Contains
- `server.js` — Zero-dependency root shim that loads `.env` from the IIS folder at startup (preserving `iisnode`'s `PORT` named pipe) and boots `apps/<app>/server.js`.
- `apps/<app>/server.js` — Next.js standalone server automatically patched for `iisnode` Windows named pipes (`\\.\pipe\...`).
- `apps/<app>/.next/static` (and `apps/xectec-portal/config/fallback-catalog.json` for Portal).
- `web.config` — Hardened `iisnode` + URL Rewrite config:
  - `errorMode="DetailedLocalOnly" existingResponse="PassThrough"` (hides remote IIS stack traces while passing FastAPI/BFF JSON errors cleanly)
  - `debuggingEnabled="false" devErrorsEnabled="false" watchedFiles="web.config;.env"` (editing `.env` auto-restarts Node cleanly)
  - `removeServerHeader="true"`, `<remove name="X-Powered-By" />`, `<hiddenSegments>` blocking `.env` and `iisnode/`
  - `maxAllowedContentLength="15728640"` (15 MB limit supporting 10 MB invoice image/PDF uploads)
- `.env` and `.env.example` — Runtime config editable in-place inside IIS without rebuilding.

Copy the 3 ZIPs from `dist\iis-subapp\` to `XECTECAPPSERVER` (e.g., `C:\XecTec\drops\`).

---

## 4. Step 2 — Prepare PostgreSQL Database & Uploads Folder on `XECTECAPPSERVER`

### 4.1 Create Database & Least-Privilege Role (Local PostgreSQL)
Open `psql` as the PostgreSQL superuser (`postgres`) and run:

```sql
CREATE USER xectec WITH PASSWORD 'REPLACE_WITH_STRONG_DB_PASSWORD';
CREATE DATABASE xectec_control_plane OWNER xectec;
GRANT ALL PRIVILEGES ON DATABASE xectec_control_plane TO xectec;
```

### 4.2 Create Outside-Webroot Directories
In an **Administrator PowerShell** prompt on `XECTECAPPSERVER`:

```powershell
New-Item -ItemType Directory -Force -Path "C:\XecTec\control-plane"
New-Item -ItemType Directory -Force -Path "C:\XecTec\data\uploads"
New-Item -ItemType Directory -Force -Path "C:\XecTec\logs"
```

> **Security Rule:** Keep `C:\XecTec\data\uploads` strictly **outside** `C:\inetpub\wwwroot\`. All invoice images/PDFs and payment receipts are served exclusively through authenticated FastAPI endpoints after RBAC/workspace authorization checks.

---

## 5. Step 3 — Deploy FastAPI Control Plane & Worker (NSSM Services)

Run the following in an **Administrator PowerShell** prompt on `XECTECAPPSERVER`:

```powershell
# 1. Extract the backend ZIP
Expand-Archive -Path "C:\XecTec\drops\XecTecControlPlane_latest.zip" -DestinationPath "C:\XecTec\control-plane" -Force

# 2. Create Python virtual environment and install dependencies
cd C:\XecTec\control-plane
python -m venv .venv
.\.venv\Scripts\pip.exe install --upgrade pip
.\.venv\Scripts\pip.exe install .

# 3. Generate production cryptographic secrets + Ed25519 key pair
.\.venv\Scripts\python.exe scripts\generate_prod_secrets.py
```

Copy the generated values into `C:\XecTec\control-plane\.env`:

```powershell
Copy-Item C:\XecTec\control-plane\.env.control-plane.example C:\XecTec\control-plane\.env
notepad C:\XecTec\control-plane\.env
```

Verify these critical fields inside `C:\XecTec\control-plane\.env` (replace `YOUR_IIS_DOMAIN` with the actual HTTPS hostname bound to `Default Web Site`):
- `APP_ENV=production`
- `PORTAL_BASE_URL=https://YOUR_IIS_DOMAIN/XecTecPortal`
- `APP_ALLOWED_ORIGINS=["https://YOUR_IIS_DOMAIN"]` *(origin only — no `/XecTecPortal` path!)*
- `DATABASE_URL=postgresql+asyncpg://xectec:<STRONG_PASSWORD>@127.0.0.1:5432/xectec_control_plane`
- `JWT_CUSTOMER_SECRET`, `JWT_ADMIN_SECRET`, `OTP_HMAC_SECRET`, `BRIDGE_HMAC_SECRET`, `ENTITLEMENT_SIGNING_PRIVATE_KEY_PEM` (from `generate_prod_secrets.py`)
- `AUTH_ECHO_DEV_OTP=false`, `COOKIE_SECURE=true`, `ENFORCE_MAKER_CHECKER=false`
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_USE_TLS=true`, `SMTP_FROM`
- `UPLOAD_DIR=C:\XecTec\data\uploads`

Now run migrations, seed the initial catalog, and install + start both backend NSSM services:

```powershell
.\install-backend-services.ps1 `
  -ControlPlaneDir "C:\XecTec\control-plane" `
  -UploadDir "C:\XecTec\data\uploads" `
  -LogsDir "C:\XecTec\logs" `
  -ApiPort 8000 `
  -ApiWorkers 2
```

Confirm the script prints `Control Plane Healthy: {"status":"ok",...}` and verify both services are **Running** in `services.msc`:
- `XecTecControlPlaneAPI`
- `XecTecControlPlaneWorker`

---

## 6. Step 4 — Deploy `/XecTecPortal` and `/XecTecAdmin` Under IIS `Default Web Site`

### 6.1 Extract Both Frontend ZIPs
In an **Administrator PowerShell** prompt:

```powershell
New-Item -ItemType Directory -Force -Path "C:\inetpub\wwwroot\XecTecPortal"
New-Item -ItemType Directory -Force -Path "C:\inetpub\wwwroot\XecTecAdmin"

Expand-Archive -Path "C:\XecTec\drops\XecTecPortal_latest.zip" -DestinationPath "C:\inetpub\wwwroot\XecTecPortal" -Force
Expand-Archive -Path "C:\XecTec\drops\XecTecAdmin_latest.zip"  -DestinationPath "C:\inetpub\wwwroot\XecTecAdmin"  -Force
```

Inspect `C:\inetpub\wwwroot\XecTecPortal\.env` and `C:\inetpub\wwwroot\XecTecAdmin\.env`. By default both point to:
```env
CONTROL_PLANE_INTERNAL_URL=http://127.0.0.1:8000
CONTROL_PLANE_API_URL=http://127.0.0.1:8000
```
If you ever change the FastAPI port or move FastAPI to another internal host, simply edit `.env` inside the IIS folder and save — `iisnode` watches `.env` and reloads automatically (no rebuild needed).

### 6.2 Register Both Applications in IIS Manager (Choose Option A GUI or Option B Script)

#### Option A — Step-by-Step in IIS Manager GUI (Matches Your Screenshot)
1. Open **Internet Information Services (IIS) Manager** on `XECTECAPPSERVER`.
2. **Create 2 Dedicated Application Pools:**
   - Click **Application Pools** in the left Connections tree → **Add Application Pool...** (Actions pane).
   - **Name:** `XecTecPortalPool` | **.NET CLR version:** `No Managed Code` | **Managed pipeline mode:** `Integrated` → **OK**.
   - Repeat for **Name:** `XecTecAdminPool` | **.NET CLR version:** `No Managed Code` | **Managed pipeline mode:** `Integrated` → **OK**.
   - *(Recommended)* Right-click each pool → **Advanced Settings...** → set **Start Mode** = `AlwaysRunning` and **Idle Time-out (minutes)** = `0` so Node.js stays warm.
3. **Add `/XecTecPortal` Application:**
   - Expand `XECTECAPPSERVER` → `Sites` → right-click **`Default Web Site`** → **Add Application...**
   - **Alias:** `XecTecPortal`
   - **Application pool:** Click **Select...** → choose `XecTecPortalPool`
   - **Physical path:** `C:\inetpub\wwwroot\XecTecPortal`
   - Click **OK**.
4. **Add `/XecTecAdmin` Application:**
   - Right-click **`Default Web Site`** → **Add Application...**
   - **Alias:** `XecTecAdmin`
   - **Application pool:** Click **Select...** → choose `XecTecAdminPool`
   - **Physical path:** `C:\inetpub\wwwroot\XecTecAdmin`
   - Click **OK**.
5. **Apply Least-Privilege NTFS Permissions** (run in Administrator PowerShell so `iisnode` can read the app and write stdout/stderr logs to `iisnode\`):
   ```powershell
   New-Item -ItemType Directory -Force -Path "C:\inetpub\wwwroot\XecTecPortal\iisnode" | Out-Null
   New-Item -ItemType Directory -Force -Path "C:\inetpub\wwwroot\XecTecAdmin\iisnode"  | Out-Null

   icacls "C:\inetpub\wwwroot\XecTecPortal" /grant "IIS AppPool\XecTecPortalPool:(OI)(CI)(RX)" /T /Q
   icacls "C:\inetpub\wwwroot\XecTecPortal\iisnode" /grant "IIS AppPool\XecTecPortalPool:(OI)(CI)(M)" /T /Q

   icacls "C:\inetpub\wwwroot\XecTecAdmin"  /grant "IIS AppPool\XecTecAdminPool:(OI)(CI)(RX)"  /T /Q
   icacls "C:\inetpub\wwwroot\XecTecAdmin\iisnode"  /grant "IIS AppPool\XecTecAdminPool:(OI)(CI)(M)"  /T /Q
   ```

#### Option B — Automated 1-Command PowerShell Equivalent
Instead of clicking manually in IIS Manager, copy `deploy\iis\iisnode-subapp\register-iis-subapps.ps1` and run it as Administrator:
```powershell
.\register-iis-subapps.ps1 `
  -SiteName "Default Web Site" `
  -PortalAlias "XecTecPortal" -PortalPath "C:\inetpub\wwwroot\XecTecPortal" `
  -AdminAlias "XecTecAdmin"   -AdminPath "C:\inetpub\wwwroot\XecTecAdmin"
```

---

## 7. Step 5 — Post-Deploy Verification & Security Checklist

Replace `YOUR_IIS_DOMAIN` with the actual `Default Web Site` HTTPS hostname:

1. **Health Endpoints:**
   - `https://YOUR_IIS_DOMAIN/XecTecPortal/api/health/` → `{"status":"ok","service":"xectec-portal",...}`
   - `https://YOUR_IIS_DOMAIN/XecTecAdmin/api/health/` → `{"status":"ok","service":"xectec-admin",...}`
   - `http://127.0.0.1:8000/api/v1/health` (on server) → `{"status":"ok","service":"xectec-control-plane",...}`
2. **Secret Protection Check:**
   - `https://YOUR_IIS_DOMAIN/XecTecPortal/.env` → MUST return `404.8` (blocked by `hiddenSegments`).
   - `https://YOUR_IIS_DOMAIN/XecTecAdmin/.env` → MUST return `404.8`.
   - Inspect response headers in Browser DevTools → confirm `Server` and `X-Powered-By` headers are absent and `Content-Security-Policy` + `Strict-Transport-Security` are present.
3. **Customer Portal End-to-End Check (`https://YOUR_IIS_DOMAIN/XecTecPortal/`):**
   - Pricing page loads cleanly and currency switch (`THB`/`INR`/`USD`) updates live prices.
   - Sign up (`Individual` or `Organisation`), verify 6-digit Email OTP arrives via SMTP, complete registration, confirm Console shows **Pending Verification**.
4. **Admin Console Check (`https://YOUR_IIS_DOMAIN/XecTecAdmin/`):**
   - Sign in with the seeded super-admin bootstrap account (`super@xectec.app` / `XecTecAdmin!2026`).
   - **IMMEDIATELY Security-Harden Staff Accounts:** Go to **Settings -> Staff**, create real named admin accounts with strong unique passwords, and deactivate the seeded starter accounts (`super@xectec.app`, `ops@xectec.app`, `finance@xectec.app`) in PostgreSQL once your named Super Admin is confirmed working:
     ```sql
     UPDATE admin_users SET is_active = FALSE WHERE email IN ('super@xectec.app', 'ops@xectec.app', 'finance@xectec.app');
     ```
   - Open **Customers & Plans** → click the queued registration (full page) → verify phone/details → **Start Free Trial** → confirm App URL email is delivered.
   - Open **Payments & Invoices** → record a manual invoice with an attached PNG/PDF (up to 10 MB) as `Pending`, preview/download the attachment, then mark **Paid / Settled** and confirm workspace converts to `Active Paid`.

---

## 8. Day-2 Operations & Zero-Rebuild Maintenance

### 8.1 Upgrading Portal or Admin Without Losing `.env`
1. Back up `C:\inetpub\wwwroot\XecTecPortal\.env` (or `XecTecAdmin\.env`).
2. Stop the target App Pool (`XecTecPortalPool` or `XecTecAdminPool`) in IIS Manager.
3. Delete old files inside `C:\inetpub\wwwroot\XecTecPortal\` (except `iisnode\` logs if you want to keep them) and extract the new timestamped ZIP.
4. Restore your `.env` file and start the App Pool.

### 8.2 Upgrading FastAPI Control Plane
1. Stop `XecTecControlPlaneAPI` and `XecTecControlPlaneWorker` via `nssm stop <Name>` (or `services.msc`).
2. Extract the new `XecTecControlPlane_<timestamp>.zip` into `C:\XecTec\control-plane` (your `.venv` and `.env` remain intact!).
3. Run:
   ```powershell
   cd C:\XecTec\control-plane
   .\.venv\Scripts\pip.exe install .
   .\.venv\Scripts\alembic.exe upgrade head
   nssm start XecTecControlPlaneAPI
   nssm start XecTecControlPlaneWorker
   ```

### 8.3 Migrating Later to a Dedicated Linux PostgreSQL Server (Zero Rebuild!)
When you move PostgreSQL to a separate Linux server later:
1. Dump & restore the database:
   ```powershell
   pg_dump -h 127.0.0.1 -U xectec -Fc xectec_control_plane > C:\XecTec\backup.dump
   # Copy backup.dump to Linux DB server and run:
   # pg_restore -U xectec -d xectec_control_plane --clean --if-exists backup.dump
   ```
2. Allow `XECTECAPPSERVER`'s IP in Linux PostgreSQL `pg_hba.conf` + firewall port `5432` (with TLS/SSL enabled).
3. Update ONLY `DATABASE_URL` inside `C:\XecTec\control-plane\.env`:
   ```env
   DATABASE_URL=postgresql+asyncpg://xectec:<STRONG_PASSWORD>@<LINUX_DB_IP>:5432/xectec_control_plane
   ```
4. Restart the 2 backend NSSM services:
   ```powershell
   nssm restart XecTecControlPlaneAPI
   nssm restart XecTecControlPlaneWorker
   ```
No frontend rebuild or IIS reconfiguration is required!

### 8.4 Troubleshooting Quick Reference
- **HTTP 500 on `/XecTecPortal` or `/XecTecAdmin`:** Inspect the newest log file in `C:\inetpub\wwwroot\XecTecPortal\iisnode\` or `C:\inetpub\wwwroot\XecTecAdmin\iisnode\`.
- **502 Upstream Unavailable in UI:** Check `services.msc` for `XecTecControlPlaneAPI` and check `C:\XecTec\logs\XecTecControlPlaneAPI.err.log`.
- **413 Payload Too Large on invoice upload:** Confirm `web.config` has `<requestLimits maxAllowedContentLength="15728640" />` and `C:\XecTec\control-plane\.env` has `MAX_UPLOAD_BYTES=10485760`.
- **Blank styles or 404 on `/_next/static/*`:** Confirm the IIS Application alias under `Default Web Site` matches the `--base-path` used during `npm run build:iis:*` (exact casing).

---

## Appendix A — Optional `/XecTecControlPlaneAPI` Sub-Application (For Future External DMS Servers)

If all DMS/App servers run on `XECTECAPPSERVER`, they should call `http://127.0.0.1:8000` directly and you do **not** need this appendix.

If DMS/App servers on **other machines** later need HTTPS access to `/.well-known/jwks.json` or `/api/v1/dp/auth/resolve`:
1. Ensure **Application Request Routing (ARR)** Proxy is enabled on `XECTECAPPSERVER` and `HTTP_X_FORWARDED_PROTO`, `HTTP_X_FORWARDED_HOST` are added to `allowedServerVariables`.
2. Create folder `C:\inetpub\wwwroot\XecTecControlPlaneAPI\` and copy `deploy\iis\iisnode-subapp\optional-api-proxy\web.config` into it.
3. In IIS Manager → right-click `Default Web Site` → **Add Application...** → Alias `XecTecControlPlaneAPI`, Pool `No Managed Code`, Physical Path `C:\inetpub\wwwroot\XecTecControlPlaneAPI`.
4. Set `APP_ROOT_PATH=/XecTecControlPlaneAPI` in `C:\XecTec\control-plane\.env` and restart `XecTecControlPlaneAPI`.
5. Verify `https://YOUR_IIS_DOMAIN/XecTecControlPlaneAPI/api/v1/health` and `https://YOUR_IIS_DOMAIN/XecTecControlPlaneAPI/.well-known/jwks.json`.

---

## Appendix B — Switching Between Deployment Modes

| Deployment Target | Command | `NEXT_PUBLIC_BASE_PATH_URL` |
| :--- | :--- | :--- |
| **IIS `Default Web Site` (`XECTECAPPSERVER`)** | `npm run build:iis:all` | `/XecTecPortal` & `/XecTecAdmin` |
| **IIS Dedicated Subdomains (ARR)** | `.\deploy\iis\arr-subdomain\build-iis-release.ps1` | *(unset / root `/`)* |
| **Docker Compose (Linux / Cloud)** | `docker compose -f docker-compose.prod.yml up -d --build` | *(unset / root `/`)* |
| **Local Development** | `npm run dev:portal` / `npm run dev:admin` | *(unset / root `/`)* |
