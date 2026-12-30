from __future__ import annotations

from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from xectec_cp.core.config import get_settings
from xectec_cp.core.db import ensure_utc, utcnow
from xectec_cp.core.errors import ProblemDetailError
from xectec_cp.core.mailer import send_trial_activated_email
from xectec_cp.modules.app_nodes.models import AppNode
from xectec_cp.modules.billing.models import (
    Invoice,
    InvoiceStatus,
    InvoiceType,
    Payment,
    PaymentStatus,
)
from xectec_cp.modules.billing.providers import get_payment_provider
from xectec_cp.modules.billing.service import (
    create_invoice_for_workspace,
    serialize_invoice,
)
from xectec_cp.modules.catalog.models import Plan, PlanVersion
from xectec_cp.modules.entitlements.models import (
    EntitlementOverride,
    EntitlementSnapshot,
    WorkspaceUsageMetric,
)
from xectec_cp.modules.entitlements.schemas import (
    CreateEntitlementOverrideRequest,
    EntitlementOverrideOut,
    UsageMetricOut,
)
from xectec_cp.modules.entitlements.service import (
    recompute_and_sign_entitlements,
    serialize_snapshot,
)
from xectec_cp.modules.governance.service import record_audit
from xectec_cp.modules.identity.models import AdminUser, User, UserStatus
from xectec_cp.modules.subscriptions.lifecycle import (
    assign_workspace_to_node,
    enqueue_initial_workspace_sync,
)
from xectec_cp.modules.subscriptions.models import (
    InquiryStatus,
    PaymentMode,
    SalesInquiry,
    Subscription,
    SubscriptionEvent,
    SubscriptionStatus,
)
from xectec_cp.modules.subscriptions.schemas import (
    AdminActionQueueOverviewOut,
    AdminAddMemberRequest,
    AdminRejectRegistrationRequest,
    AdminResendAppUrlResponse,
    AdminStartTrialRequest,
    AdminStartTrialResponse,
    AdminUpdateCustomerProfileRequest,
    AdminWorkspaceControlRequest,
    AdminWorkspaceDetailOut,
    AdminWorkspaceListItem,
    ConvertInquiryRequest,
    SalesInquiryOut,
    SalesInquiryRequest,
    UpdateInquiryRequest,
)
from xectec_cp.modules.tenants.models import (
    DeploymentMode,
    MembershipStatus,
    Organization,
    Workspace,
    WorkspaceMembership,
    WorkspaceRole,
    WorkspaceStatus,
)
from xectec_cp.modules.tenants.schemas import (
    RegisterWorkspaceResponse,
    WorkspaceMemberOut,
)
from xectec_cp.modules.tenants.service import (
    count_active_seats,
    list_workspace_members_and_invites,
    lock_workspace_and_check_seats,
    serialize_subscription_summary,
    serialize_workspace_summary,
)
from xectec_cp.modules.workspace_bridge.models import OutboxEvent, OutboxStatus
from xectec_cp.modules.workspace_bridge.service import enqueue_outbox_event


async def get_admin_action_queue_overview(
    db: AsyncSession,
) -> AdminActionQueueOverviewOut:
    now = utcnow()
    soon = now + timedelta(days=14)

    async def _count(stmt) -> int:
        return int((await db.execute(stmt)).scalar_one() or 0)

    total_ws = await _count(select(func.count(Workspace.id)))
    queued_ws = await _count(
        select(func.count(Workspace.id)).where(
            Workspace.status == WorkspaceStatus.QUEUED_REGISTRATION.value
        )
    )
    active_ws = await _count(
        select(func.count(Workspace.id)).where(
            Workspace.status == WorkspaceStatus.ACTIVE.value
        )
    )
    trialing_ws = await _count(
        select(func.count(Workspace.id)).where(
            Workspace.status == WorkspaceStatus.TRIALING.value
        )
    )
    trial_expired_ws = await _count(
        select(func.count(Workspace.id)).where(
            Workspace.status == WorkspaceStatus.TRIAL_EXPIRED.value
        )
    )
    pending_ws = await _count(
        select(func.count(Workspace.id)).where(
            Workspace.status == WorkspaceStatus.PENDING_PAYMENT.value
        )
    )
    grace_ws = await _count(
        select(func.count(Workspace.id)).where(
            Workspace.status == WorkspaceStatus.GRACE_READ_ONLY.value
        )
    )
    suspended_ws = await _count(
        select(func.count(Workspace.id)).where(
            Workspace.status == WorkspaceStatus.SUSPENDED.value
        )
    )
    rejected_ws = await _count(
        select(func.count(Workspace.id)).where(
            Workspace.status == WorkspaceStatus.REJECTED.value
        )
    )
    pending_invoices = await _count(
        select(func.count(Invoice.id)).where(
            Invoice.status.in_(
                [
                    InvoiceStatus.PENDING.value,
                    InvoiceStatus.OPEN.value,
                    InvoiceStatus.PARTIALLY_PAID.value,
                    InvoiceStatus.OVERDUE.value,
                ]
            )
        )
    )
    pending_payments = await _count(
        select(func.count(Payment.id)).where(
            Payment.status.in_(
                [
                    PaymentStatus.PENDING.value,
                    PaymentStatus.PENDING_VERIFICATION.value,
                    PaymentStatus.PARTIALLY_PAID.value,
                    PaymentStatus.INFO_REQUESTED.value,
                    PaymentStatus.SHORT_PAID.value,
                ]
            )
        )
    )
    open_inquiries = await _count(
        select(func.count(SalesInquiry.id)).where(
            SalesInquiry.status.in_(
                [InquiryStatus.NEW.value, InquiryStatus.CONTACTED.value]
            )
        )
    )
    expiring_soon = await _count(
        select(func.count(Subscription.id)).where(
            Subscription.status.in_(
                [SubscriptionStatus.ACTIVE.value, SubscriptionStatus.TRIALING.value]
            ),
            Subscription.period_end_at.is_not(None),
            Subscription.period_end_at <= soon,
        )
    )
    high_storage = await _count(
        select(func.count(WorkspaceUsageMetric.workspace_id)).where(
            WorkspaceUsageMetric.storage_pct >= 85
        )
    )
    failed_outbox = await _count(
        select(func.count(OutboxEvent.id)).where(
            OutboxEvent.status.in_(
                [OutboxStatus.FAILED.value, OutboxStatus.DEAD_LETTER.value]
            )
        )
    )
    total_seats = await _count(select(func.coalesce(func.sum(Workspace.seat_limit), 0)))

    return AdminActionQueueOverviewOut(
        total_workspaces=total_ws,
        queued_registrations=queued_ws,
        active_workspaces=active_ws,
        trialing_workspaces=trialing_ws,
        trial_expired_workspaces=trial_expired_ws,
        pending_payment_workspaces=pending_ws,
        grace_read_only_workspaces=grace_ws,
        suspended_workspaces=suspended_ws,
        rejected_workspaces=rejected_ws,
        pending_invoices=pending_invoices,
        pending_payments=pending_payments,
        open_inquiries=open_inquiries,
        expiring_in_14_days=expiring_soon,
        high_storage_workspaces=high_storage,
        failed_outbox_events=failed_outbox,
        total_licensed_seats=total_seats,
    )


