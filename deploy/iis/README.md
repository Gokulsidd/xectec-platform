# XecTec Platform — Deployment Modes

`xectec-platform` supports **three** production deployment topologies from the exact same codebase without code edits:

| Mode | Folder / Files | Frontend Hosting | URL Shape | When to Use |
| :--- | :--- | :--- | :--- | :--- |
| **1. IIS `Default Web Site` Sub-Applications (Recommended for `XECTECAPPSERVER`)** | [`deploy/iis/iisnode-subapp/`](./iisnode-subapp/) | `iisnode` + URL Rewrite (ZIP packages built via `npm run build:iis:all`) | `https://<host>/XecTecPortal` & `https://<host>/XecTecAdmin` | Deploying alongside existing IIS applications (`DocumentWorkspace`, `EWS_Portal`, etc.) under `Sites -> Default Web Site`. |
| **2. IIS Dedicated Subdomains (ARR Reverse Proxy)** | [`deploy/iis/arr-subdomain/`](./arr-subdomain/) | 4 NSSM services + IIS ARR reverse proxy (`NEXT_PUBLIC_BASE_PATH_URL` unset) | `https://portal.<domain>`, `https://admin.<domain>`, `https://api.<domain>` | Dedicated DNS subdomains with isolated IIS sites and separate SSL bindings. |
| **3. Docker / Linux Containers** | Root [`docker-compose.prod.yml`](../../docker-compose.prod.yml) | Containerized Next.js standalone + FastAPI + PostgreSQL (`NEXT_PUBLIC_BASE_PATH_URL` unset) | Root `/` behind Nginx / Traefik / Caddy / ALB | Cloud VM or Linux server container deployments. |

## How Dual-Mode `basePath` Works

- **Root Mode (Local Dev, Docker, ARR Subdomains):** Leave `NEXT_PUBLIC_BASE_PATH_URL` unset (or empty). Both `@xectec/portal` and `@xectec/admin` build and serve at `/`.
- **IIS Sub-Application Mode (`Default Web Site`):** Run `npm run build:iis:portal`, `npm run build:iis:admin`, or `npm run build:iis:all`. The packager sets `NEXT_PUBLIC_BASE_PATH_URL=/XecTecPortal` or `/XecTecAdmin` at build time, patches `server.js` for `iisnode` named pipes, adds a zero-rebuild `.env` loader shim, writes a hardened `web.config`, and creates ready-to-extract ZIPs in `dist/iis-subapp/`.

Start here for `XECTECAPPSERVER`:
- **[`iisnode-subapp/IIS_DEFAULT_WEBSITE_DEPLOYMENT_GUIDE.md`](./iisnode-subapp/IIS_DEFAULT_WEBSITE_DEPLOYMENT_GUIDE.md)**
