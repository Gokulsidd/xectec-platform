# XecTec Platform — Docker & Nginx Deployment Guide

Deploy the entire XecTec platform on a Linux server as **4 lean containers** behind host **Nginx** with dedicated subdomains at root `/`:

```text
Internet (HTTPS :443 via Host Nginx + Certbot)
  ├── xtportal.xectec.in    ──►  127.0.0.1:3000  ──►  portal             (Next.js standalone)
  ├── xtadmin.xectec.in     ──►  127.0.0.1:3001  ──►  admin              (Next.js standalone)
  └── xtadminapi.xectec.in  ──►  127.0.0.1:8000  ──►  control-plane-api  (FastAPI --workers 1)
                                                   ├── runs Alembic migrations + idempotent seed on boot
                                                   ├── runs Outbox webhook relay + 5-min lifecycle sweep
                                                   ├── stores uploads in volume: xectec_prod_uploads
                                                   └── postgres (PostgreSQL 16, volume: xectec_prod_pgdata)
```

Optional reference App Workspace nodes (`workspace-app1` on `:3011`, `workspace-app2` on `:3012`) are available behind the `poc` Compose profile.

---

## Prerequisites
- Linux server with **Git**, **Docker Engine + Docker Compose v2**, and **Nginx** (+ **Certbot** for TLS)
- DNS `A` records pointing to the server IP for:
  - `xtportal.xectec.in`
  - `xtadmin.xectec.in`
  - `xtadminapi.xectec.in`
- Outbound HTTPS `:443` access (for Microsoft Graph email delivery) or SMTP `:587` if using `EMAIL_PROVIDER=smtp`

---

## 1. Clone the Repository
```bash
sudo mkdir -p /opt/xectec-platform
sudo chown -R "$USER:$USER" /opt/xectec-platform
git clone https://github.com/Gokulsidd/xectec-platform.git /opt/xectec-platform
cd /opt/xectec-platform
```

---

## 2. Generate Production Secrets
No host Python required — run the built-in generator inside a temporary container:
```bash
docker run --rm -v "$(pwd)/services/xectec-control-plane/scripts:/scripts" python:3.12-slim \
  sh -c "pip install -q cryptography && python /scripts/generate_prod_secrets.py"
```

---

## 3. Configure `.env.prod`
```bash
cp .env.prod.example .env.prod
chmod 600 .env.prod
nano .env.prod
```
Fill in:
- `POSTGRES_PASSWORD`
- `PORTAL_BASE_URL` (`https://xtportal.xectec.in`)
- `APP_ALLOWED_ORIGINS` (lowercase JSON array: `["https://xtportal.xectec.in","https://xtadmin.xectec.in","https://xtadminapi.xectec.in"]`)
- Generated secrets (`JWT_CUSTOMER_SECRET`, `JWT_ADMIN_SECRET`, `OTP_HMAC_SECRET`, `BRIDGE_HMAC_SECRET`, `ENTITLEMENT_SIGNING_PRIVATE_KEY_PEM`)
- Email provider (`EMAIL_PROVIDER=Graph` is default):
  - `EMAIL_FROM` (e.g. `no-reply@xectec.in`)
  - `MS_GRAPH_TENANT_ID`, `MS_GRAPH_CLIENT_ID`, `MS_GRAPH_CLIENT_SECRET`
  - *(Requires Entra Application permission `Mail.Send` with Admin Consent)*
  - *(Or set `EMAIL_PROVIDER=Smtp` with `SMTP_HOST=smtp.office365.com`, `SMTP_PORT=587`, `SMTP_USERNAME`, and `SMTP_ACCESS_TOKEN` or `SMTP_PASSWORD`)*

---

## 4. Build & Start Containers
```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```
*(Optional POC nodes: add `--profile poc` before `up` and set `WORKSPACE_SESSION_SECRET` in `.env.prod`.)*

Verify all 4 containers are healthy:
```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod ps
curl -fsS http://127.0.0.1:8000/api/v1/health
curl -fsS http://127.0.0.1:3000/api/health
curl -fsS http://127.0.0.1:3001/api/health
```

---

## 5. Configure Host Nginx & HTTPS (Certbot)
```bash
sudo cp deploy/nginx/xectec.conf.example /etc/nginx/sites-available/xectec.conf
sudo ln -sf /etc/nginx/sites-available/xectec.conf /etc/nginx/sites-enabled/xectec.conf
sudo nginx -t && sudo systemctl reload nginx

# Provision Let's Encrypt TLS certificates
sudo certbot --nginx -d xtportal.xectec.in -d xtadmin.xectec.in -d xtadminapi.xectec.in
```

---

## 6. Lock Down Starter Admin Accounts
After signing into `https://xtadmin.xectec.in` (`super@xectec.app` / `XecTecAdmin!2026`) and creating your real admin account(s) under **Settings → Staff**, disable the starter accounts:

```bash
docker compose -f /opt/xectec-platform/docker-compose.prod.yml --env-file /opt/xectec-platform/.env.prod \
  exec postgres psql -U xectec -d xectec_control_plane -c \
  "UPDATE admin_users SET is_active = FALSE WHERE email IN ('super@xectec.app', 'ops@xectec.app', 'finance@xectec.app', 'support@xectec.app');"
```

---

## Day-2 Operations

### View Logs
```bash
cd /opt/xectec-platform
docker compose -f docker-compose.prod.yml --env-file .env.prod logs -f control-plane-api portal admin
```

### Pull Updates & Redeploy (Zero Data Loss)
```bash
cd /opt/xectec-platform
git pull origin main
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

### Backup PostgreSQL
```bash
mkdir -p /opt/xectec-backups
docker compose -f /opt/xectec-platform/docker-compose.prod.yml --env-file /opt/xectec-platform/.env.prod \
  exec -T postgres pg_dump -U xectec -Fc xectec_control_plane > /opt/xectec-backups/xectec_$(date +%F).dump
```

> **Note on scaling:** `control-plane-api` intentionally runs `--workers 1` with `REDIS_URL=""` so in-memory rate limiting, the outbox relay, and the lifecycle sweep run safely without duplicate jobs or an extra Redis/worker container. If you later scale beyond 1 API worker or replica, reintroduce Redis (`REDIS_URL`) and split the background loops into a dedicated worker process.