def _describe_workspace_status(
    ws: Workspace, sub_out, latest_invoice: Invoice | None
) -> tuple[str, str]:
    if ws.status == WorkspaceStatus.QUEUED_REGISTRATION.value:
        req = ws.requested_plan_code or sub_out.plan_code
        phone_state = "Phone verified" if ws.phone_verified else "Awaiting verification call"
        return (
            "queued_registration",
            f"New {req.title()} registration — {phone_state}; verify details & start free trial",
        )

    if ws.status == WorkspaceStatus.TRIALING.value:
        days = sub_out.days_remaining
        suffix = f" ({days}d remaining)" if days is not None else ""
        if latest_invoice and latest_invoice.status in {
            InvoiceStatus.PENDING.value,
            InvoiceStatus.OPEN.value,
            InvoiceStatus.PARTIALLY_PAID.value,
        }:
            return (
                "trial_invoice_pending",
                f"{sub_out.plan_name} free trial active{suffix} — invoice {latest_invoice.invoice_number} pending payment",
            )
        return (
            "trial_active",
            f"{sub_out.plan_name} free trial active{suffix} — ready for invoice entry when converting to paid",
        )

    if ws.status == WorkspaceStatus.TRIAL_EXPIRED.value:
        return (
            "trial_expired",
            f"{sub_out.plan_name} free trial ended — flagged for manual follow-up (extend trial, record payment, or suspend)",
        )

    if ws.status == WorkspaceStatus.REJECTED.value:
        reason = f" — {ws.rejected_reason}" if ws.rejected_reason else ""
        return ("rejected", f"Registration closed / rejected{reason}")

    if ws.status == WorkspaceStatus.PENDING_PAYMENT.value:
        if latest_invoice is not None:
            return (
                "invoice_pending",
                f"Invoice {latest_invoice.invoice_number} pending payment confirmation",
            )
        return (
            "awaiting_invoice",
            "Pending payment — no open invoice recorded yet",
        )

    if ws.status == WorkspaceStatus.ACTIVE.value:
        if sub_out.status == SubscriptionStatus.PAST_DUE.value:
            return (
                "past_due",
                "Renewal period elapsed — follow up for renewal payment",
            )
        days = sub_out.days_remaining
        renew = f" — renews in {days}d" if days is not None else ""
        return (
            "active_paid",
            f"{sub_out.plan_name} paid subscription active{renew}",
        )

    if ws.status == WorkspaceStatus.GRACE_READ_ONLY.value:
        return (
            "grace_read_only",
            "Read-Only mode — uploads & AI paused until reactivated",
        )

    if ws.status == WorkspaceStatus.SUSPENDED.value:
        return (
            "suspended",
            "Suspended — App Node login and workspace access blocked",
        )

    if ws.status == WorkspaceStatus.ARCHIVED.value:
        return (
            "archived",
            "Archived — historical read-only retention only",
        )

    return (ws.status, f"Workspace status: {ws.status}")


