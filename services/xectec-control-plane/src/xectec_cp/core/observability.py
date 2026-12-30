from __future__ import annotations

import logging
import re
import time
from collections import deque
from threading import Lock
from typing import Any

from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware

from xectec_cp.core.db import utcnow
from xectec_cp.core.ids import new_uuid7

_SENSITIVE_KEYS = re.compile(
    r"(password|secret|token|authorization|cookie|otp|code|key|signature)",
    re.IGNORECASE,
)


def redact_dict(data: dict[str, Any]) -> dict[str, Any]:
    sanitized: dict[str, Any] = {}
    for k, v in data.items():
        if _SENSITIVE_KEYS.search(k):
            sanitized[k] = "[REDACTED]"
        elif isinstance(v, dict):
            sanitized[k] = redact_dict(v)
        else:
            sanitized[k] = v
    return sanitized


logger = logging.getLogger("xectec_cp")

_ACTIVITY_LOCK = Lock()
_ACTIVITY_BUFFER: deque[dict[str, Any]] = deque(maxlen=300)

_SKIP_PATHS = (
    "/health",
    "/api/v1/health",
    "/api/v1/admin/api-activity",
)


def _classify_request(method: str, path: str, has_hmac: bool) -> tuple[str, str, str]:
    """Return (category, actor_type, plain_english_summary) for a Control Plane API request."""
    m = method.upper()
    if path.startswith("/.well-known/jwks.json") or path.startswith("/api/v1/dp/jwks"):
        return "jwks", "app_node", "App Server fetched Ed25519 public keys (JWKS)"
    if path.startswith("/api/v1/dp/auth/resolve"):
        return "data_plane", "app_node", "App Server verified Microsoft user login & node routing"
    if path.startswith("/api/v1/dp/telemetry/usage"):
        return "data_plane", "app_node", "App Server pushed workspace storage & usage telemetry"
    if path.startswith("/api/v1/onboarding/register"):
        return "onboarding", "customer", "Customer registered new Personal or Business workspace"
    if path.startswith("/api/v1/invites/"):
        if path.endswith("/accept"):
            return "onboarding", "customer", "Invited teammate accepted workspace invitation"
        return "onboarding", "public", "Teammate opened invitation details (/join)"
    if path.startswith("/api/v1/sales/inquiries"):
        return "onboarding", "public", "Customer submitted Gold Enterprise inquiry"
    if path.startswith("/api/v1/auth/microsoft/verify"):
        return "auth", "customer", "Customer verified Microsoft (/common) identity"
    if path.startswith("/api/v1/auth/otp/send"):
        return "auth", "customer", "Sent 6-digit Email OTP verification code"
    if path.startswith("/api/v1/auth/otp/verify"):
        return "auth", "customer", "Customer verified 6-digit Email OTP code"
    if path.startswith("/api/v1/auth/refresh"):
        return "auth", "customer", "Rotated customer HttpOnly refresh session"
    if path.startswith("/api/v1/auth/logout"):
        return "auth", "customer", "Customer signed out of Portal"
    if path.startswith("/api/v1/auth/me"):
        return "auth", "customer", "Checked active customer session"
    if path.startswith("/api/v1/admin/auth/login"):
        return "auth", "admin", "Staff operator signed into Admin Ops Console"
    if path.startswith("/api/v1/admin/auth/logout"):
        return "auth", "admin", "Staff operator signed out of Admin Ops Console"
    if path.startswith("/api/v1/admin/auth/me"):
        return "auth", "admin", "Verified staff operator session"
    if path.startswith("/api/v1/console/invoices/") and path.endswith("/payments"):
        return "billing", "customer", "Customer submitted Bank / PromptPay / PO payment reference"
    if path.startswith("/api/v1/console/subscription/upgrade"):
        return "billing", "customer", "Customer requested plan/seat upgrade invoice"
    if path.startswith("/api/v1/console/invites"):
        return (
            "console",
            "customer",
            "Org Admin created teammate invite" if m == "POST" else "Org Admin revoked invite",
        )
    if path.startswith("/api/v1/console/members"):
        return "console", "customer", f"Customer console team members ({m})"
    if path.startswith("/api/v1/console/"):
        return "console", "customer", "Loaded Customer Console overview & subscription"
    if path.startswith("/api/v1/admin/payments/") and path.endswith("/verify"):
        return "billing", "admin", "Finance verified payment ref & triggered workspace activation"
    if path.startswith("/api/v1/admin/invoices/") and "/payments/record" in path:
        return "billing", "admin", "Finance recorded offline payment reference (Maker-Checker)"
    if path.startswith("/api/v1/admin/invoices/") and "/credit-notes" in path:
        return "billing", "admin", "Finance issued Credit Note adjustment"
    if path.startswith("/api/v1/admin/invoices") or path.startswith("/api/v1/admin/payments"):
        return "billing", "admin", "Admin loaded Invoices & Payment Verification queue"
    if path.startswith("/api/v1/admin/workspaces/") and path.endswith("/control"):
        return "admin", "admin", "Ops updated workspace plan, node, seats, or status"
    if path.startswith("/api/v1/admin/workspaces/") and "/overrides" in path:
        return (
            "admin",
            "admin",
            "Ops granted time-bounded Add-On override"
            if m == "POST"
            else "Ops revoked Add-On override",
        )
    if path.startswith("/api/v1/admin/outbox/relay-now"):
        return "outbox_push", "admin", "Ops flushed pending Outbox webhooks to App Nodes"
    if path.startswith("/api/v1/admin/subscriptions/run-lifecycle-sweep"):
        return "admin", "admin", "Ops ran Subscription Lifecycle & Dunning Sweep"
    if path.startswith("/api/v1/admin/inquiries/") and path.endswith("/convert"):
        return "admin", "admin", "Ops converted Gold inquiry into Workspace & Invoice"
    if path.startswith("/api/v1/admin/app-nodes"):
        return (
            "admin",
            "admin",
            "Ops registered or updated regional App Node"
            if m in {"POST", "PATCH"}
            else "Admin listed regional App Nodes",
        )
    if path.startswith("/api/v1/admin/catalog/"):
        return (
            "catalog",
            "admin",
            "Super Admin published DB catalog or tax update"
            if m in {"POST", "PUT"}
            else "Admin inspected DB catalog plans & tax rules",
        )
    if path.startswith("/api/v1/admin/"):
        return "admin", "admin", f"Admin API {m} {path}"
    if path.startswith("/api/v1/public/catalog/quote-preview"):
        return "catalog", "public", "Calculated live multi-currency VAT/GST quote preview"
    if path.startswith("/api/v1/public/catalog"):
        return "catalog", "public", "Loaded live DB-versioned pricing catalog"

    actor = "app_node" if has_hmac else "public"
    return "general", actor, f"{m} {path}"


