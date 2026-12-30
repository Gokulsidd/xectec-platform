from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.core.db import get_db
from xectec_cp.core.observability import clear_api_activity, list_api_activity
from xectec_cp.modules.governance.schemas import AuditLogListOut, AuditLogOut
from xectec_cp.modules.governance.service import list_audit_logs
from xectec_cp.modules.identity.dependencies import require_admin_roles
from xectec_cp.modules.identity.models import AdminRole, AdminUser

router = APIRouter(prefix="/admin/audit-logs", tags=["governance"])
activity_router = APIRouter(prefix="/admin/api-activity", tags=["governance"])


@router.get("", response_model=AuditLogListOut)
async def get_audit_logs(
    response: Response,
    action: str | None = Query(default=None),
    target_type: str | None = Query(default=None, alias="targetType"),
    target_id: str | None = Query(default=None, alias="targetId"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _admin: AdminUser = Depends(
        require_admin_roles(
            AdminRole.SUPER_ADMIN,
            AdminRole.OPS_ADMIN,
            AdminRole.FINANCE_ADMIN,
            AdminRole.SUPPORT_READONLY,
        )
    ),
    db: AsyncSession = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    rows, total = await list_audit_logs(
        db,
        action=action,
        target_type=target_type,
        target_id=target_id,
        limit=limit,
        offset=offset,
    )
    return AuditLogListOut(
        items=[AuditLogOut.model_validate(r) for r in rows],
        total=total,
    )


@activity_router.get("")
async def get_live_api_activity(
    response: Response,
    category: str | None = Query(default="all"),
    limit: int = Query(default=120, ge=1, le=300),
    _admin: AdminUser = Depends(
        require_admin_roles(
            AdminRole.SUPER_ADMIN,
            AdminRole.OPS_ADMIN,
            AdminRole.FINANCE_ADMIN,
            AdminRole.SUPPORT_READONLY,
        )
    ),
) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    items = list_api_activity(category=category, limit=limit)
    return {"items": items, "total": len(items)}


@activity_router.delete("")
async def reset_live_api_activity(
    _admin: AdminUser = Depends(
        require_admin_roles(AdminRole.SUPER_ADMIN, AdminRole.OPS_ADMIN)
    ),
) -> dict[str, int]:
    cleared = clear_api_activity()
    return {"cleared": cleared}
