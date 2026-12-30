# XecTec Platform — Windows Server IIS Deployment Guide

This guide deploys **XecTec Customer Portal**, **XecTec Admin Console**, and **XecTec Control Plane (FastAPI + Worker)** on a single Windows Server using **IIS 10 + ARR 3.0 + URL Rewrite 2.1** as a reverse proxy in front of 4 NSSM Windows Services.

> `apps/xectec-workspace-poc` is excluded from IIS production builds and retained strictly for local development & E2E verification.

---

## 1. Architecture Overview

| IIS Site (HTTPS :443) | Upstream Local Service (127.0.0.1) | NSSM Windows Service |
| :--- | :--- | :--- |
| `https://portal.<your-domain>` | `http://127.0.0.1:3000` | `XecTecPortal` (Next.js standalone) |
| `https://admin.<your-domain>` | `http://127.0.0.1:3001` | `XecTecAdmin` (Next.js standalone) |
| `https://api.<your-domain>` | `http://127.0.0.1:8000` | `XecTecControlPlaneAPI` (FastAPI/Uvicorn) |
| *(background only)* | PostgreSQL + Outbox + Trial Sweep | `XecTecControlPlaneWorker` (Python) |

- **Storage for uploaded invoice images/PDFs & payment receipts:** `C:\XecTec\data\uploads` (strictly outside IIS site webroots; streamed only through authenticated Admin and tenant-scoped Customer API endpoints).
- **Database:** Native PostgreSQL 16 on Windows (`127.0.0.1:5432`).
- **Redis:** Optional. Leave `REDIS_URL=` blank in `.env` to use graceful in-memory rate limiting with zero external dependency.

---

## 2. Server Prerequisites

Install the following on Windows Server 2019 / 2022:

1. **IIS 10** (`Web-Server` role)
2. **IIS URL Rewrite 2.1** (Microsoft official MSI)
3. **IIS Application Request Routing (ARR) 3.0** (Microsoft official MSI)
4. **Node.js 22 LTS** (`C:\Program Files\nodejs\node.exe`)
5. **Python 3.12+** (64-bit, added to PATH)
6. **PostgreSQL 16** (create database `xectec_control_plane` + role `xectec` + enable `citext` extension: `CREATE EXTENSION IF NOT EXISTS citext;`)
7. **NSSM** (Non-Sucking Service Manager — place `nssm.exe` in `C:\Windows\System32` or pass `-NssmPath`)

---

## 3. Build & Package the Release

From the `xectec-platform` repository root:

```powershell
npm ci
.\deploy\iis\build-iis-release.ps1 `
  -OutputDir "C:\XecTec\release" `
  -PortalPort 3000 `
  -AdminPort 3001 `
  -ApiPort 8000
```

This produces `C:\XecTec\release` containing standalone Next.js bundles for `xectec-portal` and `xectec-admin`, the FastAPI control plane, parameterized `web.config` files, and the NSSM/IIS install scripts.

---

## 4. Install Python Virtualenv & Production Environment

1. Create the Python virtualenv in the release folder:
   ```powershell
   cd C:\XecTec\release\services\xectec-control-plane
   python -m venv .venv
   .\.venv\Scripts\pip.exe install --upgrade pip
   .\.venv\Scripts\pip.exe install .
   ```

2. Generate strong 64-byte secrets and an `Ed25519` entitlement signing keypair:
   ```powershell
   .\.venv\Scripts\python.exe scripts\generate_prod_secrets.py
   ```

3. Copy `.env.iis.example` to `.env` and fill in:
   - `DATABASE_URL` (PostgreSQL credentials)
   - `PORTAL_BASE_URL` & `APP_ALLOWED_ORIGINS` (your HTTPS subdomains)
   - Generated 64-byte secrets + `ENTITLEMENT_SIGNING_PRIVATE_KEY_PEM`
   - Authenticated SMTP settings (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_USE_TLS=true`, `SMTP_FROM`) for **Email OTP** and **Trial Activated + App URL** emails
   - `UPLOAD_DIR=C:\XecTec\data\uploads`

---

## 5. Install Services & IIS Reverse-Proxy Sites

Run an **Administrator** PowerShell terminal:

```powershell
cd C:\XecTec\release

# 1. Run Alembic migrations, seed catalog/admins, and register + start all 4 NSSM services
.\install-services.ps1 `
  -ReleaseDir "C:\XecTec\release" `
  -UploadDir "C:\XecTec\data\uploads" `
  -PortalPort 3000 `
  -AdminPort 3001 `
  -ApiPort 8000

# 2. Enable ARR Proxy, register allowedServerVariables, and create the 3 IIS sites
.\install-iis-sites.ps1 `
  -ReleaseDir "C:\XecTec\release" `
  -PortalHost "portal.your-domain.com" `
  -AdminHost "admin.your-domain.com" `
  -ApiHost "api.your-domain.com"
```

---

## 6. TLS Certificates, Firewall & Post-Deploy Hardening

1. **Bind HTTPS (:443)** certificates in IIS Manager (or win-acme / Let's Encrypt) for all 3 sites:
   - `portal.your-domain.com`
   - `admin.your-domain.com`
   - `api.your-domain.com`
   *(The included `web.config` files automatically 301-redirect HTTP → HTTPS and strip `Server` / `X-Powered-By` headers.)*
2. **Windows Firewall:** Expose ONLY ports `80` and `443` publicly. Keep `3000`, `3001`, `8000`, and `5432` bound strictly to `127.0.0.1`.
3. **Restrict Admin Subdomain (Recommended):** Limit `admin.your-domain.com` to office VPN / corporate IPs using IIS IP Address and Domain Restrictions.
4. **Change Seeded Admin Passwords:** Immediately create real staff accounts (`Settings -> Staff RBAC`) and rotate/disable dev seeded credentials.
5. **Backups:** Schedule daily backups for BOTH:
   - PostgreSQL (`pg_dump xectec_control_plane`)
   - Uploaded invoice/receipt attachments (`C:\XecTec\data\uploads`)

---

## 7. Health Verification & Troubleshooting

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/v1/health
Invoke-RestMethod http://127.0.0.1:3000/api/health
Invoke-RestMethod http://127.0.0.1:3001/api/health
```

- **Service Logs:** `C:\XecTec\release\logs\XecTec*.out.log` and `.err.log` (auto-rotated at 10 MB).
- **Restart a service:** `nssm restart XecTecControlPlaneAPI`
- **Remove services:** Run `.\uninstall-services.ps1` as Administrator.
