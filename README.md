# XecTec EWS Platform Monorepo

Production-grade SaaS Registration, Onboarding, Subscription Control, Reference-Based Billing, and Regional App Workspace Integration platform for **XecTec Enterprise Workspace Suite (EWS)**.

## Architecture & Workspace Layout

```text
xectec-platform/
├── docker-compose.yml              # Local dev infrastructure (PostgreSQL 16, Mailpit)
├── docker-compose.prod.yml         # Production stack (Postgres, Control Plane API, Portal, Admin + optional POC profile)
├── .env.prod.example               # Production environment template
├── deploy/
│   ├── DOCKER_DEPLOYMENT_GUIDE.md  # Linux Docker + host Nginx + Certbot runbook
│   └── nginx/xectec.conf.example   # Host Nginx reverse proxy config for portal., admin., api. subdomains
├── package.json                    # npm workspaces orchestrating UI kit + all 3 Next.js apps
├── docs/
│   └── DMS_BACKEND_INTEGRATION_GUIDE.md   # Complete wire-protocol handoff kit for the DMS / App Workspace team
├── packages/
│   └── ui/                         # @xectec/ui — Preserved xectec-web Fluent-2 tokens, .xt-* classes, shadcn/ui primitives & composites
├── apps/
│   ├── xectec-portal/              # Next.js 15 TS (:3000) — Public /pricing, /signup, /login, /join, /contact-sales, /console, /billing
│   ├── xectec-admin/               # Next.js 15 TS (:3001) — Isolated Internal Ops, Finance (Maker-Checker), Inquiries & Settings Console
│   └── xectec-workspace-poc/       # Next.js 15 TS (:3011 app1, :3012 app2) — Reference App Workspace (Ed25519, HMAC webhooks, 4-Gate tester, Embedded Settings)
└── services/
    └── xectec-control-plane/       # Python 3.12+ FastAPI Modular Monolith (:8000) + Alembic + in-process Outbox/Lifecycle loops
```

---

## Local Development Quick Start

### 1. Start Infrastructure (PostgreSQL 16, Mailpit)
```powershell
docker compose up -d
```

### 2. Migrate, Seed & Boot Control Plane API (`:8000`)
```powershell
cd services/xectec-control-plane
copy .env.example .env
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe scripts\seed.py
.\.venv\Scripts\uvicorn.exe xectec_cp.main:app --reload --port 8000
```
*(The API lifespan runs both the transactional Outbox webhook relay and the 5-minute subscription lifecycle sweep automatically.)*

### 3. Boot Frontends & Reference App Nodes
```powershell
# Customer Portal (http://localhost:3000)
npm run dev:portal

# Isolated Internal Admin Console (http://localhost:3001)
npm run dev:admin

# Reference Regional App Nodes (optional side-by-side E2E test)
npm run dev:app1   # th-app-01 -> http://localhost:3011
npm run dev:app2   # th-app-02 -> http://localhost:3012
```

### Seeded Dev Admin Personas (Local Dev Only)
- **Super Admin:** `super@xectec.app` / `XecTecAdmin!2026`
- **Ops Admin:** `ops@xectec.app` / `XecTecOps!2026`
- **Finance Admin:** `finance@xectec.app` / `XecTecFinance!2026`
- **Support Read-Only:** `support@xectec.app` / `XecTecSupport!2026`

### Reset Local Database for Fresh Testing
```powershell
# Truncate all tables, flush dev Redis cache, and re-seed fresh catalog, local app nodes & dev admins
npm run db:reset

# Optional flags via Python directly:
#   --zero-nodes  Reset app_nodes active_tenants counts to 0 after seeding
#   --no-seed     Leave all tables completely empty
```

---

## Docker Production Deployment (`docker-compose.prod.yml`)

Deploy all 4 core containers (`postgres`, `control-plane-api`, `portal`, `admin`) behind host **Nginx** on `xtportal.xectec.in`, `xtadmin.xectec.in`, and `xtadminapi.xectec.in` at root `/`:

1. Copy `.env.prod.example` to `.env.prod` and generate strong 64-byte secrets + an `Ed25519` signing keypair:
   ```bash
   cp .env.prod.example .env.prod
   docker run --rm -v "$(pwd)/services/xectec-control-plane/scripts:/scripts" python:3.12-slim \
     sh -c "pip install -q cryptography && python /scripts/generate_prod_secrets.py"
   ```
2. Start the production stack (runs `alembic upgrade head` + idempotent catalog seed automatically on API boot):
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
   ```
   *(To also run the reference POC workspace nodes, append `--profile poc`.)*
3. Configure host Nginx using [`deploy/nginx/xectec.conf.example`](./deploy/nginx/xectec.conf.example) and follow [`deploy/DOCKER_DEPLOYMENT_GUIDE.md`](./deploy/DOCKER_DEPLOYMENT_GUIDE.md) for Certbot TLS, locking down starter admin accounts, updates, and backups.

---

## Verification & Quality Gates

```powershell
# Backend lint & test suite (Phase 1, Phase 2 & Phase 6 production guardrails)
cd services/xectec-control-plane
.\.venv\Scripts\ruff.exe check src tests scripts alembic
.\.venv\Scripts\pytest.exe -q

# Monorepo TypeScript, ESLint & Next.js production builds
npm run typecheck
npm run lint
npm run build
```

For complete documentation, handoff guides, and live demo walkthroughs, see:
- [`docs/DEV_QUICK_SUMMARY.md`](./docs/DEV_QUICK_SUMMARY.md) — 1-page dev-to-dev plain-English summary (what's completed, 5 endpoints to build, why & when each runs)
- [`docs/LEAD_SUMMARY_SCOPE_SPLIT.md`](./docs/LEAD_SUMMARY_SCOPE_SPLIT.md) — Crisp plain-English split of what our side covered vs. what the App Backend team needs to implement
- [`docs/APP_BACKEND_IMPLEMENTATION_PLAYBOOK.md`](./docs/APP_BACKEND_IMPLEMENTATION_PLAYBOOK.md) — Developer-ready App Backend implementation blueprint (services, SQL/Redis schemas, naming conventions, exact payloads/headers & end-to-end trace)
- [`docs/SYSTEM_WORKFLOW_PLAIN_ENGLISH.md`](./docs/SYSTEM_WORKFLOW_PLAIN_ENGLISH.md) — Plain-English end-to-end workflow, Control Plane ↔ App Server channels, HMAC/Ed25519, and Add-On Overrides
- [`docs/TEAM_HANDOFF_GUIDE.md`](./docs/TEAM_HANDOFF_GUIDE.md) — Full handoff documentation for DMS Backend, Frontend, DevOps, and Ops/Finance teams
- [`docs/DMS_BACKEND_INTEGRATION_GUIDE.md`](./docs/DMS_BACKEND_INTEGRATION_GUIDE.md) — Exact JSON schemas & wire protocol for DMS integration
- [`docs/TOMORROW_DEMO_WALKTHROUGH.md`](./docs/TOMORROW_DEMO_WALKTHROUGH.md) — Presenter coaching & step-by-step live demo walkthrough script
