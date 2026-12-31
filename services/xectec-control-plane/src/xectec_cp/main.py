from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import APIRouter, FastAPI, Response
from fastapi.middleware.cors import CORSMiddleware

from xectec_cp.core.config import get_settings
from xectec_cp.core.db import get_session_factory, utcnow
from xectec_cp.core.errors import register_exception_handlers
from xectec_cp.core.observability import RequestContextMiddleware
from xectec_cp.modules.app_nodes.router import router as app_nodes_router
from xectec_cp.modules.billing.router import admin_billing_router
from xectec_cp.modules.catalog.router import (
    admin_catalog_router,
    public_catalog_router,
)
from xectec_cp.modules.entitlements.router import dp_router, well_known_router
from xectec_cp.modules.governance.router import (
    activity_router as api_activity_router,
)
from xectec_cp.modules.governance.router import router as governance_router
from xectec_cp.modules.identity.router import admin_auth_router, customer_auth_router
from xectec_cp.modules.subscriptions.lifecycle import run_subscription_lifecycle_sweep
from xectec_cp.modules.subscriptions.router import (
    admin_subscriptions_router,
    sales_router,
)
from xectec_cp.modules.tenants.router import (
    console_router,
    invites_router,
    onboarding_router,
)
from xectec_cp.modules.workspace_bridge.router import router as outbox_router
from xectec_cp.modules.workspace_bridge.service import outbox_relay_worker_loop

logger = logging.getLogger("xectec_cp.lifecycle")


async def _lifecycle_sweep_loop(interval_seconds: float = 300.0) -> None:
    """Periodic background sweep for trial expiration, grace periods, and overrides."""
    factory = get_session_factory()
    logger.info("Lifecycle background sweep started (interval=%ss)", interval_seconds)
    try:
        while True:
            try:
                async with factory() as db:
                    sweep = await run_subscription_lifecycle_sweep(db)
                    if any(sweep.values()):
                        logger.info("Lifecycle sweep transitions: %s", sweep)
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Unhandled error in lifecycle sweep cycle")
            await asyncio.sleep(interval_seconds)
    except asyncio.CancelledError:
        logger.info("Lifecycle background sweep stopped")
        raise


def create_app() -> FastAPI:
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        bg_tasks: list[asyncio.Task[None]] = []
        if settings.app_env != "test":
            bg_tasks.append(
                asyncio.create_task(outbox_relay_worker_loop(poll_interval_seconds=3.0))
            )
            bg_tasks.append(
                asyncio.create_task(_lifecycle_sweep_loop(interval_seconds=300.0))
            )
        try:
            yield
        finally:
            for task in bg_tasks:
                task.cancel()
                with suppress(asyncio.CancelledError):
                    await task

    app = FastAPI(
        title="XecTec EWS Control Plane API",
        version=settings.app_version,
        root_path=settings.app_root_path,
        lifespan=lifespan,
        description=(
            "Production SaaS Control Plane for XecTec Enterprise Workspace Suite: "
            "Identity & RBAC, DB-Versioned Multi-Currency Catalog, Cell App Nodes "
            "(app1/app2), Subscriptions, Ed25519 Entitlements, Reference Billing & Workspace Sync."
        ),
    )

    app.add_middleware(RequestContextMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.app_allowed_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=[
            "Authorization",
            "Content-Type",
            "Idempotency-Key",
            "X-Request-ID",
            "X-Requested-With",
            "X-XecTec-Timestamp",
            "X-XecTec-Signature",
        ],
    )
    register_exception_handlers(app)

    @app.get("/health", tags=["health"])
    @app.get("/api/v1/health", tags=["health"])
    async def health(response: Response) -> dict[str, str]:
        response.headers["Cache-Control"] = "no-store"
        return {
            "status": "ok",
            "service": settings.app_name,
            "timestampUtc": utcnow().isoformat(),
        }

    # RFC 7517 public Ed25519 JWKS endpoint
    app.include_router(well_known_router)

    api_v1 = APIRouter(prefix="/api/v1")
    api_v1.include_router(public_catalog_router)
    api_v1.include_router(customer_auth_router)
    api_v1.include_router(onboarding_router)
    api_v1.include_router(console_router)
    api_v1.include_router(invites_router)
    api_v1.include_router(sales_router)
    api_v1.include_router(dp_router)
    api_v1.include_router(admin_auth_router)
    api_v1.include_router(admin_catalog_router)
    api_v1.include_router(app_nodes_router)
    api_v1.include_router(admin_subscriptions_router)
    api_v1.include_router(admin_billing_router)
    api_v1.include_router(outbox_router)
    api_v1.include_router(governance_router)
    api_v1.include_router(api_activity_router)
    app.include_router(api_v1)

    return app


app = create_app()
