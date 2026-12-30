from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter, Depends, Header, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.core.db import get_db
from xectec_cp.core.entitlement_keys import get_public_jwks
from xectec_cp.core.errors import ProblemDetailError
from xectec_cp.core.security import verify_bridge_signature
from xectec_cp.modules.entitlements.schemas import (
    DpAuthResolveRequest,
    DpAuthResolveResponse,
    UsageMetricOut,
    UsageTelemetryBatchRequest,
)
from xectec_cp.modules.entitlements.service import (
    ingest_usage_telemetry,
    resolve_dp_auth,
)

well_known_router = APIRouter(tags=["jwks"])
dp_router = APIRouter(prefix="/dp", tags=["data-plane"])


async def require_dp_hmac_signature(
    request: Request,
    timestamp: str | None = Header(default=None, alias="X-XecTec-Timestamp"),
    signature: str | None = Header(default=None, alias="X-XecTec-Signature"),
) -> None:
    """Protect Data Plane internal endpoints with HMAC-SHA256 + 5-minute replay window."""
    if not timestamp or not signature:
        raise ProblemDetailError(
            status_code=401,
            code="bridge_signature_missing",
            title="Service Signature Required",
            detail="Missing X-XecTec-Timestamp or X-XecTec-Signature headers.",
        )
    try:
        ts_int = int(timestamp)
    except ValueError as exc:
        raise ProblemDetailError(
            status_code=401,
            code="bridge_timestamp_invalid",
            title="Invalid Timestamp",
            detail="X-XecTec-Timestamp must be a valid Unix timestamp.",
        ) from exc

    if abs(int(time.time()) - ts_int) > 300:
        raise ProblemDetailError(
            status_code=401,
            code="bridge_timestamp_expired",
            title="Expired Request Timestamp",
            detail="Request timestamp is outside the 5-minute replay window.",
        )

    raw_body = await request.body()
    if not verify_bridge_signature(timestamp, raw_body, signature):
        raise ProblemDetailError(
            status_code=401,
            code="bridge_signature_invalid",
            title="Invalid Service Signature",
            detail="HMAC signature verification failed.",
        )


@well_known_router.get("/.well-known/jwks.json")
async def well_known_jwks(response: Response) -> dict[str, Any]:
    response.headers["Cache-Control"] = "public, max-age=3600"
    return get_public_jwks()


@dp_router.get("/jwks.json")
async def dp_jwks(response: Response) -> dict[str, Any]:
    response.headers["Cache-Control"] = "public, max-age=3600"
    return get_public_jwks()


@dp_router.post(
    "/auth/resolve",
    response_model=DpAuthResolveResponse,
    dependencies=[Depends(require_dp_hmac_signature)],
)
async def dp_auth_resolve_route(
    payload: DpAuthResolveRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return await resolve_dp_auth(db, payload)


@dp_router.post(
    "/telemetry/usage",
    response_model=list[UsageMetricOut],
    dependencies=[Depends(require_dp_hmac_signature)],
)
async def dp_telemetry_usage_route(
    payload: UsageTelemetryBatchRequest,
    db: AsyncSession = Depends(get_db),
):
    return await ingest_usage_telemetry(db, payload)
