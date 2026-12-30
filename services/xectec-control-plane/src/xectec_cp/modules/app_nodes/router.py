from __future__ import annotations

from fastapi import APIRouter, Depends, Header, Query, Request, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.core.db import get_db
from xectec_cp.core.idempotency import check_idempotency, store_idempotency
from xectec_cp.modules.app_nodes.schemas import (
    AppNodeOut,
    CreateAppNodeRequest,
    UpdateAppNodeRequest,
)
from xectec_cp.modules.app_nodes.service import (
    create_app_node,
    list_app_nodes,
    update_app_node,
)
from xectec_cp.modules.identity.dependencies import require_admin_roles
from xectec_cp.modules.identity.models import AdminRole, AdminUser

router = APIRouter(prefix="/admin/app-nodes", tags=["app-nodes"])


@router.get("", response_model=list[AppNodeOut])
async def admin_list_app_nodes(
    response: Response,
    region: str | None = Query(default=None),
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
    return await list_app_nodes(db, region_code=region)


@router.post("", response_model=AppNodeOut, status_code=status.HTTP_201_CREATED)
async def admin_create_app_node(
    payload: CreateAppNodeRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    actor: AdminUser = Depends(
        require_admin_roles(AdminRole.SUPER_ADMIN, AdminRole.OPS_ADMIN)
    ),
    db: AsyncSession = Depends(get_db),
):
    payload_dict = payload.model_dump(mode="json")
    cached = await check_idempotency(
        db, key=idempotency_key, scope="admin.app_nodes.create", request_payload=payload_dict
    )
    if cached is not None:
        return JSONResponse(status_code=cached[0], content=cached[1])

    created = await create_app_node(
        db,
        actor=actor,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )
    if idempotency_key:
        await store_idempotency(
            db,
            key=idempotency_key,
            scope="admin.app_nodes.create",
            request_payload=payload_dict,
            status_code=status.HTTP_201_CREATED,
            response_json=created.model_dump(mode="json", by_alias=True),
        )
        await db.commit()
    return created


@router.patch("/{node_id}", response_model=AppNodeOut)
async def admin_update_app_node(
    node_id: str,
    payload: UpdateAppNodeRequest,
    request: Request,
    actor: AdminUser = Depends(
        require_admin_roles(AdminRole.SUPER_ADMIN, AdminRole.OPS_ADMIN)
    ),
    db: AsyncSession = Depends(get_db),
):
    return await update_app_node(
        db,
        actor=actor,
        node_id=node_id,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )
