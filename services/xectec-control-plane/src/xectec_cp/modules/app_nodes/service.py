from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.core.errors import ProblemDetailError
from xectec_cp.modules.app_nodes.models import AppNode, AppNodeStatus
from xectec_cp.modules.app_nodes.schemas import (
    AppNodeOut,
    CreateAppNodeRequest,
    UpdateAppNodeRequest,
)
from xectec_cp.modules.governance.service import record_audit
from xectec_cp.modules.identity.models import AdminUser


def _to_node_out(node: AppNode, recommended_id: str | None = None) -> AppNodeOut:
    pct = int(round((node.active_tenants / max(1, node.max_tenants)) * 100))
    return AppNodeOut(
        id=node.id,
        code=node.code,
        display_name=node.display_name,
        region_code=node.region_code,
        launch_url=node.launch_url,
        bridge_api_url=node.bridge_api_url,
        max_tenants=node.max_tenants,
        max_users=node.max_users,
        active_tenants=node.active_tenants,
        utilization_pct=min(100, pct),
        is_recommended=node.id == recommended_id,
        status=node.status,
        is_self_serve_eligible=node.is_self_serve_eligible,
        version=node.version,
        created_at=node.created_at,
        updated_at=node.updated_at,
    )


async def list_app_nodes(
    db: AsyncSession, *, region_code: str | None = None
) -> list[AppNodeOut]:
    stmt = select(AppNode).order_by(AppNode.region_code.asc(), AppNode.code.asc())
    if region_code:
        stmt = stmt.where(AppNode.region_code == region_code.strip().upper())
    nodes = list((await db.execute(stmt)).scalars().all())

    eligible = [
        n
        for n in nodes
        if n.status == AppNodeStatus.ACTIVE.value and n.active_tenants < n.max_tenants
    ]
    recommended_id: str | None = None
    if eligible:
        recommended_id = min(
            eligible, key=lambda n: (n.active_tenants / max(1, n.max_tenants), n.code)
        ).id

    return [_to_node_out(n, recommended_id=recommended_id) for n in nodes]


async def select_least_loaded_node(
    db: AsyncSession, *, region_code: str = "TH", self_serve_only: bool = True
) -> AppNode:
    """Pick the least-loaded active node in region_code (with global fallback if region has none)."""
    stmt = select(AppNode).where(
        AppNode.status == AppNodeStatus.ACTIVE.value,
        AppNode.active_tenants < AppNode.max_tenants,
    )
    if self_serve_only:
        stmt = stmt.where(AppNode.is_self_serve_eligible.is_(True))

    candidates = list((await db.execute(stmt)).scalars().all())
    regional = [c for c in candidates if c.region_code == region_code.strip().upper()]
    pool = regional or candidates
    if not pool:
        raise ProblemDetailError(
            status_code=503,
            code="no_available_app_node",
            title="No Available App Node Capacity",
            detail="All app nodes are currently at capacity or offline.",
        )

    return min(pool, key=lambda n: (n.active_tenants / max(1, n.max_tenants), n.code))


async def create_app_node(
    db: AsyncSession,
    *,
    actor: AdminUser,
    payload: CreateAppNodeRequest,
    request_id: str | None = None,
) -> AppNodeOut:
    existing = (
        await db.execute(select(AppNode).where(AppNode.code == payload.code))
    ).scalar_one_or_none()
    if existing is not None:
        raise ProblemDetailError(
            status_code=409,
            code="app_node_code_exists",
            title="App Node Code Exists",
            detail=f"App node '{payload.code}' already exists.",
        )

    node = AppNode(
        code=payload.code,
        display_name=payload.display_name.strip(),
        region_code=payload.region_code.strip().upper(),
        launch_url=str(payload.launch_url).rstrip("/"),
        bridge_api_url=str(payload.bridge_api_url).rstrip("/"),
        bridge_secret_ref=payload.bridge_secret_ref.strip(),
        max_tenants=payload.max_tenants,
        max_users=payload.max_users,
        active_tenants=0,
        status=AppNodeStatus.ACTIVE.value,
        is_self_serve_eligible=payload.is_self_serve_eligible,
        version=1,
    )
    db.add(node)
    await db.flush()
    record_audit(
        db,
        actor_type="admin",
        actor_id=actor.id,
        action="app_node.created",
        target_type="app_node",
        target_id=node.id,
        after_json={
            "code": node.code,
            "regionCode": node.region_code,
            "launchUrl": node.launch_url,
            "maxTenants": node.max_tenants,
        },
        request_id=request_id,
    )
    await db.commit()
    await db.refresh(node)
    return _to_node_out(node)


async def update_app_node(
    db: AsyncSession,
    *,
    actor: AdminUser,
    node_id: str,
    payload: UpdateAppNodeRequest,
    request_id: str | None = None,
) -> AppNodeOut:
    node = (
        await db.execute(select(AppNode).where(AppNode.id == node_id))
    ).scalar_one_or_none()
    if node is None:
        raise ProblemDetailError(
            status_code=404,
            code="app_node_not_found",
            title="App Node Not Found",
            detail="The requested app node does not exist.",
        )

    if node.version != payload.expected_version:
        raise ProblemDetailError(
            status_code=409,
            code="version_conflict",
            title="Concurrent Modification Detected",
            detail=f"App node was updated by another admin (current version {node.version}). Refresh and retry.",
        )

    before = {
        "displayName": node.display_name,
        "launchUrl": node.launch_url,
        "maxTenants": node.max_tenants,
        "status": node.status,
        "isSelfServeEligible": node.is_self_serve_eligible,
    }

    if payload.display_name is not None:
        node.display_name = payload.display_name.strip()
    if payload.launch_url is not None:
        node.launch_url = str(payload.launch_url).rstrip("/")
    if payload.bridge_api_url is not None:
        node.bridge_api_url = str(payload.bridge_api_url).rstrip("/")
    if payload.max_tenants is not None:
        node.max_tenants = payload.max_tenants
    if payload.max_users is not None:
        node.max_users = payload.max_users
    if payload.status is not None:
        node.status = payload.status.value
    elif node.active_tenants >= node.max_tenants and node.status == AppNodeStatus.ACTIVE.value:
        node.status = AppNodeStatus.FULL.value
    if payload.is_self_serve_eligible is not None:
        node.is_self_serve_eligible = payload.is_self_serve_eligible

    node.version += 1

    after = {
        "displayName": node.display_name,
        "launchUrl": node.launch_url,
        "maxTenants": node.max_tenants,
        "status": node.status,
        "isSelfServeEligible": node.is_self_serve_eligible,
    }
    record_audit(
        db,
        actor_type="admin",
        actor_id=actor.id,
        action="app_node.updated",
        target_type="app_node",
        target_id=node.id,
        reason=payload.reason.strip(),
        before_json=before,
        after_json=after,
        request_id=request_id,
    )
    await db.commit()
    await db.refresh(node)
    return _to_node_out(node)
