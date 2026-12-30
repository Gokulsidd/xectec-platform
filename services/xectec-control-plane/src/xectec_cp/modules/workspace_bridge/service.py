from __future__ import annotations

import asyncio
import json
import logging
import time
from contextlib import suppress
from datetime import timedelta
from typing import Any

import httpx
from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from xectec_cp.core.db import get_session_factory, utcnow
from xectec_cp.core.errors import ProblemDetailError
from xectec_cp.core.ids import new_uuid7
from xectec_cp.core.observability import record_api_activity
from xectec_cp.core.security import sign_bridge_payload
from xectec_cp.modules.app_nodes.models import AppNode
from xectec_cp.modules.governance.service import record_audit
from xectec_cp.modules.identity.models import AdminUser
from xectec_cp.modules.workspace_bridge.models import OutboxEvent, OutboxStatus
from xectec_cp.modules.workspace_bridge.schemas import (
    OutboxEventOut,
    OutboxRelaySummaryOut,
)

logger = logging.getLogger("xectec_cp.outbox")

_outbox_wake_event: asyncio.Event | None = None
_outbox_wake_loop: asyncio.AbstractEventLoop | None = None


def notify_outbox_ready() -> None:
    """Wake the background Outbox relay worker immediately after a DB commit."""
    ev = _outbox_wake_event
    loop = _outbox_wake_loop
    if ev is None or loop is None or loop.is_closed():
        return
    try:
        running = asyncio.get_running_loop()
    except RuntimeError:
        running = None
    if running is loop:
        ev.set()
    else:
        loop.call_soon_threadsafe(ev.set)


@event.listens_for(Session, "after_commit")
def _on_session_after_commit(session: Session) -> None:
    if session.info.pop("outbox_enqueued", False):
        notify_outbox_ready()


@event.listens_for(Session, "after_rollback")
def _on_session_after_rollback(session: Session) -> None:
    session.info.pop("outbox_enqueued", False)


async def outbox_relay_worker_loop(poll_interval_seconds: float = 3.0) -> None:
    """Background worker that pushes committed Outbox webhooks to App Nodes automatically."""
    global _outbox_wake_event, _outbox_wake_loop
    _outbox_wake_loop = asyncio.get_running_loop()
    _outbox_wake_event = asyncio.Event()
    logger.info("Outbox background relay worker started (poll=%ss)", poll_interval_seconds)

    try:
        while True:
            _outbox_wake_event.clear()
            try:
                factory = get_session_factory()
                # Drain bursts cleanly until no due pending events remain
                while True:
                    async with factory() as db:
                        summary = await relay_pending_outbox_events(db, limit=50)
                    if summary.processed == 0:
                        break
                    logger.info(
                        "Outbox auto-relay processed=%s delivered=%s failed=%s dead_letter=%s",
                        summary.processed,
                        summary.delivered,
                        summary.failed,
                        summary.dead_letter,
                    )
                    if summary.delivered == 0 and summary.processed > 0:
                        # Avoid tight spin if target node is offline; wait for backoff/poll
                        break
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("Outbox background relay cycle failed: %s", exc)

            with suppress(TimeoutError):
                await asyncio.wait_for(
                    _outbox_wake_event.wait(), timeout=poll_interval_seconds
                )
    except asyncio.CancelledError:
        logger.info("Outbox background relay worker stopped")
        raise
    finally:
        _outbox_wake_event = None
        _outbox_wake_loop = None


def enqueue_outbox_event(
    db: AsyncSession,
    *,
    workspace_id: str,
    app_node_id: str | None,
    event_type: str,
    payload: dict[str, Any],
    idempotency_key: str | None = None,
) -> OutboxEvent:
    """Write a durable sync event inside the caller's ACID transaction."""
    ev = OutboxEvent(
        workspace_id=workspace_id,
        app_node_id=app_node_id,
        event_type=event_type,
        idempotency_key=idempotency_key or f"{event_type}:{workspace_id}:{new_uuid7()}",
        payload_json=payload,
        status=OutboxStatus.PENDING.value,
        attempts=0,
        next_retry_at=utcnow(),
    )
    db.add(ev)
    db.sync_session.info["outbox_enqueued"] = True
    return ev


def resolve_bridge_target(event: OutboxEvent, node: AppNode) -> tuple[str, str]:
    base = node.bridge_api_url.rstrip("/")
    ws_id = event.workspace_id
    if event.event_type == "workspace.provision":
        return "POST", f"{base}/cp-bridge/v1/workspaces"
    if event.event_type == "entitlement.updated":
        return "PUT", f"{base}/cp-bridge/v1/workspaces/{ws_id}/entitlements"
    if event.event_type == "user.synced":
        return "POST", f"{base}/cp-bridge/v1/workspaces/{ws_id}/users/sync"
    if event.event_type == "workspace.lifecycle_changed":
        return "POST", f"{base}/cp-bridge/v1/workspaces/{ws_id}/lifecycle"
    return "POST", f"{base}/cp-bridge/v1/events"