async def list_admin_workspaces(
    db: AsyncSession,
    *,
    search: str | None = None,
    status_filter: str | None = None,
    plan_filter: str | None = None,
) -> list[AdminWorkspaceListItem]:
    stmt = (
        select(Workspace, Organization)
        .join(Organization, Workspace.organization_id == Organization.id)
        .order_by(Workspace.created_at.desc())
    )
    if status_filter and status_filter != "all":
        stmt = stmt.where(Workspace.status == status_filter)

    rows = (await db.execute(stmt)).all()
    q = (search or "").strip().lower()
    items: list[AdminWorkspaceListItem] = []

    for ws, org in rows:
        ws_summary = await serialize_workspace_summary(db, ws)
        if q:
            haystack = " ".join(
                [
                    org.name or "",
                    ws.id or "",
                    ws_summary.owner_email or "",
                    ws_summary.owner_name or "",
                    ws_summary.contact_phone or "",
                ]
            ).lower()
            if q not in haystack:
                continue
        sub = (
            await db.execute(
                select(Subscription)
                .where(Subscription.workspace_id == ws.id)
                .order_by(Subscription.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if sub is None:
            continue
        sub_out = await serialize_subscription_summary(db, sub)
        if plan_filter and plan_filter != "all" and sub_out.plan_code != plan_filter:
            continue

        latest_inv = (
            await db.execute(
                select(Invoice)
                .options(selectinload(Invoice.payments))
                .where(Invoice.workspace_id == ws.id)
                .order_by(Invoice.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        status_stage, status_detail = _describe_workspace_status(ws, sub_out, latest_inv)

        metric = (
            await db.execute(
                select(WorkspaceUsageMetric).where(
                    WorkspaceUsageMetric.workspace_id == ws.id
                )
            )
        ).scalar_one_or_none()
        usage_out = (
            UsageMetricOut(
                workspace_id=ws.id,
                storage_used_bytes=metric.storage_used_bytes,
                storage_quota_bytes=ws.storage_quota_bytes,
                storage_pct=metric.storage_pct,
                file_count=metric.file_count,
                active_users_30d=metric.active_users_30d,
                ocr_pages_month=metric.ocr_pages_month,
                ai_queries_month=metric.ai_queries_month,
                alert_level=metric.last_alert_level,
                reported_at=metric.reported_at,
            )
            if metric is not None
            else None
        )
        items.append(
            AdminWorkspaceListItem(
                workspace=ws_summary,
                subscription=sub_out,
                usage=usage_out,
                status_stage=status_stage,
                status_detail=status_detail,
            )
        )
    return items


async def get_admin_workspace_detail(
    db: AsyncSession, workspace_id: str
) -> AdminWorkspaceDetailOut:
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
            .where(Subscription.workspace_id == ws.id)
            .order_by(Subscription.created_at.desc())
            .limit(1)
        )
    ).scalar_one()

    snap = (
        await db.execute(
            select(EntitlementSnapshot)
            .where(EntitlementSnapshot.workspace_id == ws.id)
            .order_by(EntitlementSnapshot.snapshot_version.desc())
            .limit(1)
        )
    ).scalar_one_or_none()

    overrides = (
        await db.execute(
            select(EntitlementOverride)
            .where(EntitlementOverride.workspace_id == ws.id)
            .order_by(EntitlementOverride.created_at.desc())
        )
    ).scalars().all()

    metric = (
        await db.execute(
            select(WorkspaceUsageMetric).where(WorkspaceUsageMetric.workspace_id == ws.id)
        )
    ).scalar_one_or_none()
    usage_out = (
        UsageMetricOut(
            workspace_id=ws.id,
            storage_used_bytes=metric.storage_used_bytes,
            storage_quota_bytes=ws.storage_quota_bytes,
            storage_pct=metric.storage_pct,
            file_count=metric.file_count,
            active_users_30d=metric.active_users_30d,
            ocr_pages_month=metric.ocr_pages_month,
            ai_queries_month=metric.ai_queries_month,
            alert_level=metric.last_alert_level,
            reported_at=metric.reported_at,
        )
        if metric is not None
        else None
    )

    invs = (
        await db.execute(
            select(Invoice)
            .options(selectinload(Invoice.lines), selectinload(Invoice.payments))
            .where(Invoice.workspace_id == ws.id)
            .order_by(Invoice.created_at.desc())
        )
    ).scalars().all()

    team = await list_workspace_members_and_invites(db, workspace_id=ws.id)

    events = (
        await db.execute(
            select(SubscriptionEvent)
            .where(SubscriptionEvent.workspace_id == ws.id)
            .order_by(SubscriptionEvent.created_at.desc())
            .limit(40)
        )
    ).scalars().all()

    sub_out = await serialize_subscription_summary(db, sub)
    status_stage, status_detail = _describe_workspace_status(
        ws, sub_out, invs[0] if invs else None
    )

    return AdminWorkspaceDetailOut(
        workspace=await serialize_workspace_summary(db, ws),
        subscription=sub_out,
        status_stage=status_stage,
        status_detail=status_detail,
        latest_entitlement=serialize_snapshot(snap) if snap else None,
        overrides=[EntitlementOverrideOut.model_validate(o) for o in overrides],
        usage=usage_out,
        invoices=[serialize_invoice(i) for i in invs],
        members=team.members,
        invites=team.invites,
        timeline=[
            {
                "id": e.id,
                "eventType": e.event_type,
                "fromStatus": e.from_status,
                "toStatus": e.to_status,
                "actorType": e.actor_type,
                "actorId": e.actor_id,
                "reason": e.reason,
                "metadata": e.metadata_json,
                "createdAt": e.created_at.isoformat(),
            }
            for e in events
        ],
    )


async def apply_admin_workspace_control(
    db: AsyncSession,
    *,
    admin: AdminUser,
    workspace_id: str,
    payload: AdminWorkspaceControlRequest,
    request_id: str | None = None,
) -> AdminWorkspaceDetailOut:
    """Unified admin subscription control: node assignment, plan/seat changes, extensions, grace/suspend."""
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
    if ws.version != payload.expected_version:
        raise ProblemDetailError(
            status_code=409,
            code="version_conflict",
            title="Concurrent Modification Detected",
            detail=f"Workspace was updated concurrently (current version {ws.version}). Refresh and retry.",
        )

    org = (
        await db.execute(select(Organization).where(Organization.id == ws.organization_id))
    ).scalar_one()
    sub = (
        await db.execute(
            select(Subscription)
            .where(Subscription.workspace_id == ws.id)
            .order_by(Subscription.created_at.desc())
            .limit(1)
        )
    ).scalar_one()

    before = {
        "status": ws.status,
        "appNodeId": ws.app_node_id,
        "seatLimit": ws.seat_limit,
        "subscriptionStatus": sub.status,
    }
    prev_sub_status = sub.status
    node_changed = False

    if payload.app_node_id and payload.app_node_id != ws.app_node_id:
        node = await assign_workspace_to_node(
            db,
            workspace=ws,
            target_node_id=payload.app_node_id,
            region_code=org.country_code,
        )
        await enqueue_initial_workspace_sync(
            db, workspace=ws, organization=org, node=node
        )
        node_changed = True

    if payload.seat_limit is not None:
        active_members = await count_active_seats(db, ws.id)
        if payload.seat_limit < active_members:
            raise ProblemDetailError(
                status_code=409,
                code="seats_below_active_members",
                title="Active Members Exceed New Seat Limit",
                detail=f"Workspace has {active_members} active members; cannot reduce seats to {payload.seat_limit}.",
            )
        ws.seat_limit = payload.seat_limit
        sub.seat_count = payload.seat_limit

    if payload.plan_code is not None:
        plan = (
            await db.execute(
                select(Plan)
                .options(selectinload(Plan.versions))
                .where(Plan.code == payload.plan_code)
            )
        ).scalar_one_or_none()
        if plan is None:
            raise ProblemDetailError(
                status_code=404,
                code="plan_not_found",
                title="Plan Not Found",
                detail=f"Plan '{payload.plan_code}' does not exist.",
            )
        ver = next((v for v in plan.versions if v.is_current), None)
        if ver is not None:
            sub.plan_id = plan.id
            sub.plan_version_id = ver.id
            ws.storage_quota_bytes = ver.storage_quota_bytes

    if payload.extend_days is not None:
        now = utcnow()
        if sub.status in {
            SubscriptionStatus.TRIALING.value,
            SubscriptionStatus.TRIAL_EXPIRED.value,
        }:
            base = ensure_utc(sub.trial_ends_at) or now
            sub.trial_ends_at = max(base, now) + timedelta(days=payload.extend_days)
            sub.period_end_at = sub.trial_ends_at
            if sub.status == SubscriptionStatus.TRIAL_EXPIRED.value:
                sub.status = SubscriptionStatus.TRIALING.value
                ws.status = WorkspaceStatus.TRIALING.value
        else:
            base = ensure_utc(sub.period_end_at) or now
            sub.period_end_at = max(base, now) + timedelta(days=payload.extend_days)

    lifecycle_changed = False
    if payload.status is not None:
        ws.status = payload.status
        if payload.status == WorkspaceStatus.ACTIVE.value:
            sub.status = SubscriptionStatus.ACTIVE.value
            sub.grace_ends_at = None
        elif payload.status == WorkspaceStatus.TRIALING.value:
            sub.status = SubscriptionStatus.TRIALING.value
            sub.grace_ends_at = None
        elif payload.status == WorkspaceStatus.TRIAL_EXPIRED.value:
            sub.status = SubscriptionStatus.TRIAL_EXPIRED.value
        elif payload.status == WorkspaceStatus.GRACE_READ_ONLY.value:
            sub.status = SubscriptionStatus.GRACE_READ_ONLY.value
        elif payload.status == WorkspaceStatus.SUSPENDED.value:
            sub.status = SubscriptionStatus.SUSPENDED.value
        elif payload.status == WorkspaceStatus.ARCHIVED.value:
            sub.status = SubscriptionStatus.EXPIRED.value
        lifecycle_changed = True

    ws.version += 1
    sub.version += 1

    db.add(
        SubscriptionEvent(
            subscription_id=sub.id,
            workspace_id=ws.id,
            event_type="subscription.admin_control",
            from_status=prev_sub_status,
            to_status=sub.status,
            actor_type="admin",
            actor_id=admin.id,
            reason=payload.reason.strip(),
            metadata_json=payload.model_dump(exclude_none=True),
        )
    )

    if lifecycle_changed and ws.app_node_id:
        enqueue_outbox_event(
            db,
            workspace_id=ws.id,
            app_node_id=ws.app_node_id,
            event_type="workspace.lifecycle_changed",
            payload={
                "workspaceId": ws.id,
                "status": ws.status,
                "readOnlyMode": ws.status == WorkspaceStatus.GRACE_READ_ONLY.value,
                "reason": payload.reason.strip(),
            },
        )

    await recompute_and_sign_entitlements(
        db, workspace_id=ws.id, enqueue_push=bool(ws.app_node_id)
    )

    record_audit(
        db,
        actor_type="admin",
        actor_id=admin.id,
        action="workspace.admin_controlled",
        target_type="workspace",
        target_id=ws.id,
        reason=payload.reason.strip(),
        before_json=before,
        after_json={
            "status": ws.status,
            "appNodeId": ws.app_node_id,
            "seatLimit": ws.seat_limit,
            "subscriptionStatus": sub.status,
            "nodeChanged": node_changed,
        },
        request_id=request_id,
    )
    await db.commit()
    return await get_admin_workspace_detail(db, ws.id)


async def create_entitlement_override(
    db: AsyncSession,
    *,
    admin: AdminUser,
    workspace_id: str,
    payload: CreateEntitlementOverrideRequest,
    request_id: str | None = None,
) -> EntitlementOverrideOut:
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

    expires_at = (
        utcnow() + timedelta(days=payload.expires_in_days)
        if payload.expires_in_days
        else None
    )
    ov = EntitlementOverride(
        workspace_id=ws.id,
        override_type=payload.override_type,
        override_key=payload.override_key.strip(),
        override_value_json=payload.override_value,
        reason=payload.reason.strip(),
        expires_at=expires_at,
        created_by_admin_id=admin.id,
    )
    db.add(ov)
    await db.flush()

    await recompute_and_sign_entitlements(
        db, workspace_id=ws.id, enqueue_push=bool(ws.app_node_id)
    )
    record_audit(
        db,
        actor_type="admin",
        actor_id=admin.id,
        action="entitlement.override_created",
        target_type="workspace",
        target_id=ws.id,
        reason=payload.reason.strip(),
        after_json={
            "overrideType": ov.override_type,
            "overrideKey": ov.override_key,
            "overrideValue": ov.override_value_json,
            "expiresAt": expires_at.isoformat() if expires_at else None,
        },
        request_id=request_id,
    )
    await db.commit()
    await db.refresh(ov)
    return EntitlementOverrideOut.model_validate(ov)


async def revoke_entitlement_override(
    db: AsyncSession,
    *,
    admin: AdminUser,
    workspace_id: str,
    override_id: str,
    request_id: str | None = None,
) -> None:
    ov = (
        await db.execute(
            select(EntitlementOverride).where(
                EntitlementOverride.id == override_id,
                EntitlementOverride.workspace_id == workspace_id,
            )
        )
    ).scalar_one_or_none()
    if ov is None:
        raise ProblemDetailError(
            status_code=404,
            code="override_not_found",
            title="Override Not Found",
            detail="Entitlement override does not exist.",
        )
    ov.revoked_at = utcnow()
    await recompute_and_sign_entitlements(db, workspace_id=workspace_id, enqueue_push=True)
    record_audit(
        db,
        actor_type="admin",
        actor_id=admin.id,
        action="entitlement.override_revoked",
        target_type="entitlement_override",
        target_id=ov.id,
        request_id=request_id,
    )
    await db.commit()


async def admin_add_workspace_member(
    db: AsyncSession,
    *,
    admin: AdminUser,
    workspace_id: str,
    payload: AdminAddMemberRequest,
    request_id: str | None = None,
) -> WorkspaceMemberOut:
    ws = await lock_workspace_and_check_seats(db, workspace_id)
    norm_email = str(payload.email).strip().lower()

    user = (
        await db.execute(select(User).where(User.email == norm_email))
    ).scalar_one_or_none()
    if user is None:
        user = User(
            email=norm_email,
            full_name=payload.full_name.strip(),
            is_email_verified=False,
            status=UserStatus.ACTIVE.value,
        )
        db.add(user)
        await db.flush()

    existing = (
        await db.execute(
            select(WorkspaceMembership).where(
                WorkspaceMembership.workspace_id == workspace_id,
                WorkspaceMembership.user_id == user.id,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise ProblemDetailError(
            status_code=409,
            code="already_member",
            title="Already a Member",
            detail=f"{norm_email} is already assigned to this workspace.",
        )

    mem = WorkspaceMembership(
        workspace_id=workspace_id,
        user_id=user.id,
        role=payload.role,
        status=MembershipStatus.ACTIVE.value,
    )
    db.add(mem)
    await db.flush()

    if ws.app_node_id:
        enqueue_outbox_event(
            db,
            workspace_id=ws.id,
            app_node_id=ws.app_node_id,
            event_type="user.synced",
            payload={
                "workspaceId": ws.id,
                "userId": user.id,
                "email": user.email,
                "msOid": user.ms_oid,
                "fullName": user.full_name,
                "role": mem.role,
                "isActive": True,
            },
        )

    record_audit(
        db,
        actor_type="admin",
        actor_id=admin.id,
        action="admin.member_added",
        target_type="workspace",
        target_id=workspace_id,
        after_json={"email": norm_email, "role": payload.role},
        request_id=request_id,
    )
    await db.commit()
    return WorkspaceMemberOut(
        membership_id=mem.id,
        user_id=user.id,
        email=user.email,
        full_name=user.full_name,
        phone=user.phone,
        is_ms_verified=user.is_ms_verified,
        role=mem.role,
        status=mem.status,
        joined_at=mem.joined_at,
    )


async def _get_workspace_owner(db: AsyncSession, workspace_id: str) -> User | None:
    return (
        await db.execute(
            select(User)
            .join(WorkspaceMembership, WorkspaceMembership.user_id == User.id)
            .where(
                WorkspaceMembership.workspace_id == workspace_id,
                WorkspaceMembership.role == WorkspaceRole.ORG_OWNER.value,
                WorkspaceMembership.status == MembershipStatus.ACTIVE.value,
            )
            .order_by(WorkspaceMembership.joined_at.asc())
            .limit(1)
        )
    ).scalar_one_or_none()


def _normalize_optional_http_url(raw: str | None) -> str | None:
    if raw is None or not raw.strip():
        return None
    cleaned = raw.strip()
    if not (cleaned.startswith("https://") or cleaned.startswith("http://")):
        raise ProblemDetailError(
            status_code=422,
            code="invalid_launch_url",
            title="Invalid App URL",
            detail="Manual App URL override must start with http:// or https://.",
        )
    return cleaned


async def admin_start_customer_trial(
    db: AsyncSession,
    *,
    admin: AdminUser,
    workspace_id: str,
    payload: AdminStartTrialRequest,
    request_id: str | None = None,
) -> AdminStartTrialResponse:
    """Verify onboarding details collected on call, provision App Node, start Free Trial & email App URL."""
    ws = (
        await db.execute(select(Workspace).where(Workspace.id == workspace_id))
    ).scalar_one_or_none()
    if ws is None:
        raise ProblemDetailError(
            status_code=404,
            code="workspace_not_found",
            title="Customer Not Found",
            detail="Customer workspace does not exist.",
        )
    if ws.status not in {
        WorkspaceStatus.QUEUED_REGISTRATION.value,
        WorkspaceStatus.REJECTED.value,
        WorkspaceStatus.TRIAL_EXPIRED.value,
    }:
        raise ProblemDetailError(
            status_code=409,
            code="trial_already_started",
            title="Workspace Already Provisioned",
            detail=f"This customer is currently '{ws.status}'. Use subscription control to extend or update.",
        )

    org = (
        await db.execute(select(Organization).where(Organization.id == ws.organization_id))
    ).scalar_one()
    sub = (
        await db.execute(
            select(Subscription)
            .where(Subscription.workspace_id == ws.id)
            .order_by(Subscription.created_at.desc())
            .limit(1)
        )
    ).scalar_one()

    plan = (
        await db.execute(
            select(Plan)
            .options(selectinload(Plan.versions))
            .where(Plan.code == payload.plan_code, Plan.is_active.is_(True))
        )
    ).scalar_one_or_none()
    if plan is None:
        raise ProblemDetailError(
            status_code=404,
            code="plan_not_found",
            title="Plan Not Found",
            detail=f"Plan '{payload.plan_code}' does not exist.",
        )
    ver = next((v for v in plan.versions if v.is_current), None)
    if ver is None:
        raise ProblemDetailError(
            status_code=404,
            code="plan_version_missing",
            title="Plan Version Missing",
            detail=f"Plan '{payload.plan_code}' has no active version.",
        )

    manual_url = _normalize_optional_http_url(payload.manual_launch_url)
    now = utcnow()
    prev_status = sub.status

    # Update customer profile details gathered during the verification call
    if payload.phone is not None and payload.phone.strip():
        ws.contact_phone = payload.phone.strip()
        owner_tmp = await _get_workspace_owner(db, ws.id)
        if owner_tmp is not None:
            owner_tmp.phone = payload.phone.strip()
    ws.phone_verified = bool(payload.phone_verified)
    if ws.phone_verified:
        ws.phone_verified_at = ws.phone_verified_at or now
        ws.phone_verified_by_admin_id = admin.id
    if payload.tax_id is not None:
        org.tax_id = payload.tax_id.strip() or None
    if payload.billing_address is not None:
        org.billing_address = payload.billing_address.strip() or None
    ws.manual_launch_url = manual_url
    if payload.onboarding_notes is not None:
        ws.onboarding_notes = payload.onboarding_notes.strip() or None
    ws.rejected_reason = None
    ws.trial_days_granted = payload.trial_days

    trial_ends = now + timedelta(days=payload.trial_days)

    sub.plan_id = plan.id
    sub.plan_version_id = ver.id
    sub.billing_cycle = payload.billing_cycle
    sub.currency_code = payload.currency_code
    sub.payment_mode = PaymentMode.SYSTEM_TRIAL.value
    sub.seat_count = payload.seat_limit
    sub.status = SubscriptionStatus.TRIALING.value
    sub.trial_ends_at = trial_ends
    sub.period_start_at = now
    sub.period_end_at = trial_ends
    sub.grace_ends_at = None
    sub.version += 1

    ws.status = WorkspaceStatus.TRIALING.value
    ws.seat_limit = payload.seat_limit
    ws.storage_quota_bytes = ver.storage_quota_bytes
    ws.version += 1

    # Provision on selected (or least-loaded regional) App Node & enqueue webhooks
    node = await assign_workspace_to_node(
        db,
        workspace=ws,
        target_node_id=payload.app_node_id or None,
        region_code=org.country_code,
        self_serve_only=False,
    )
    effective_app_url = ws.manual_launch_url or node.launch_url

    await enqueue_initial_workspace_sync(
        db, workspace=ws, organization=org, node=node
    )
    await recompute_and_sign_entitlements(db, workspace_id=ws.id, enqueue_push=True)

    db.add(
        SubscriptionEvent(
            subscription_id=sub.id,
            workspace_id=ws.id,
            event_type="subscription.trial_started",
            from_status=prev_status,
            to_status=sub.status,
            actor_type="admin",
            actor_id=admin.id,
            reason=(
                f"Phone verified & {payload.trial_days}-day {ver.name} free trial started"
            ),
            metadata_json={
                "planCode": plan.code,
                "seatLimit": payload.seat_limit,
                "trialDays": payload.trial_days,
                "appNodeCode": node.code,
                "appUrl": effective_app_url,
                "phoneVerified": ws.phone_verified,
                "taxId": org.tax_id,
            },
        )
    )

    record_audit(
        db,
        actor_type="admin",
        actor_id=admin.id,
        action="customer.trial_started",
        target_type="workspace",
        target_id=ws.id,
        after_json={
            "planCode": plan.code,
            "seatLimit": payload.seat_limit,
            "trialDays": payload.trial_days,
            "appNodeCode": node.code,
            "appUrl": effective_app_url,
            "phoneVerified": ws.phone_verified,
            "taxId": org.tax_id,
        },
        request_id=request_id,
    )
    await db.commit()

    owner = await _get_workspace_owner(db, ws.id)
    email_sent = False
    email_error: str | None = None
    if payload.send_app_url_email and owner is not None:
        portal_console = f"{get_settings().portal_base_url.rstrip('/')}/console"
        email_sent, email_error = await send_trial_activated_email(
            to_email=owner.email,
            full_name=owner.full_name,
            organization_name=org.name,
            plan_name=ver.name,
            seat_limit=ws.seat_limit,
            trial_days=payload.trial_days,
            trial_ends_at=trial_ends,
            app_url=effective_app_url,
            console_url=portal_console,
        )

    detail = await get_admin_workspace_detail(db, ws.id)
    return AdminStartTrialResponse(
        customer=detail,
        app_url=effective_app_url,
        email_sent=email_sent,
        email_error=email_error,
    )


async def admin_resend_app_url_email(
    db: AsyncSession,
    *,
    admin: AdminUser,
    workspace_id: str,
    request_id: str | None = None,
) -> AdminResendAppUrlResponse:
    ws = (
        await db.execute(select(Workspace).where(Workspace.id == workspace_id))
    ).scalar_one_or_none()
    if ws is None:
        raise ProblemDetailError(
            status_code=404,
            code="workspace_not_found",
            title="Customer Not Found",
            detail="Customer workspace does not exist.",
        )
    org = (
        await db.execute(select(Organization).where(Organization.id == ws.organization_id))
    ).scalar_one()
    sub = (
        await db.execute(
            select(Subscription)
            .where(Subscription.workspace_id == ws.id)
            .order_by(Subscription.created_at.desc())
            .limit(1)
        )
    ).scalar_one()
    ver = (
        await db.execute(select(PlanVersion).where(PlanVersion.id == sub.plan_version_id))
    ).scalar_one()
    node = (
        (await db.execute(select(AppNode).where(AppNode.id == ws.app_node_id))).scalar_one_or_none()
        if ws.app_node_id
        else None
    )
    app_url = ws.manual_launch_url or (node.launch_url if node else None)
    if not app_url:
        raise ProblemDetailError(
            status_code=409,
            code="app_url_not_assigned",
            title="App URL Not Provisioned Yet",
            detail="Start the free trial or assign an App Node before sending the App URL email.",
        )

    owner = await _get_workspace_owner(db, ws.id)
    if owner is None:
        raise ProblemDetailError(
            status_code=404,
            code="owner_not_found",
            title="Customer Owner Missing",
            detail="No primary contact email was found for this workspace.",
        )

    portal_console = f"{get_settings().portal_base_url.rstrip('/')}/console"
    target_end = ensure_utc(sub.trial_ends_at) or ensure_utc(sub.period_end_at) or (
        utcnow() + timedelta(days=ws.trial_days_granted or 14)
    )
    email_sent, email_error = await send_trial_activated_email(
        to_email=owner.email,
        full_name=owner.full_name,
        organization_name=org.name,
        plan_name=ver.name,
        seat_limit=ws.seat_limit,
        trial_days=ws.trial_days_granted or 14,
        trial_ends_at=target_end,
        app_url=app_url,
        console_url=portal_console,
    )
    record_audit(
        db,
        actor_type="admin",
        actor_id=admin.id,
        action="customer.app_url_email_resent",
        target_type="workspace",
        target_id=ws.id,
        after_json={"toEmail": owner.email, "appUrl": app_url, "emailSent": email_sent},
        request_id=request_id,
    )
    await db.commit()
    return AdminResendAppUrlResponse(
        app_url=app_url,
        to_email=owner.email,
        email_sent=email_sent,
        email_error=email_error,
    )


async def admin_reject_registration(
    db: AsyncSession,
    *,
    admin: AdminUser,
    workspace_id: str,
    payload: AdminRejectRegistrationRequest,
    request_id: str | None = None,
) -> AdminWorkspaceDetailOut:
    ws = (
        await db.execute(select(Workspace).where(Workspace.id == workspace_id))
    ).scalar_one_or_none()
    if ws is None:
        raise ProblemDetailError(
            status_code=404,
            code="workspace_not_found",
            title="Customer Not Found",
            detail="Customer workspace does not exist.",
        )
    if ws.status != WorkspaceStatus.QUEUED_REGISTRATION.value:
        raise ProblemDetailError(
            status_code=409,
            code="cannot_reject_active_workspace",
            title="Registration Already Processed",
            detail="Only queued registrations can be rejected. Suspend an active workspace instead.",
        )

    sub = (
        await db.execute(
            select(Subscription)
            .where(Subscription.workspace_id == ws.id)
            .order_by(Subscription.created_at.desc())
            .limit(1)
        )
    ).scalar_one()

    prev = sub.status
    ws.status = WorkspaceStatus.REJECTED.value
    ws.rejected_reason = payload.reason.strip()
    ws.version += 1
    sub.status = SubscriptionStatus.REJECTED.value
    sub.version += 1

    db.add(
        SubscriptionEvent(
            subscription_id=sub.id,
            workspace_id=ws.id,
            event_type="registration.rejected",
            from_status=prev,
            to_status=sub.status,
            actor_type="admin",
            actor_id=admin.id,
            reason=payload.reason.strip(),
        )
    )
    record_audit(
        db,
        actor_type="admin",
        actor_id=admin.id,
        action="customer.registration_rejected",
        target_type="workspace",
        target_id=ws.id,
        reason=payload.reason.strip(),
        request_id=request_id,
    )
    await db.commit()
    return await get_admin_workspace_detail(db, ws.id)


async def admin_update_customer_profile(
    db: AsyncSession,
    *,
    admin: AdminUser,
    workspace_id: str,
    payload: AdminUpdateCustomerProfileRequest,
    request_id: str | None = None,
) -> AdminWorkspaceDetailOut:
    ws = (
        await db.execute(select(Workspace).where(Workspace.id == workspace_id))
    ).scalar_one_or_none()
    if ws is None:
        raise ProblemDetailError(
            status_code=404,
            code="workspace_not_found",
            title="Customer Not Found",
            detail="Customer workspace does not exist.",
        )
    org = (
        await db.execute(select(Organization).where(Organization.id == ws.organization_id))
    ).scalar_one()

    if payload.organization_name is not None:
        org.name = payload.organization_name.strip()
    if payload.contact_phone is not None:
        ws.contact_phone = payload.contact_phone.strip() or None
        owner = await _get_workspace_owner(db, ws.id)
        if owner is not None:
            owner.phone = ws.contact_phone
    if payload.phone_verified is not None:
        ws.phone_verified = payload.phone_verified
        if payload.phone_verified:
            ws.phone_verified_at = utcnow()
            ws.phone_verified_by_admin_id = admin.id
        else:
            ws.phone_verified_at = None
            ws.phone_verified_by_admin_id = None
    if payload.tax_id is not None:
        org.tax_id = payload.tax_id.strip() or None
    if payload.billing_address is not None:
        org.billing_address = payload.billing_address.strip() or None
    if payload.manual_launch_url is not None:
        ws.manual_launch_url = _normalize_optional_http_url(payload.manual_launch_url)
    if payload.onboarding_notes is not None:
        ws.onboarding_notes = payload.onboarding_notes.strip() or None

    ws.version += 1
    record_audit(
        db,
        actor_type="admin",
        actor_id=admin.id,
        action="customer.profile_updated",
        target_type="workspace",
        target_id=ws.id,
        after_json=payload.model_dump(exclude_none=True),
        request_id=request_id,
    )
    await db.commit()
    return await get_admin_workspace_detail(db, ws.id)


# ======================== GOLD / ENTERPRISE SALES INQUIRIES ========================


async def create_sales_inquiry(
    db: AsyncSession, payload: SalesInquiryRequest
) -> SalesInquiryOut:
    inq = SalesInquiry(
        full_name=payload.full_name.strip(),
        work_email=str(payload.work_email).strip().lower(),
        phone=payload.phone.strip() if payload.phone else None,
        organization_name=payload.organization_name.strip(),
        country_code=payload.country_code.strip().upper(),
        plan_code=payload.plan_code,
        estimated_users=payload.estimated_users,
        billing_cycle=payload.billing_cycle,
        currency_code=payload.currency_code,
        notes=payload.notes.strip() if payload.notes else None,
        status=InquiryStatus.NEW.value,
    )
    db.add(inq)
    await db.commit()
    await db.refresh(inq)
    return SalesInquiryOut.model_validate(inq)


async def list_sales_inquiries(
    db: AsyncSession, *, status_filter: str | None = None
) -> list[SalesInquiryOut]:
    stmt = select(SalesInquiry).order_by(SalesInquiry.created_at.desc())
    if status_filter and status_filter != "all":
        stmt = stmt.where(SalesInquiry.status == status_filter)
    rows = (await db.execute(stmt)).scalars().all()
    return [SalesInquiryOut.model_validate(r) for r in rows]


async def update_sales_inquiry(
    db: AsyncSession,
    *,
    admin: AdminUser,
    inquiry_id: str,
    payload: UpdateInquiryRequest,
    request_id: str | None = None,
) -> SalesInquiryOut:
    inq = (
        await db.execute(select(SalesInquiry).where(SalesInquiry.id == inquiry_id))
    ).scalar_one_or_none()
    if inq is None:
        raise ProblemDetailError(
            status_code=404,
            code="inquiry_not_found",
            title="Sales Inquiry Not Found",
            detail="Inquiry does not exist.",
        )
    before = {"status": inq.status}
    inq.status = payload.status.value
    if payload.notes is not None:
        inq.notes = payload.notes.strip()
    record_audit(
        db,
        actor_type="admin",
        actor_id=admin.id,
        action="inquiry.updated",
        target_type="sales_inquiry",
        target_id=inq.id,
        before_json=before,
        after_json={"status": inq.status},
        request_id=request_id,
    )
    await db.commit()
    await db.refresh(inq)
    return SalesInquiryOut.model_validate(inq)


async def convert_inquiry_to_workspace(
    db: AsyncSession,
    *,
    admin: AdminUser,
    inquiry_id: str,
    payload: ConvertInquiryRequest,
    request_id: str | None = None,
) -> RegisterWorkspaceResponse:
    inq = (
        await db.execute(select(SalesInquiry).where(SalesInquiry.id == inquiry_id))
    ).scalar_one_or_none()
    if inq is None:
        raise ProblemDetailError(
            status_code=404,
            code="inquiry_not_found",
            title="Sales Inquiry Not Found",
            detail="Inquiry does not exist.",
        )
    if inq.converted_workspace_id is not None:
        raise ProblemDetailError(
            status_code=409,
            code="inquiry_already_converted",
            title="Already Converted",
            detail="This sales inquiry has already been converted to a workspace.",
        )

    plan = (
        await db.execute(
            select(Plan)
            .options(selectinload(Plan.versions))
            .where(Plan.code == payload.plan_code)
        )
    ).scalar_one()
    ver = next(v for v in plan.versions if v.is_current)

    owner = (
        await db.execute(select(User).where(User.email == inq.work_email))
    ).scalar_one_or_none()
    if owner is None:
        owner = User(
            email=inq.work_email,
            full_name=inq.full_name,
            phone=inq.phone,
            is_email_verified=False,
            status=UserStatus.ACTIVE.value,
        )
        db.add(owner)
        await db.flush()

    now = utcnow()
    org = Organization(
        name=inq.organization_name,
        org_type="school",
        country_code=inq.country_code,
    )
    db.add(org)
    await db.flush()

    ws_status = (
        WorkspaceStatus.ACTIVE.value
        if payload.activate_immediately
        else WorkspaceStatus.PENDING_PAYMENT.value
    )
    sub_status = (
        SubscriptionStatus.ACTIVE.value
        if payload.activate_immediately
        else SubscriptionStatus.PENDING_PAYMENT.value
    )
    period_days = 365 if payload.billing_cycle == "yearly" else 30

    ws = Workspace(
        organization_id=org.id,
        deployment_mode=DeploymentMode.SHARED_CLOUD.value,
        status=ws_status,
        seat_limit=payload.seat_count,
        storage_quota_bytes=ver.storage_quota_bytes,
    )
    db.add(ws)
    await db.flush()

    db.add(
        WorkspaceMembership(
            workspace_id=ws.id,
            user_id=owner.id,
            role=WorkspaceRole.ORG_OWNER.value,
            status=MembershipStatus.ACTIVE.value,
        )
    )

    sub = Subscription(
        workspace_id=ws.id,
        plan_id=plan.id,
        plan_version_id=ver.id,
        billing_cycle=payload.billing_cycle,
        payment_mode=PaymentMode.MANUAL_INVOICE.value,
        currency_code=payload.currency_code,
        seat_count=payload.seat_count,
        status=sub_status,
        period_start_at=now if payload.activate_immediately else None,
        period_end_at=(
            now + timedelta(days=period_days) if payload.activate_immediately else None
        ),
        contract_end_at=(
            now + timedelta(days=ver.min_term_months * 30)
            if payload.activate_immediately and ver.min_term_months > 0
            else None
        ),
    )
    db.add(sub)
    await db.flush()

    inv = await create_invoice_for_workspace(
        db,
        workspace_id=ws.id,
        subscription_id=sub.id,
        plan_code=plan.code,
        plan_version_id=ver.id,
        billing_cycle=payload.billing_cycle,
        seat_count=payload.seat_count,
        currency_code=payload.currency_code,
        country_code=org.country_code,
        invoice_type=InvoiceType.CUSTOM,
        custom_subtotal_minor=payload.custom_subtotal_minor,
        notes=payload.note,
    )
    if payload.activate_immediately:
        inv.amount_paid_minor = inv.total_minor
        inv.status = InvoiceStatus.PAID.value
        inv.paid_at = now

    if payload.activate_immediately or payload.app_node_id:
        node = await assign_workspace_to_node(
            db,
            workspace=ws,
            target_node_id=payload.app_node_id,
            region_code=org.country_code,
        )
        if payload.activate_immediately:
            await enqueue_initial_workspace_sync(
                db, workspace=ws, organization=org, node=node
            )

    await recompute_and_sign_entitlements(
        db, workspace_id=ws.id, enqueue_push=payload.activate_immediately
    )

    inq.status = InquiryStatus.CONVERTED.value
    inq.converted_workspace_id = ws.id

    record_audit(
        db,
        actor_type="admin",
        actor_id=admin.id,
        action="inquiry.converted",
        target_type="workspace",
        target_id=ws.id,
        after_json={
            "inquiryId": inq.id,
            "planCode": plan.code,
            "seatCount": payload.seat_count,
            "invoiceNumber": inv.invoice_number,
            "activateImmediately": payload.activate_immediately,
        },
        request_id=request_id,
    )
    await db.commit()

    loaded_inv = (
        await db.execute(
            select(Invoice)
            .options(selectinload(Invoice.lines), selectinload(Invoice.payments))
            .where(Invoice.id == inv.id)
        )
    ).scalar_one()

    return RegisterWorkspaceResponse(
        workspace=await serialize_workspace_summary(db, ws),
        subscription=await serialize_subscription_summary(db, sub),
        invoice=serialize_invoice(loaded_inv),
        payment_instructions=get_payment_provider("manual_invoice")
        .prepare_instructions(
            invoice_number=inv.invoice_number,
            total_minor=inv.total_minor,
            currency_code=inv.currency_code,
        )
        .instructions,
    )
