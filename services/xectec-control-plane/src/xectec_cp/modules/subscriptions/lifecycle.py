"""Low-level subscription activation, node assignment, and lifecycle sweep helpers."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.core.config import get_settings
from xectec_cp.core.db import ensure_utc, utcnow
from xectec_cp.core.errors import ProblemDetailError
from xectec_cp.modules.app_nodes.models import AppNode, AppNodeStatus
from xectec_cp.modules.app_nodes.service import select_least_loaded_node
from xectec_cp.modules.billing.models import Invoice
from xectec_cp.modules.catalog.models import Plan, PlanVersion
from xectec_cp.modules.entitlements.models import EntitlementOverride
from xectec_cp.modules.entitlements.service import recompute_and_sign_entitlements
from xectec_cp.modules.identity.models import User
from xectec_cp.modules.subscriptions.models import (
    Subscription,
    SubscriptionEvent,
    SubscriptionStatus,
)
from xectec_cp.modules.tenants.models import (
    MembershipStatus,
    Organization,
    Workspace,
    WorkspaceMembership,
    WorkspaceStatus,
)
from xectec_cp.modules.workspace_bridge.service import enqueue_outbox_event


async def assign_workspace_to_node(
    db: AsyncSession,
    *,
    workspace: Workspace,
    target_node_id: str | None,
    region_code: str = "TH",
    self_serve_only: bool = False,
) -> AppNode:
    """Assign or move a workspace to an AppNode while keeping active_tenants accurate."""
    old_node_id = workspace.app_node_id
    if target_node_id:
        stmt = select(AppNode).where(AppNode.id == target_node_id)
        if db.bind is not None and db.bind.dialect.name != "sqlite":
            stmt = stmt.with_for_update()
        target_node = (await db.execute(stmt)).scalar_one_or_none()
        if target_node is None:
            raise ProblemDetailError(
                status_code=404,
                code="app_node_not_found",
                title="App Node Not Found",
                detail="Selected app node does not exist.",
            )
        if old_node_id != target_node.id and (
            target_node.status != AppNodeStatus.ACTIVE.value
            or target_node.active_tenants >= target_node.max_tenants
        ):
            raise ProblemDetailError(
                status_code=409,
                code="app_node_unavailable",
                title="App Node Full or Unavailable",
                detail=f"App node '{target_node.code}' cannot accept new tenants right now.",
            )
    else:
        if old_node_id:
            existing = (
                await db.execute(select(AppNode).where(AppNode.id == old_node_id))
            ).scalar_one_or_none()
            if existing is not None:
                return existing
        target_node = await select_least_loaded_node(
            db, region_code=region_code, self_serve_only=self_serve_only
        )

    if old_node_id != target_node.id:
        if old_node_id:
            old_node = (
                await db.execute(select(AppNode).where(AppNode.id == old_node_id))
            ).scalar_one_or_none()
            if old_node is not None and old_node.active_tenants > 0:
                old_node.active_tenants -= 1
                if (
                    old_node.status == AppNodeStatus.FULL.value
                    and old_node.active_tenants < old_node.max_tenants
                ):
                    old_node.status = AppNodeStatus.ACTIVE.value

        workspace.app_node_id = target_node.id
        target_node.active_tenants += 1
        if target_node.active_tenants >= target_node.max_tenants:
            target_node.status = AppNodeStatus.FULL.value

    return target_node


async def enqueue_initial_workspace_sync(
    db: AsyncSession,
    *,
    workspace: Workspace,
    organization: Organization,
    node: AppNode,
) -> None:
    """Enqueue idempotent workspace provisioning and active member sync events."""
    effective_launch_url = workspace.manual_launch_url or node.launch_url
    enqueue_outbox_event(
        db,
        workspace_id=workspace.id,
        app_node_id=node.id,
        event_type="workspace.provision",
        idempotency_key=f"workspace.provision:{workspace.id}:{node.code}",
        payload={
            "workspaceId": workspace.id,
            "organizationId": organization.id,
            "organizationName": organization.name,
            "deploymentMode": workspace.deployment_mode,
            "status": workspace.status,
            "seatLimit": workspace.seat_limit,
            "storageQuotaBytes": workspace.storage_quota_bytes,
            "launchUrl": effective_launch_url,
        },
    )

    members = (
        await db.execute(
            select(WorkspaceMembership, User)
            .join(User, WorkspaceMembership.user_id == User.id)
            .where(
                WorkspaceMembership.workspace_id == workspace.id,
                WorkspaceMembership.status == MembershipStatus.ACTIVE.value,
            )
        )
    ).all()
    for mem, user in members:
        enqueue_outbox_event(
            db,
            workspace_id=workspace.id,
            app_node_id=node.id,
            event_type="user.synced",
            payload={
                "workspaceId": workspace.id,
                "userId": user.id,
                "email": user.email,
                "msOid": user.ms_oid,
                "fullName": user.full_name,
                "role": mem.role,
                "isActive": True,
            },
        )


async def activate_subscription_on_invoice_paid(
    db: AsyncSession,
    *,
    invoice: Invoice,
    preferred_app_node_id: str | None,
    actor_type: str,
    actor_id: str,
) -> None:
    """Atomically activate, upgrade, or renew a subscription once an invoice settles."""
    ws = (
        await db.execute(select(Workspace).where(Workspace.id == invoice.workspace_id))
    ).scalar_one()
    org = (
        await db.execute(select(Organization).where(Organization.id == ws.organization_id))
    ).scalar_one()
    sub = (
        await db.execute(
            select(Subscription)
            .where(
                Subscription.id == invoice.subscription_id
                if invoice.subscription_id
                else Subscription.workspace_id == ws.id
            )
            .order_by(Subscription.created_at.desc())
            .limit(1)
        )
    ).scalar_one()

    plan = (
        await db.execute(select(Plan).where(Plan.code == invoice.plan_code))
    ).scalar_one()
    plan_ver = (
        await db.execute(
            select(PlanVersion).where(
                PlanVersion.id == invoice.plan_version_id
                if invoice.plan_version_id
                else (PlanVersion.plan_id == plan.id) & (PlanVersion.is_current.is_(True))
            )
        )
    ).scalar_one()

    now = utcnow()
    prev_status = sub.status
    was_unassigned = ws.app_node_id is None
    period_days = 365 if invoice.billing_cycle == "yearly" else 30

    # Preserve remaining trial days if customer pays during an active free trial;
    # otherwise stack renewals onto existing period_end_at or start immediately on payment date.
    base_start = now
    existing_trial_end = ensure_utc(sub.trial_ends_at)
    existing_end = ensure_utc(sub.period_end_at)
    if (
        prev_status == SubscriptionStatus.TRIALING.value
        and existing_trial_end is not None
        and existing_trial_end > now
    ):
        base_start = existing_trial_end
    elif (
        invoice.invoice_type == "renewal"
        and existing_end is not None
        and existing_end > now
    ):
        base_start = existing_end

    sub.plan_id = plan.id
    sub.plan_version_id = plan_ver.id
    sub.billing_cycle = invoice.billing_cycle
    sub.seat_count = max(1, invoice.seat_count)
    sub.currency_code = invoice.currency_code
    sub.payment_mode = "manual_invoice"
    sub.status = SubscriptionStatus.ACTIVE.value
    sub.trial_ends_at = None
    sub.grace_ends_at = None
    sub.period_start_at = base_start
    sub.period_end_at = base_start + timedelta(days=period_days)
    if plan_ver.min_term_months > 0 and sub.contract_end_at is None:
        sub.contract_end_at = base_start + timedelta(days=plan_ver.min_term_months * 30)
    sub.version += 1

    ws.status = WorkspaceStatus.ACTIVE.value
    ws.seat_limit = sub.seat_count
    ws.storage_quota_bytes = plan_ver.storage_quota_bytes
    ws.version += 1

    node = await assign_workspace_to_node(
        db,
        workspace=ws,
        target_node_id=preferred_app_node_id,
        region_code=org.country_code,
        self_serve_only=False,
    )

    db.add(
        SubscriptionEvent(
            subscription_id=sub.id,
            workspace_id=ws.id,
            event_type="subscription.activated_by_invoice",
            from_status=prev_status,
            to_status=sub.status,
            actor_type=actor_type,
            actor_id=actor_id,
            reason=f"Invoice {invoice.invoice_number} settled",
            metadata_json={
                "invoiceNumber": invoice.invoice_number,
                "planCode": plan.code,
                "seatCount": sub.seat_count,
                "appNodeCode": node.code,
                "periodStartAt": sub.period_start_at.isoformat(),
                "periodEndAt": sub.period_end_at.isoformat(),
            },
        )
    )

    if was_unassigned or prev_status in {
        SubscriptionStatus.PENDING_PAYMENT.value,
        SubscriptionStatus.QUEUED_REGISTRATION.value,
    }:
        await enqueue_initial_workspace_sync(
            db, workspace=ws, organization=org, node=node
        )
    elif prev_status in {
        SubscriptionStatus.TRIALING.value,
        SubscriptionStatus.TRIAL_EXPIRED.value,
        SubscriptionStatus.GRACE_READ_ONLY.value,
        SubscriptionStatus.SUSPENDED.value,
    }:
        enqueue_outbox_event(
            db,
            workspace_id=ws.id,
            app_node_id=node.id,
            event_type="workspace.lifecycle_changed",
            payload={
                "workspaceId": ws.id,
                "status": WorkspaceStatus.ACTIVE.value,
                "readOnlyMode": False,
                "reason": f"Invoice {invoice.invoice_number} settled",
            },
        )

    await recompute_and_sign_entitlements(db, workspace_id=ws.id, enqueue_push=True)


async def run_subscription_lifecycle_sweep(db: AsyncSession) -> dict[str, Any]:
    """Automated cron sweep: expire trials -> GRACE_READ_ONLY, overdue -> PAST_DUE -> GRACE -> SUSPENDED, expire overrides."""
    settings = get_settings()
    now = utcnow()
    trials_to_grace = 0
    active_to_past_due = 0
    past_due_to_grace = 0
    grace_to_suspended = 0
    expired_overrides_recomputed = 0

    subs = (
        await db.execute(
            select(Subscription).where(
                Subscription.status.in_(
                    [
                        SubscriptionStatus.TRIALING.value,
                        SubscriptionStatus.ACTIVE.value,
                        SubscriptionStatus.PAST_DUE.value,
                        SubscriptionStatus.GRACE_READ_ONLY.value,
                    ]
                )
            )
        )
    ).scalars().all()

    for sub in subs:
        ws = (
            await db.execute(select(Workspace).where(Workspace.id == sub.workspace_id))
        ).scalar_one_or_none()
        if ws is None:
            continue

        trial_end = ensure_utc(sub.trial_ends_at)
        period_end = ensure_utc(sub.period_end_at)
        grace_end = ensure_utc(sub.grace_ends_at)

        if (
            sub.status == SubscriptionStatus.TRIALING.value
            and trial_end is not None
            and trial_end <= now
        ):
            # Flag Trial Expired in Admin for manual follow-up (NO auto-lockout)
            prev = sub.status
            sub.status = SubscriptionStatus.TRIAL_EXPIRED.value
            sub.version += 1
            ws.status = WorkspaceStatus.TRIAL_EXPIRED.value
            ws.version += 1
            db.add(
                SubscriptionEvent(
                    subscription_id=sub.id,
                    workspace_id=ws.id,
                    event_type="subscription.trial_expired",
                    from_status=prev,
                    to_status=sub.status,
                    actor_type="system",
                    actor_id="lifecycle-cron",
                    reason="Free trial ended; flagged as Trial Expired for manual admin follow-up (no auto-lockout).",
                )
            )
            await recompute_and_sign_entitlements(
                db, workspace_id=ws.id, enqueue_push=bool(ws.app_node_id)
            )
            trials_to_grace += 1

        elif (
            sub.status == SubscriptionStatus.ACTIVE.value
            and period_end is not None
            and period_end <= now
        ):
            prev = sub.status
            sub.status = SubscriptionStatus.PAST_DUE.value
            sub.grace_ends_at = now + timedelta(days=settings.past_due_grace_days)
            sub.version += 1
            db.add(
                SubscriptionEvent(
                    subscription_id=sub.id,
                    workspace_id=ws.id,
                    event_type="subscription.past_due",
                    from_status=prev,
                    to_status=sub.status,
                    actor_type="system",
                    actor_id="lifecycle-cron",
                    reason="Billing period ended without renewal settlement.",
                )
            )
            await recompute_and_sign_entitlements(db, workspace_id=ws.id, enqueue_push=True)
            active_to_past_due += 1

        elif (
            sub.status == SubscriptionStatus.PAST_DUE.value
            and grace_end is not None
            and grace_end <= now
        ):
            prev = sub.status
            sub.status = SubscriptionStatus.GRACE_READ_ONLY.value
            sub.grace_ends_at = now + timedelta(days=settings.read_only_grace_days)
            sub.version += 1
            ws.status = WorkspaceStatus.GRACE_READ_ONLY.value
            ws.version += 1
            db.add(
                SubscriptionEvent(
                    subscription_id=sub.id,
                    workspace_id=ws.id,
                    event_type="subscription.grace_read_only",
                    from_status=prev,
                    to_status=sub.status,
                    actor_type="system",
                    actor_id="lifecycle-cron",
                    reason="Past-due window elapsed; workspace entered read-only grace mode.",
                )
            )
            if ws.app_node_id:
                enqueue_outbox_event(
                    db,
                    workspace_id=ws.id,
                    app_node_id=ws.app_node_id,
                    event_type="workspace.lifecycle_changed",
                    payload={
                        "workspaceId": ws.id,
                        "status": WorkspaceStatus.GRACE_READ_ONLY.value,
                        "readOnlyMode": True,
                        "reason": "Past-due grace read-only",
                    },
                )
            await recompute_and_sign_entitlements(db, workspace_id=ws.id, enqueue_push=True)
            past_due_to_grace += 1

        elif (
            sub.status == SubscriptionStatus.GRACE_READ_ONLY.value
            and grace_end is not None
            and grace_end <= now
        ):
            prev = sub.status
            sub.status = SubscriptionStatus.SUSPENDED.value
            sub.version += 1
            ws.status = WorkspaceStatus.SUSPENDED.value
            ws.version += 1
            db.add(
                SubscriptionEvent(
                    subscription_id=sub.id,
                    workspace_id=ws.id,
                    event_type="subscription.suspended_dunning",
                    from_status=prev,
                    to_status=sub.status,
                    actor_type="system",
                    actor_id="lifecycle-cron",
                    reason="Grace read-only window elapsed; workspace suspended.",
                )
            )
            if ws.app_node_id:
                enqueue_outbox_event(
                    db,
                    workspace_id=ws.id,
                    app_node_id=ws.app_node_id,
                    event_type="workspace.lifecycle_changed",
                    payload={
                        "workspaceId": ws.id,
                        "status": WorkspaceStatus.SUSPENDED.value,
                        "readOnlyMode": True,
                        "reason": "Overdue subscription suspended",
                    },
                )
            await recompute_and_sign_entitlements(db, workspace_id=ws.id, enqueue_push=True)
            grace_to_suspended += 1

    # Auto-revoke expired time-bounded overrides & recompute snapshots
    expired_ovs = (
        await db.execute(
            select(EntitlementOverride).where(
                EntitlementOverride.revoked_at.is_(None),
                EntitlementOverride.expires_at.is_not(None),
                EntitlementOverride.expires_at <= now,
            )
        )
    ).scalars().all()
    affected_ws_ids: set[str] = set()
    for ov in expired_ovs:
        ov.revoked_at = now
        affected_ws_ids.add(ov.workspace_id)
    for ws_id in affected_ws_ids:
        await recompute_and_sign_entitlements(db, workspace_id=ws_id, enqueue_push=True)
        expired_overrides_recomputed += 1

    await db.commit()
    return {
        "trialsToGrace": trials_to_grace,
        "activeToPastDue": active_to_past_due,
        "pastDueToGrace": past_due_to_grace,
        "graceToSuspended": grace_to_suspended,
        "expiredOverridesRecomputed": expired_overrides_recomputed,
    }
