from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.core.config import get_settings
from xectec_cp.core.db import ensure_utc, utcnow
from xectec_cp.core.entitlement_keys import sign_entitlement_jwt
from xectec_cp.core.errors import ProblemDetailError
from xectec_cp.modules.app_nodes.models import AppNode
from xectec_cp.modules.catalog.models import Plan, PlanVersion
from xectec_cp.modules.entitlements.models import (
    EntitlementOverride,
    EntitlementSnapshot,
    OverrideType,
    UsageAlertLevel,
    WorkspaceUsageMetric,
)
from xectec_cp.modules.entitlements.schemas import (
    DpAuthResolveRequest,
    DpAuthResolveResponse,
    DpWorkspaceChoice,
    EntitlementSnapshotOut,
    UsageMetricOut,
    UsageTelemetryBatchRequest,
)
from xectec_cp.modules.identity.models import User, UserStatus
from xectec_cp.modules.subscriptions.models import Subscription, SubscriptionStatus
from xectec_cp.modules.tenants.models import (
    MembershipStatus,
    Organization,
    Workspace,
    WorkspaceMembership,
    WorkspaceStatus,
)
from xectec_cp.modules.workspace_bridge.service import enqueue_outbox_event


def serialize_snapshot(snap: EntitlementSnapshot) -> EntitlementSnapshotOut:
    return EntitlementSnapshotOut(
        id=snap.id,
        workspace_id=snap.workspace_id,
        snapshot_version=snap.snapshot_version,
        plan_code=snap.plan_code,
        plan_version=snap.plan_version,
        status=snap.status,
        read_only_mode=snap.read_only_mode,
        seat_limit=snap.seat_limit,
        storage_quota_bytes=snap.storage_quota_bytes,
        features=snap.features_json or {},
        capability_token=snap.capability_token_jwt,
        issued_at=snap.issued_at,
        expires_at=snap.expires_at,
    )


