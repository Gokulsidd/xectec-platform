from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.core.db import get_db
from xectec_cp.modules.identity.dependencies import require_admin_roles
from xectec_cp.modules.identity.models import AdminRole, AdminUser
from xectec_cp.modules.workspace_bridge.schemas import (
    OutboxEventOut,
    OutboxRelaySummaryOut,
)
from xectec_cp.modules.workspace_bridge.service import (
    list_outbox_events,
    relay_pending_outbox_events,
    retry_outbox_event,
)

router = APIRouter(prefix="/admin/outbox", tags=["workspace-bridge"])


@router.get("", response_model=list[OutboxEventOut])
async def admin_list_outbox(
    response: Response,
    status: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=200),
    _admin: AdminUser = Depends(
        require_admin_roles(
            AdminRole.SUPER_ADMIN,
            AdminRole.OPS_ADMIN,
            AdminRole.SUPPORT_READONLY,
        )
    ),
    db: AsyncSession = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return await list_outbox_events(db, status_filter=status, limit=limit)


@router.post("/{event_id}/retry", response_model=OutboxEventOut)
async def admin_retry_outbox(
    event_id: str,
    request: Request,
    actor: AdminUser = Depends(
        require_admin_roles(AdminRole.SUPER_ADMIN, AdminRole.OPS_ADMIN)
    ),
    db: AsyncSession = Depends(get_db),
):
    return await retry_outbox_event(
        db,
        actor=actor,
        event_id=event_id,
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/relay-now", response_model=OutboxRelaySummaryOut)
async def admin_relay_outbox_now(
    _actor: AdminUser = Depends(
        require_admin_roles(AdminRole.SUPER_ADMIN, AdminRole.OPS_ADMIN)
    ),
    db: AsyncSession = Depends(get_db),
):
    return await relay_pending_outbox_events(db)
