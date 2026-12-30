# XecTec Control Plane — Linux Server Deployment Guide (Docker)

This guide covers deploying the **XecTec Control Plane backend** (**PostgreSQL 16**, **Redis 7**, **FastAPI API**, and **Outbox/Lifecycle Worker**) in Docker on a **Linux server**, while your frontends (**`/XecTecPortal`** and **`/XecTecAdmin`**) run under **Windows IIS (`Default Web Site`)** on `XECTECAPPSERVER`.

---

## Architecture Overview

```text
Browser (HTTPS :443)
  │
  ▼
Windows IIS — XECTECAPPSERVER (Sites -> Default Web Site)
  ├── /XecTecPortal  (iisnode -> .env CONTROL_PLANE_INTERNAL_URL)
  └── /XecTecAdmin   (iisnode -> .env CONTROL_PLANE_INTERNAL_URL)
          │
          │  Server-to-server BFF proxy (HTTPS or private VPC HTTP)
          ▼
Linux Server (Docker Compose — Backend Services Only)
  ├── control-plane-api     (FastAPI / Uvicorn on :8000, uploads volume /app/uploads)
  ├── control-plane-worker  (Outbox Relay & Trial Lifecycle Worker)
  ├── postgres              (PostgreSQL 16 Alpine, persistent volume)
  └── redis                 (Redis 7 Alpine, persistent volume)
```

---

## Prerequisites on Linux Server
- **Git** (`git --version`)
- **Docker Engine + Docker Compose v2** (`docker --version` and `docker compose version`)
- Outbound SMTP access (e.g. port `587` for Office 365 / SES / SMTP relay)

---

## Step 1 — Push Latest Code from Dev PC (if not pushed yet)
On your Windows dev machine:
```powershell
git -C c:\Users\GOKUL\Desktop\registration\xectec-platform push -u origin archive/automated-registration main
```

---

## Step 2 — Clone the Repository on Linux
SSH into your Linux server and run:
```bash
sudo mkdir -p /opt/xectec-platform
sudo chown -R "$USER:$USER" /opt/xectec-platform
git clone https://github.com/Gokulsidd/xectec-platform.git /opt/xectec-platform
cd /opt/xectec-platform
```

---

## Step 3 — Generate Production Secrets & Ed25519 Key
Run the built-in generator inside a temporary Python container (no host Python required):
```bash
docker run --rm -v "$(pwd)/services/xectec-control-plane/scripts:/scripts" python:3.12-slim \
  sh -c "pip install -q cryptography && python /scripts/generate_prod_secrets.py"
```
Keep the printed values (`JWT_CUSTOMER_SECRET`, `JWT_ADMIN_SECRET`, `OTP_HMAC_SECRET`, `BRIDGE_HMAC_SECRET`, and `ENTITLEMENT_SIGNING_PRIVATE_KEY_PEM`) for Step 4.

---

## Step 4 — Create `.env.prod`
```bash
cp .env.prod.example .env.prod
chmod 600 .env.prod
nano .env.prod
```