async def recompute_and_sign_entitlements(
    db: AsyncSession,
    *,
    workspace_id: str,
    enqueue_push: bool = True,
) -> EntitlementSnapshot:
    """Compute monotonic Ed25519 EntitlementSnapshot from active PlanVersion + Subscription + Overrides."""
    ws = (
        await db.execute(select(Workspace).where(Workspace.id == workspace_id))
    ).scalar_one_or_none()
    if ws is None:
        raise ProblemDetailError(
            status_code=404,
            code="workspace_not_found",
            title="Workspace Not Found",
            detail="Workspace does not exist.",
        )

    sub = (
        await db.execute(
            select(Subscription)
            .where(Subscription.workspace_id == workspace_id)
            .order_by(Subscription.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if sub is None:
        raise ProblemDetailError(
            status_code=404,
            code="subscription_not_found",
            title="Subscription Not Found",
            detail="Workspace has no subscription record.",
        )

    plan = (await db.execute(select(Plan).where(Plan.id == sub.plan_id))).scalar_one()
    plan_ver = (
        await db.execute(select(PlanVersion).where(PlanVersion.id == sub.plan_version_id))
    ).scalar_one()

    now = utcnow()
    overrides = (
        await db.execute(
            select(EntitlementOverride).where(
                EntitlementOverride.workspace_id == workspace_id,
                EntitlementOverride.revoked_at.is_(None),
            )
        )
    ).scalars().all()

    features: dict[str, bool] = dict(plan_ver.features_json or {})
    storage_quota = int(plan_ver.storage_quota_bytes)
    seat_limit = int(sub.seat_count)
    read_only = sub.status == SubscriptionStatus.GRACE_READ_ONLY.value

    for ov in overrides:
        exp = ensure_utc(ov.expires_at)
        if exp is not None and exp <= now:
            continue
        val = ov.override_value_json or {}
        if ov.override_type == OverrideType.FEATURE_FLAG.value:
            features[ov.override_key] = bool(val.get("enabled", True))
        elif ov.override_type == OverrideType.STORAGE_BONUS_BYTES.value:
            storage_quota += int(val.get("bytes", 0))
        elif ov.override_type == OverrideType.SEAT_BONUS.value:
            seat_limit += int(val.get("seats", 0))
        elif ov.override_type == OverrideType.READ_ONLY_FORCE.value:
            read_only = bool(val.get("readOnly", True))

    ws.seat_limit = max(1, seat_limit)
    ws.storage_quota_bytes = max(1024**3, storage_quota)

    max_ver = int(
        (
            await db.execute(
                select(func.coalesce(func.max(EntitlementSnapshot.snapshot_version), 0)).where(
                    EntitlementSnapshot.workspace_id == workspace_id
                )
            )
        ).scalar_one()
        or 0
    )
    next_ver = max_ver + 1

    claims: dict[str, Any] = {
        "sub": ws.id,
        "workspace_id": ws.id,
        "org_id": ws.organization_id,
        "plan_code": plan.code,
        "plan_version": plan_ver.version_number,
        "snapshot_version": next_ver,
        "status": sub.status,
        "read_only_mode": read_only,
        "seat_limit": ws.seat_limit,
        "storage_quota_bytes": ws.storage_quota_bytes,
        "features": features,
        "trial_ends_at": ensure_utc(sub.trial_ends_at).isoformat() if sub.trial_ends_at else None,
        "period_end_at": ensure_utc(sub.period_end_at).isoformat() if sub.period_end_at else None,
    }
    token, iat_ts, exp_ts = sign_entitlement_jwt(claims)

    snap = EntitlementSnapshot(
        workspace_id=ws.id,
        snapshot_version=next_ver,
        plan_code=plan.code,
        plan_version=plan_ver.version_number,
        status=sub.status,
        read_only_mode=read_only,
        seat_limit=ws.seat_limit,
        storage_quota_bytes=ws.storage_quota_bytes,
        features_json=features,
        claims_json=claims,
        capability_token_jwt=token,
        issued_at=datetime.fromtimestamp(iat_ts, tz=UTC),
        expires_at=datetime.fromtimestamp(exp_ts, tz=UTC),
    )
    db.add(snap)
    await db.flush()

    if enqueue_push and ws.app_node_id is not None:
        enqueue_outbox_event(
            db,
            workspace_id=ws.id,
            app_node_id=ws.app_node_id,
            event_type="entitlement.updated",
            idempotency_key=f"entitlement.updated:{ws.id}:v{next_ver}",
            payload={
                "workspaceId": ws.id,
                "snapshotVersion": next_ver,
                "status": sub.status,
                "readOnlyMode": read_only,
                "seatLimit": ws.seat_limit,
                "storageQuotaBytes": ws.storage_quota_bytes,
                "features": features,
                "capabilityToken": token,
            },
        )
    return snap


async def get_latest_entitlement_snapshot(
    db: AsyncSession, workspace_id: str, *, refresh_if_expired: bool = True
) -> EntitlementSnapshot:
    snap = (
        await db.execute(
            select(EntitlementSnapshot)
            .where(EntitlementSnapshot.workspace_id == workspace_id)
            .order_by(EntitlementSnapshot.snapshot_version.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    now = utcnow()
    if snap is None or (
        refresh_if_expired
        and ensure_utc(snap.expires_at) is not None
        and ensure_utc(snap.expires_at) <= now + timedelta(minutes=5)
    ):
        snap = await recompute_and_sign_entitlements(
            db, workspace_id=workspace_id, enqueue_push=False
        )
    return snap


async def resolve_dp_auth(
    db: AsyncSession, payload: DpAuthResolveRequest
) -> DpAuthResolveResponse:
    """Authoritative Data Plane login resolver for shared app1/app2 nodes (no subdomains)."""
    settings = get_settings()
    portal = settings.portal_base_url.rstrip("/")
    norm_email = str(payload.email).strip().lower()

    user: User | None = None
    if payload.ms_oid:
        user = (
            await db.execute(select(User).where(User.ms_oid == payload.ms_oid))
        ).scalar_one_or_none()
    if user is None:
        user = (
            await db.execute(select(User).where(User.email == norm_email))
        ).scalar_one_or_none()

    if user is None:
        return DpAuthResolveResponse(
            allowed=False,
            reason="NO_WORKSPACE",
            signup_url=f"{portal}/signup",
        )

    if user.status != UserStatus.ACTIVE.value:
        return DpAuthResolveResponse(
            allowed=False,
            reason="USER_SUSPENDED",
            billing_url=f"{portal}/billing",
        )

    # Permanently link immutable ms_oid / ms_tid on first Microsoft login
    changed_user = False
    if payload.ms_oid and not user.ms_oid:
        user.ms_oid = payload.ms_oid
        user.is_ms_verified = True
        changed_user = True
    if payload.ms_tid and not user.ms_tid:
        user.ms_tid = payload.ms_tid
        changed_user = True
    if payload.full_name and not user.full_name:
        user.full_name = payload.full_name.strip()
        changed_user = True

    memberships = (
        await db.execute(
            select(WorkspaceMembership).where(
                WorkspaceMembership.user_id == user.id,
                WorkspaceMembership.status == MembershipStatus.ACTIVE.value,
            )
        )
    ).scalars().all()

    if not memberships:
        if changed_user:
            await db.commit()
        return DpAuthResolveResponse(
            allowed=False,
            reason="NO_WORKSPACE",
            signup_url=f"{portal}/signup",
        )

    ws_ids = [m.workspace_id for m in memberships]
    ws_rows = (
        await db.execute(select(Workspace).where(Workspace.id.in_(ws_ids)))
    ).scalars().all()
    ws_by_id = {w.id: w for w in ws_rows}

    org_ids = {w.organization_id for w in ws_rows}
    orgs = (
        await db.execute(select(Organization).where(Organization.id.in_(org_ids)))
    ).scalars().all()
    org_by_id = {o.id: o for o in orgs}

    node_ids = {w.app_node_id for w in ws_rows if w.app_node_id}
    nodes_by_id: dict[str, AppNode] = {}
    if node_ids:
        nodes = (
            await db.execute(select(AppNode).where(AppNode.id.in_(node_ids)))
        ).scalars().all()
        nodes_by_id = {n.id: n for n in nodes}

    # Multi-workspace picker when user belongs to 2+ workspaces and none selected yet
    if len(memberships) > 1 and not payload.workspace_id:
        choices = [
            DpWorkspaceChoice(
                workspace_id=m.workspace_id,
                organization_name=org_by_id[ws_by_id[m.workspace_id].organization_id].name,
                role=m.role,
                status=ws_by_id[m.workspace_id].status,
                launch_url=(
                    nodes_by_id[ws_by_id[m.workspace_id].app_node_id].launch_url
                    if ws_by_id[m.workspace_id].app_node_id in nodes_by_id
                    else None
                ),
            )
            for m in memberships
            if m.workspace_id in ws_by_id
        ]
        if changed_user:
            await db.commit()
        return DpAuthResolveResponse(
            allowed=True,
            requires_workspace_selection=True,
            workspaces=choices,
            user_id=user.id,
            email=user.email,
            full_name=user.full_name,
        )

    chosen_mem = (
        next((m for m in memberships if m.workspace_id == payload.workspace_id), None)
        if payload.workspace_id
        else memberships[0]
    )
    if chosen_mem is None or chosen_mem.workspace_id not in ws_by_id:
        return DpAuthResolveResponse(
            allowed=False,
            reason="NO_WORKSPACE",
            signup_url=f"{portal}/signup",
        )

    ws = ws_by_id[chosen_mem.workspace_id]
    org = org_by_id[ws.organization_id]
    assigned_node = nodes_by_id.get(ws.app_node_id or "")

    # Block non-activated or suspended workspaces with clean portal recovery URL
    if ws.status == WorkspaceStatus.QUEUED_REGISTRATION.value:
        return DpAuthResolveResponse(
            allowed=False,
            reason="WORKSPACE_PENDING_VERIFICATION",
            workspace_id=ws.id,
            organization_name=org.name,
            status=ws.status,
            billing_url=f"{portal}/console",
        )
    if ws.status == WorkspaceStatus.PENDING_PAYMENT.value:
        return DpAuthResolveResponse(
            allowed=False,
            reason="WORKSPACE_PENDING_PAYMENT",
            workspace_id=ws.id,
            organization_name=org.name,
            status=ws.status,
            billing_url=f"{portal}/console",
        )
    if ws.status in {
        WorkspaceStatus.SUSPENDED.value,
        WorkspaceStatus.REJECTED.value,
        WorkspaceStatus.ARCHIVED.value,
    }:
        return DpAuthResolveResponse(
            allowed=False,
            reason="WORKSPACE_SUSPENDED",
            workspace_id=ws.id,
            organization_name=org.name,
            status=ws.status,
            billing_url=f"{portal}/console",
        )

    # Graceful WRONG_NODE redirect (e.g. user assigned to app2 opens app1).
    # Skip WRONG_NODE if the requesting node and assigned node share the exact same launch_url
    # (e.g. local dev where both th-app-01 and in-app-01 are served from http://localhost:3011).
    if payload.app_node_code and assigned_node is not None:
        req_code = payload.app_node_code.strip()
        if assigned_node.code != req_code:
            requesting_node = (
                await db.execute(select(AppNode).where(AppNode.code == req_code))
            ).scalar_one_or_none()
            same_host_url = (
                requesting_node is not None
                and requesting_node.launch_url.rstrip("/").lower()
                == assigned_node.launch_url.rstrip("/").lower()
            )
            if not same_host_url:
                return DpAuthResolveResponse(
                    allowed=False,
                    reason="WRONG_NODE",
                    workspace_id=ws.id,
                    organization_name=org.name,
                    assigned_node_code=assigned_node.code,
                    redirect_url=assigned_node.launch_url,
                )

    snap = await get_latest_entitlement_snapshot(db, ws.id, refresh_if_expired=True)
    user.last_login_at = utcnow()
    await db.commit()

    return DpAuthResolveResponse(
        allowed=True,
        assigned_node_code=assigned_node.code if assigned_node else None,
        workspace_id=ws.id,
        organization_name=org.name,
        user_id=user.id,
        email=user.email,
        full_name=user.full_name,
        member_role=chosen_mem.role,
        status=snap.status,
        read_only_mode=snap.read_only_mode,
        snapshot_version=snap.snapshot_version,
        capability_token=snap.capability_token_jwt,
    )


async def ingest_usage_telemetry(
    db: AsyncSession, payload: UsageTelemetryBatchRequest
) -> list[UsageMetricOut]:
    """Ingest periodic storage, active user, OCR & AI query counts from App Workspace nodes."""
    ws_ids = [item.workspace_id for item in payload.metrics]
    workspaces = (
        await db.execute(select(Workspace).where(Workspace.id.in_(ws_ids)))
    ).scalars().all()
    ws_by_id = {w.id: w for w in workspaces}

    existing_metrics = (
        await db.execute(
            select(WorkspaceUsageMetric).where(
                WorkspaceUsageMetric.workspace_id.in_(ws_ids)
            )
        )
    ).scalars().all()
    metric_by_ws = {m.workspace_id: m for m in existing_metrics}

    now = utcnow()
    results: list[UsageMetricOut] = []

    for item in payload.metrics:
        ws = ws_by_id.get(item.workspace_id)
        if ws is None:
            continue
        quota = max(1, int(ws.storage_quota_bytes))
        pct = min(999, int(round((item.storage_used_bytes / quota) * 100)))
        if pct >= 100:
            alert = UsageAlertLevel.LIMIT_100.value
        elif pct >= 85:
            alert = UsageAlertLevel.WARN_85.value
        else:
            alert = UsageAlertLevel.NONE.value

        row = metric_by_ws.get(ws.id)
        if row is None:
            row = WorkspaceUsageMetric(
                workspace_id=ws.id,
                storage_used_bytes=item.storage_used_bytes,
                file_count=item.file_count,
                active_users_30d=item.active_users_30d,
                ocr_pages_month=item.ocr_pages_month,
                ai_queries_month=item.ai_queries_month,
                storage_pct=pct,
                last_alert_level=alert,
                reported_at=now,
            )
            db.add(row)
        else:
            row.storage_used_bytes = item.storage_used_bytes
            row.file_count = item.file_count
            row.active_users_30d = item.active_users_30d
            row.ocr_pages_month = item.ocr_pages_month
            row.ai_queries_month = item.ai_queries_month
            row.storage_pct = pct
            row.last_alert_level = alert
            row.reported_at = now

        results.append(
            UsageMetricOut(
                workspace_id=ws.id,
                storage_used_bytes=item.storage_used_bytes,
                storage_quota_bytes=quota,
                storage_pct=pct,
                file_count=item.file_count,
                active_users_30d=item.active_users_30d,
                ocr_pages_month=item.ocr_pages_month,
                ai_queries_month=item.ai_queries_month,
                alert_level=alert,
                reported_at=now,
            )
        )

    await db.commit()
    return results