def record_api_activity(
    *,
    request_id: str,
    direction: str,
    method: str,
    path: str,
    status_code: int,
    duration_ms: int,
    category: str,
    actor_type: str,
    summary: str,
    detail: str | None = None,
) -> None:
    entry = {
        "id": request_id,
        "timestamp": utcnow().isoformat(),
        "direction": direction,
        "method": method.upper(),
        "path": path,
        "statusCode": status_code,
        "durationMs": duration_ms,
        "category": category,
        "actorType": actor_type,
        "summary": summary,
        "detail": detail,
    }
    with _ACTIVITY_LOCK:
        _ACTIVITY_BUFFER.appendleft(entry)


def list_api_activity(
    *, category: str | None = None, limit: int = 120
) -> list[dict[str, Any]]:
    with _ACTIVITY_LOCK:
        items = list(_ACTIVITY_BUFFER)
    if category and category != "all":
        items = [i for i in items if i["category"] == category]
    return items[:limit]


def clear_api_activity() -> int:
    with _ACTIVITY_LOCK:
        count = len(_ACTIVITY_BUFFER)
        _ACTIVITY_BUFFER.clear()
    return count


class RequestContextMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        req_id = request.headers.get("X-Request-ID") or new_uuid7()
        request.state.request_id = req_id
        start = time.perf_counter()
        response = await call_next(request)
        response.headers["X-Request-ID"] = req_id

        path = request.url.path
        if request.method != "OPTIONS" and not any(path.startswith(p) for p in _SKIP_PATHS):
            duration_ms = max(1, int(round((time.perf_counter() - start) * 1000)))
            has_hmac = bool(request.headers.get("X-XecTec-Signature"))
            category, actor_type, summary = _classify_request(
                request.method, path, has_hmac
            )
            # Keep safe query hints (never tokens/codes)
            qs_parts: list[str] = []
            for k, v in request.query_params.items():
                if not _SENSITIVE_KEYS.search(k):
                    qs_parts.append(f"{k}={v}")
            detail = f"?{'&'.join(qs_parts)}" if qs_parts else None
            record_api_activity(
                request_id=req_id,
                direction="inbound",
                method=request.method,
                path=path,
                status_code=response.status_code,
                duration_ms=duration_ms,
                category=category,
                actor_type=actor_type,
                summary=summary,
                detail=detail,
            )

        return response