Fill in these values (replace `YOUR_IIS_DOMAIN` with the HTTPS hostname of `XECTECAPPSERVER`'s `Default Web Site`):

```env
# Database & Redis (internal Docker network only)
POSTGRES_USER=xectec
POSTGRES_PASSWORD=REPLACE_WITH_STRONG_PG_PASSWORD
POSTGRES_DB=xectec_control_plane
REDIS_PASSWORD=REPLACE_WITH_STRONG_REDIS_PASSWORD

# Host port exposed by control-plane-api
CONTROL_PLANE_PORT=8000

# Public IIS Portal URL (used in team invite links)
PORTAL_BASE_URL=https://YOUR_IIS_DOMAIN/XecTecPortal

# Browser Origin allowlist (scheme + host ONLY — never add /XecTecPortal)
APP_ALLOWED_ORIGINS=["https://YOUR_IIS_DOMAIN"]

# Paste generated secrets from Step 3
JWT_CUSTOMER_SECRET=REPLACE_WITH_64_BYTE_HEX_SECRET
JWT_ADMIN_SECRET=REPLACE_WITH_64_BYTE_HEX_SECRET
OTP_HMAC_SECRET=REPLACE_WITH_64_BYTE_HEX_SECRET
BRIDGE_HMAC_SECRET=REPLACE_WITH_64_BYTE_HEX_SECRET
ENTITLEMENT_SIGNING_KID=xectec-ed25519-2026-01
ENTITLEMENT_SIGNING_PRIVATE_KEY_PEM="-----BEGIN PRIVATE KEY-----\nREPLACE_WITH_KEY\n-----END PRIVATE KEY-----"

# Authenticated SMTP (used for Portal Email OTP & Free Trial App URL emails ONLY)
SMTP_HOST=smtp.office365.com
SMTP_PORT=587
SMTP_USERNAME=no-reply@your-domain.com
SMTP_PASSWORD=REPLACE_WITH_SMTP_PASSWORD
SMTP_USE_TLS=true
SMTP_USE_SSL=false
SMTP_FROM=XecTec Onboarding <no-reply@your-domain.com>
```

---

## Step 5 — Build & Start Backend Services Only
Run this single command from `/opt/xectec-platform` (starts Postgres, Redis, runs Alembic migrations + initial catalog seed automatically, and starts FastAPI + Worker — **without** building or starting `portal`/`admin`):

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build \
  postgres redis control-plane-migrate control-plane-api control-plane-worker
```

Verify all containers are healthy:
```bash
docker compose -f docker-compose.prod.yml ps
curl -s http://127.0.0.1:8000/api/v1/health
```
Expected output:
```json
{"status":"ok","service":"xectec-control-plane","timestampUtc":"..."}
```

---

## Step 6 — Expose Safely to Windows IIS (`XECTECAPPSERVER`)

Choose the option that matches your network between Linux and `XECTECAPPSERVER` (`172.31.94.204`):

### Option A — Same Private VPC / LAN (Recommended if both servers share a private network)
Allow TCP port `8000` **only** from `XECTECAPPSERVER`'s IP (`172.31.94.204`):
```bash
# Example for Ubuntu UFW (or configure in AWS/Cloud Security Group)
sudo ufw allow from 172.31.94.204 to any port 8000 proto tcp
```
- **Your `LINUX_API_URL`:** `http://<LINUX_PRIVATE_IP>:8000`

### Option B — Over the Public Internet (Use HTTPS!)
Put **Nginx** (with Let's Encrypt / TLS cert on `:443`) in front of `http://127.0.0.1:8000`:
```nginx
server {
    listen 443 ssl http2;
    server_name api.your-domain.com;

    # Required for 10 MB invoice/receipt uploads
    client_max_body_size 15M;

    ssl_certificate     /etc/letsencrypt/live/api.your-domain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/api.your-domain.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
- **Your `LINUX_API_URL`:** `https://api.your-domain.com`

---

## Step 7 — Connect Windows IIS Frontends (`XECTECAPPSERVER`)
1. Test reachability from `XECTECAPPSERVER` PowerShell:
   ```powershell
   Invoke-RestMethod -Uri "LINUX_API_URL/api/v1/health"
   ```
2. Extract `XecTecPortal_latest.zip` → `C:\inetpub\wwwroot\XecTecPortal` and `XecTecAdmin_latest.zip` → `C:\inetpub\wwwroot\XecTecAdmin`.
3. Update both `C:\inetpub\wwwroot\XecTecPortal\.env` and `C:\inetpub\wwwroot\XecTecAdmin\.env`:
   ```env
   CONTROL_PLANE_INTERNAL_URL=LINUX_API_URL
   CONTROL_PLANE_API_URL=LINUX_API_URL
   ```
4. Run `register-iis-subapps.ps1` (as Administrator) on `XECTECAPPSERVER` to register `/XecTecPortal` and `/XecTecAdmin` under `Default Web Site`.

---

## Step 8 — Lock Down Starter Admin Accounts
After logging into `https://YOUR_IIS_DOMAIN/XecTecAdmin/` (`super@xectec.app` / `XecTecAdmin!2026`) and creating your real admin staff account(s) in **Settings -> Staff**, disable the 3 starter accounts on the Linux server:

```bash
docker compose -f /opt/xectec-platform/docker-compose.prod.yml exec postgres \
  psql -U xectec -d xectec_control_plane -c \
  "UPDATE admin_users SET is_active = FALSE WHERE email IN ('super@xectec.app', 'ops@xectec.app', 'finance@xectec.app');"
```

---

## Day-2 Operations on Linux

### View Logs
```bash
cd /opt/xectec-platform
docker compose -f docker-compose.prod.yml logs -f control-plane-api control-plane-worker
```

### Pull Updates & Redeploy Backend (Zero Data Loss)
```bash
cd /opt/xectec-platform
git pull origin main
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build \
  control-plane-migrate control-plane-api control-plane-worker
```

### Backup PostgreSQL Database
```bash
docker compose -f /opt/xectec-platform/docker-compose.prod.yml exec -T postgres \
  pg_dump -U xectec -Fc xectec_control_plane > /opt/xectec-backups/xectec_$(date +%F).dump
```