async def relay_pending_outbox_events(
    db: AsyncSession,
    *,
    http_client: httpx.AsyncClient | None = None,
    limit: int = 50,
) -> OutboxRelaySummaryOut:
    """Deliver due outbox events to target App Nodes using signed HMAC requests and exponential backoff."""
    now = utcnow()
    stmt = (
        select(OutboxEvent)
        .where(
            OutboxEvent.status.in_([OutboxStatus.PENDING.value, OutboxStatus.FAILED.value]),
            OutboxEvent.next_retry_at <= now,
        )
        .order_by(OutboxEvent.created_at.asc(), OutboxEvent.id.asc())
        .limit(limit)
    )
    if db.bind is not None and db.bind.dialect.name != "sqlite":
        stmt = stmt.with_for_update(skip_locked=True)

    events = list((await db.execute(stmt)).scalars().all())
    if not events:
        return OutboxRelaySummaryOut(processed=0, delivered=0, failed=0, dead_letter=0)

    node_ids = {ev.app_node_id for ev in events if ev.app_node_id}
    nodes_map: dict[str, AppNode] = {}
    if node_ids:
        nodes = (
            await db.execute(select(AppNode).where(AppNode.id.in_(node_ids)))
        ).scalars().all()
        nodes_map = {n.id: n for n in nodes}

    delivered = 0
    failed = 0
    dead_letter = 0

    owns_client = http_client is None
    client = http_client or httpx.AsyncClient(timeout=8.0)

    try:
        for ev in events:
            node = nodes_map.get(ev.app_node_id or "")
            if node is None:
                ev.attempts += 1
                ev.last_error = "No target app_node assigned for outbox event."
                ev.status = OutboxStatus.DEAD_LETTER.value
                dead_letter += 1
                continue

            method, url = resolve_bridge_target(ev, node)
            raw_body = json.dumps(ev.payload_json, separators=(",", ":"), sort_keys=True).encode("utf-8")
            ts = str(int(utcnow().timestamp()))
            sig = sign_bridge_payload(ts, raw_body)
            headers = {
                "Content-Type": "application/json",
                "Idempotency-Key": ev.idempotency_key,
                "X-XecTec-Timestamp": ts,
                "X-XecTec-Signature": sig,
                "X-XecTec-Event": ev.event_type,
            }

            push_start = time.perf_counter()
            try:
                res = await client.request(method, url, content=raw_body, headers=headers)
                push_ms = max(1, int(round((time.perf_counter() - push_start) * 1000)))
                record_api_activity(
                    request_id=ev.id,
                    direction="outbound",
                    method=method,
                    path=url,
                    status_code=res.status_code,
                    duration_ms=push_ms,
                    category="outbox_push",
                    actor_type="system",
                    summary=f"Outbox pushed '{ev.event_type}' to {node.code}",
                    detail=f"workspaceId={ev.workspace_id[:12]}...",
                )
                if 200 <= res.status_code < 300:
                    ev.status = OutboxStatus.DELIVERED.value
                    ev.delivered_at = utcnow()
                    ev.last_error = None
                    delivered += 1
                else:
                    raise RuntimeError(f"HTTP {res.status_code}: {res.text[:240]}")
            except Exception as exc:
                push_ms = max(1, int(round((time.perf_counter() - push_start) * 1000)))
                if not str(exc).startswith("HTTP "):
                    record_api_activity(
                        request_id=ev.id,
                        direction="outbound",
                        method=method,
                        path=url,
                        status_code=502,
                        duration_ms=push_ms,
                        category="outbox_push",
                        actor_type="system",
                        summary=f"Outbox push '{ev.event_type}' failed to reach {node.code}",
                        detail=str(exc)[:180],
                    )
                ev.attempts += 1
                ev.last_error = str(exc)[:500]
                if ev.attempts >= ev.max_attempts:
                    ev.status = OutboxStatus.DEAD_LETTER.value
                    dead_letter += 1
                else:
                    backoff_sec = min(3600, 15 * (2 ** (ev.attempts - 1)))
                    ev.status = OutboxStatus.FAILED.value
                    ev.next_retry_at = utcnow() + timedelta(seconds=backoff_sec)
                    failed += 1
    finally:
        if owns_client:
            await client.aclose()

    await db.commit()
    return OutboxRelaySummaryOut(
        processed=len(events),
        delivered=delivered,
        failed=failed,
        dead_letter=dead_letter,
    )


async def list_outbox_events(
    db: AsyncSession, *, status_filter: str | None = None, limit: int = 100
) -> list[OutboxEventOut]:
    stmt = select(OutboxEvent).order_by(OutboxEvent.created_at.desc()).limit(limit)
    if status_filter and status_filter != "all":
        stmt = stmt.where(OutboxEvent.status == status_filter)
    rows = (await db.execute(stmt)).scalars().all()
    return [OutboxEventOut.model_validate(r) for r in rows]


async def retry_outbox_event(
    db: AsyncSession, *, actor: AdminUser, event_id: str, request_id: str | None = None
) -> OutboxEventOut:
    ev = (
        await db.execute(select(OutboxEvent).where(OutboxEvent.id == event_id))
    ).scalar_one_or_none()
    if ev is None:
        raise ProblemDetailError(
            status_code=404,
            code="outbox_event_not_found",
            title="Outbox Event Not Found",
            detail="The requested outbox event does not exist.",
        )

    ev.status = OutboxStatus.PENDING.value
    ev.attempts = 0
    ev.next_retry_at = utcnow()
    ev.last_error = None
    db.sync_session.info["outbox_enqueued"] = True
    record_audit(
        db,
        actor_type="admin",
        actor_id=actor.id,
        action="outbox.event_retried",
        target_type="outbox_event",
        target_id=ev.id,
        request_id=request_id,
    )
    await db.commit()
    await db.refresh(ev)
    return OutboxEventOut.model_validate(ev)
