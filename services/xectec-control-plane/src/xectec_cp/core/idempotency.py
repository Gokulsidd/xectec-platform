"""HTTP Idempotency-Key guard backed by PostgreSQL idempotency_keys table."""

from __future__ import annotations

import hashlib
import json
from datetime import timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.core.db import utcnow
from xectec_cp.core.errors import ProblemDetailError
from xectec_cp.modules.governance.models import IdempotencyKeyRecord


def compute_request_hash(payload: Any) -> str:
    canonical = json.dumps(payload, sort_keys=True, default=str).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


async def check_idempotency(
    db: AsyncSession,
    *,
    key: str | None,
    scope: str,
    request_payload: Any,
) -> tuple[int, dict[str, Any]] | None:
    """Return cached (status_code, response_json) if key already succeeded, or raise 409 on payload mismatch."""
    if not key:
        return None

    trimmed = key.strip()
    if len(trimmed) < 8 or len(trimmed) > 128:
        raise ProblemDetailError(
            status_code=400,
            code="invalid_idempotency_key",
            title="Invalid Idempotency-Key",
            detail="Idempotency-Key must be between 8 and 128 characters.",
        )

    req_hash = compute_request_hash(request_payload)
    existing = (
        await db.execute(
            select(IdempotencyKeyRecord).where(
                IdempotencyKeyRecord.key == trimmed,
                IdempotencyKeyRecord.scope == scope,
            )
        )
    ).scalar_one_or_none()

    if existing is None:
        return None

    if existing.request_hash != req_hash:
        raise ProblemDetailError(
            status_code=409,
            code="idempotency_key_conflict",
            title="Idempotency-Key Conflict",
            detail="This Idempotency-Key was already used with a different request payload.",
        )

    return existing.status_code, existing.response_json


async def store_idempotency(
    db: AsyncSession,
    *,
    key: str | None,
    scope: str,
    request_payload: Any,
    status_code: int,
    response_json: dict[str, Any],
    ttl_hours: int = 24,
) -> None:
    if not key:
        return
    record = IdempotencyKeyRecord(
        key=key.strip(),
        scope=scope,
        request_hash=compute_request_hash(request_payload),
        status_code=status_code,
        response_json=response_json,
        expires_at=utcnow() + timedelta(hours=ttl_hours),
    )
    db.add(record)
