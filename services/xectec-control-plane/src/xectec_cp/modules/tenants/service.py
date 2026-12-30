from __future__ import annotations

from datetime import timedelta

from fastapi import Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from xectec_cp.core.config import get_settings
from xectec_cp.core.db import ensure_utc, utcnow
from xectec_cp.core.errors import ProblemDetailError
from xectec_cp.core.security import generate_opaque_token, hash_token
from xectec_cp.modules.app_nodes.models import AppNode
from xectec_cp.modules.billing.models import Invoice, InvoiceType
from xectec_cp.modules.billing.providers import get_payment_provider
from xectec_cp.modules.billing.service import (
    create_invoice_for_workspace,
    serialize_invoice,
)
from xectec_cp.modules.catalog.models import Plan, PlanVersion
from xectec_cp.modules.entitlements.models import WorkspaceUsageMetric
from xectec_cp.modules.entitlements.schemas import UsageMetricOut
from xectec_cp.modules.entitlements.service import recompute_and_sign_entitlements
from xectec_cp.modules.governance.service import record_audit
from xectec_cp.modules.identity.models import User, UserStatus
from xectec_cp.modules.identity.service import (
    _issue_customer_session,
    verify_customer_otp,
)
from xectec_cp.modules.subscriptions.lifecycle import (
    assign_workspace_to_node,
    enqueue_initial_workspace_sync,
)
from xectec_cp.modules.subscriptions.models import (
    PaymentMode,
    Subscription,
    SubscriptionEvent,
    SubscriptionStatus,
)
from xectec_cp.modules.tenants.models import (
    DeploymentMode,
    InviteStatus,
    MembershipStatus,
    Organization,
    Workspace,
    WorkspaceInvite,
    WorkspaceMembership,
    WorkspaceRole,
)
from xectec_cp.modules.tenants.schemas import (
    AcceptInviteRequest,
    ConsoleOverviewResponse,
    CreateInviteRequest,
    InviteInfoOut,
    MembersAndInvitesOut,
    RegisterWorkspaceRequest,
    RegisterWorkspaceResponse,
    SubscriptionSummaryOut,
    UpdateMemberRequest,
    UpgradeSubscriptionRequest,
    WorkspaceInviteOut,
    WorkspaceMemberOut,
    WorkspaceSummaryOut,
)
from xectec_cp.modules.workspace_bridge.service import enqueue_outbox_event


async def count_active_seats(db: AsyncSession, workspace_id: str) -> int:
    return int(
        (
            await db.execute(
                select(func.count(WorkspaceMembership.id)).where(
                    WorkspaceMembership.workspace_id == workspace_id,
                    WorkspaceMembership.status == MembershipStatus.ACTIVE.value,
                )
            )
        ).scalar_one()
        or 0
    )


async def count_pending_invites(db: AsyncSession, workspace_id: str) -> int:
    return int(
        (
            await db.execute(
                select(func.count(WorkspaceInvite.id)).where(
                    WorkspaceInvite.workspace_id == workspace_id,
                    WorkspaceInvite.status == InviteStatus.PENDING.value,
                    WorkspaceInvite.expires_at > utcnow(),
                )
            )
        ).scalar_one()
        or 0
    )


async def lock_workspace_and_check_seats(
    db: AsyncSession, workspace_id: str
) -> Workspace:
    """Concurrency-safe seat lock using SELECT ... FOR UPDATE on workspaces."""
    stmt = select(Workspace).where(Workspace.id == workspace_id)
    if db.bind is not None and db.bind.dialect.name != "sqlite":
        stmt = stmt.with_for_update()
    ws = (await db.execute(stmt)).scalar_one_or_none()
    if ws is None:
        raise ProblemDetailError(
            status_code=404,
            code="workspace_not_found",
            title="Workspace Not Found",
            detail="Workspace does not exist.",
        )

    active = await count_active_seats(db, workspace_id)
    pending = await count_pending_invites(db, workspace_id)
    if active + pending >= ws.seat_limit:
        raise ProblemDetailError(
            status_code=409,
            code="seat_limit_reached",
            title="Seat Limit Reached",
            detail=(
                f"All {ws.seat_limit} seats are allocated ({active} active + {pending} pending invites). "
                "Upgrade seats or remove a member first."
            ),
        )
    return ws


async def serialize_workspace_summary(
    db: AsyncSession, ws: Workspace
) -> WorkspaceSummaryOut:
    org = (
        await db.execute(select(Organization).where(Organization.id == ws.organization_id))
    ).scalar_one()
    node = (
        (await db.execute(select(AppNode).where(AppNode.id == ws.app_node_id))).scalar_one_or_none()
        if ws.app_node_id
        else None
    )
    active_seats = await count_active_seats(db, ws.id)
    return WorkspaceSummaryOut(
        id=ws.id,
        organization_id=org.id,
        organization_name=org.name,
        org_type=org.org_type,
        country_code=org.country_code,
        tax_id=org.tax_id,
        billing_address=org.billing_address,
        app_node_id=node.id if node else None,
        app_node_code=node.code if node else None,
        launch_url=node.launch_url if node else None,
        deployment_mode=ws.deployment_mode,
        status=ws.status,
        seat_limit=ws.seat_limit,
        active_seats=active_seats,
        storage_quota_bytes=ws.storage_quota_bytes,
        version=ws.version,
        created_at=ws.created_at,
    )


async def serialize_subscription_summary(
    db: AsyncSession, sub: Subscription
) -> SubscriptionSummaryOut:
    plan = (await db.execute(select(Plan).where(Plan.id == sub.plan_id))).scalar_one()
    ver = (
        await db.execute(select(PlanVersion).where(PlanVersion.id == sub.plan_version_id))
    ).scalar_one()
    now = utcnow()
    target_end = ensure_utc(sub.trial_ends_at) or ensure_utc(sub.period_end_at)
    days_remaining: int | None = None
    if target_end is not None:
        days_remaining = max(0, int((target_end - now).total_seconds() // 86400))

    return SubscriptionSummaryOut(
        id=sub.id,
        plan_code=plan.code,
        plan_name=ver.name,
        plan_version=ver.version_number,
        billing_cycle=sub.billing_cycle,
        payment_mode=sub.payment_mode,
        currency_code=sub.currency_code,
        seat_count=sub.seat_count,
        status=sub.status,
        trial_ends_at=sub.trial_ends_at,
        period_start_at=sub.period_start_at,
        period_end_at=sub.period_end_at,
        contract_end_at=sub.contract_end_at,
        grace_ends_at=sub.grace_ends_at,
        days_remaining=days_remaining,
        features=ver.features_json or {},
    )


async def resolve_customer_workspace(
    db: AsyncSession,
    *,
    user: User,
    workspace_id: str | None = None,
    require_admin: bool = False,
) -> tuple[Workspace, WorkspaceMembership]:
    stmt = (
        select(WorkspaceMembership)
        .options(selectinload(WorkspaceMembership.workspace))
        .where(
            WorkspaceMembership.user_id == user.id,
            WorkspaceMembership.status == MembershipStatus.ACTIVE.value,
        )
        .order_by(WorkspaceMembership.joined_at.asc())
    )
    if workspace_id:
        stmt = stmt.where(WorkspaceMembership.workspace_id == workspace_id)
    mem = (await db.execute(stmt)).scalars().first()
    if mem is None:
        raise ProblemDetailError(
            status_code=404,
            code="no_workspace_membership",
            title="No Workspace Found",
            detail="No active workspace membership was found for your account.",
        )
    if require_admin and mem.role not in {
        WorkspaceRole.ORG_OWNER.value,
        WorkspaceRole.ORG_ADMIN.value,
    }:
        raise ProblemDetailError(
            status_code=403,
            code="workspace_admin_required",
            title="Organization Admin Required",
            detail="Only Organization Owners and Admins can perform this action.",
        )
    return mem.workspace, mem


async def register_workspace(
    db: AsyncSession,
    *,
    user: User,
    payload: RegisterWorkspaceRequest,
    request_id: str | None = None,
) -> RegisterWorkspaceResponse:
    is_individual = payload.org_type == "individual"
    effective_plan_code = "free" if is_individual else payload.plan_code
    effective_seats = 1 if is_individual else payload.seat_count
    effective_activation = "instant" if is_individual else payload.activation_choice

    raw_org_name = (payload.organization_name or "").strip()
    if is_individual:
        resolved_org_name = raw_org_name or f"{payload.full_name.strip()}'s Personal Workspace"
    else:
        if len(raw_org_name) < 2:
            raise ProblemDetailError(
                status_code=422,
                code="organization_name_required",
                title="Organization Name Required",
                detail="Please enter your school or company name for team/business registration.",
            )
        resolved_org_name = raw_org_name

    plan = (
        await db.execute(
            select(Plan)
            .options(selectinload(Plan.versions))
            .where(Plan.code == effective_plan_code, Plan.is_active.is_(True))
        )
    ).scalar_one_or_none()
    if plan is None:
        raise ProblemDetailError(
            status_code=404,
            code="plan_not_found",
            title="Plan Not Found",
            detail=f"Plan '{effective_plan_code}' does not exist.",
        )
    ver = next((v for v in plan.versions if v.is_current), None)
    if ver is None:
        raise ProblemDetailError(
            status_code=404,
            code="plan_version_missing",
            title="Plan Version Missing",
            detail=f"Plan '{effective_plan_code}' has no active version.",
        )

    if effective_seats < ver.min_users:
        raise ProblemDetailError(
            status_code=422,
            code="seats_below_minimum",
            title="Minimum Seats Not Met",
            detail=f"{ver.name} requires a minimum of {ver.min_users} users.",
        )
    if ver.max_users is not None and effective_seats > ver.max_users:
        raise ProblemDetailError(
            status_code=422,
            code="seats_above_maximum",
            title="Seat Limit Exceeded",
            detail=f"{ver.name} supports up to {ver.max_users} users.",
        )

    user.full_name = payload.full_name.strip()
    if payload.phone:
        user.phone = payload.phone.strip()

    now = utcnow()
    org = Organization(
        name=resolved_org_name,
        org_type=payload.org_type,
        country_code=payload.country_code.strip().upper(),
        tax_id=None if is_individual else (payload.tax_id.strip() if payload.tax_id else None),
        billing_address=(
            None
            if is_individual
            else (payload.billing_address.strip() if payload.billing_address else None)
        ),
    )
    db.add(org)
    await db.flush()

    is_free = plan.code == "free"
    is_trial = (
        not is_individual
        and plan.code == "bronze"
        and effective_activation == "trial"
        and ver.trial_days > 0
    )

    if is_free:
        ws_status = "active"
        sub_status = SubscriptionStatus.ACTIVE.value
        pay_mode = PaymentMode.SYSTEM_FREE.value
        trial_end = None
        period_start = now
        period_end = None
        needs_invoice = False
    elif is_trial:
        ws_status = "trialing"
        sub_status = SubscriptionStatus.TRIALING.value
        pay_mode = PaymentMode.SYSTEM_TRIAL.value
        trial_end = now + timedelta(days=ver.trial_days)
        period_start = now
        period_end = trial_end
        needs_invoice = False
    else:
        ws_status = "pending_payment"
        sub_status = SubscriptionStatus.PENDING_PAYMENT.value
        pay_mode = PaymentMode.MANUAL_INVOICE.value
        trial_end = None
        period_start = None
        period_end = None
        needs_invoice = True

    ws = Workspace(
        organization_id=org.id,
        deployment_mode=DeploymentMode.SHARED_CLOUD.value,
        status=ws_status,
        seat_limit=effective_seats,
        storage_quota_bytes=ver.storage_quota_bytes,
    )
    db.add(ws)
    await db.flush()

    db.add(
        WorkspaceMembership(
            workspace_id=ws.id,
            user_id=user.id,
            role=WorkspaceRole.ORG_OWNER.value,
            status=MembershipStatus.ACTIVE.value,
        )
    )

    sub = Subscription(
        workspace_id=ws.id,
        plan_id=plan.id,
        plan_version_id=ver.id,
        billing_cycle=payload.billing_cycle,
        payment_mode=pay_mode,
        currency_code=payload.currency_code,
        seat_count=effective_seats,
        status=sub_status,
        trial_ends_at=trial_end,
        period_start_at=period_start,
        period_end_at=period_end,
    )
    db.add(sub)
    await db.flush()

    db.add(
        SubscriptionEvent(
            subscription_id=sub.id,
            workspace_id=ws.id,
            event_type="subscription.created",
            from_status=None,
            to_status=sub.status,
            actor_type="customer",
            actor_id=user.id,
            metadata_json={
                "planCode": plan.code,
                "seats": effective_seats,
                "activationChoice": effective_activation,
                "orgType": payload.org_type,
            },
        )
    )

    invoice_out = None
    payment_instructions = None

    if needs_invoice:
        inv = await create_invoice_for_workspace(
            db,
            workspace_id=ws.id,
            subscription_id=sub.id,
            plan_code=plan.code,
            plan_version_id=ver.id,
            billing_cycle=payload.billing_cycle,
            seat_count=effective_seats,
            currency_code=payload.currency_code,
            country_code=org.country_code,
            invoice_type=InvoiceType.INITIAL,
        )
        loaded_inv = (
            await db.execute(
                select(Invoice)
                .options(selectinload(Invoice.lines), selectinload(Invoice.payments))
                .where(Invoice.id == inv.id)
            )
        ).scalar_one()
        invoice_out = serialize_invoice(loaded_inv)
        provider = get_payment_provider("manual_invoice")
        payment_instructions = provider.prepare_instructions(
            invoice_number=inv.invoice_number,
            total_minor=inv.total_minor,
            currency_code=inv.currency_code,
        ).instructions
        # Compute initial snapshot (pending_payment) without pushing to a node yet
        await recompute_and_sign_entitlements(db, workspace_id=ws.id, enqueue_push=False)
    else:
        # Instant Free / Bronze Trial -> auto-assign least-loaded self-serve app node!
        node = await assign_workspace_to_node(
            db,
            workspace=ws,
            target_node_id=None,
            region_code=org.country_code,
            self_serve_only=True,
        )
        await enqueue_initial_workspace_sync(
            db, workspace=ws, organization=org, node=node
        )
        await recompute_and_sign_entitlements(db, workspace_id=ws.id, enqueue_push=True)

    record_audit(
        db,
        actor_type="customer",
        actor_id=user.id,
        action="workspace.registered",
        target_type="workspace",
        target_id=ws.id,
        after_json={
            "organizationName": org.name,
            "planCode": plan.code,
            "status": ws.status,
            "seatLimit": ws.seat_limit,
        },
        request_id=request_id,
    )
    await db.commit()

    return RegisterWorkspaceResponse(
        workspace=await serialize_workspace_summary(db, ws),
        subscription=await serialize_subscription_summary(db, sub),
        invoice=invoice_out,
        payment_instructions=payment_instructions,
    )


async def get_console_overview(
    db: AsyncSession, *, user: User, workspace_id: str | None = None
) -> ConsoleOverviewResponse:
    ws, mem = await resolve_customer_workspace(db, user=user, workspace_id=workspace_id)
    sub = (
        await db.execute(
            select(Subscription)
            .where(Subscription.workspace_id == ws.id)
            .order_by(Subscription.created_at.desc())
            .limit(1)
        )
    ).scalar_one()

    invs = (
        await db.execute(
            select(Invoice)
            .options(selectinload(Invoice.lines), selectinload(Invoice.payments))
            .where(Invoice.workspace_id == ws.id)
            .order_by(Invoice.created_at.desc())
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

    open_inv = next((i for i in invs if i.status in {"open", "partially_paid"}), None)
    payment_instructions = (
        get_payment_provider("manual_invoice")
        .prepare_instructions(
            invoice_number=open_inv.invoice_number,
            total_minor=max(0, open_inv.total_minor - open_inv.amount_paid_minor),
            currency_code=open_inv.currency_code,
        )
        .instructions
        if open_inv
        else None
    )

    all_mems = (
        await db.execute(
            select(WorkspaceMembership, Workspace, Organization)
            .join(Workspace, WorkspaceMembership.workspace_id == Workspace.id)
            .join(Organization, Workspace.organization_id == Organization.id)
            .where(
                WorkspaceMembership.user_id == user.id,
                WorkspaceMembership.status == MembershipStatus.ACTIVE.value,
            )
        )
    ).all()

    return ConsoleOverviewResponse(
        workspace=await serialize_workspace_summary(db, ws),
        subscription=await serialize_subscription_summary(db, sub),
        usage=usage_out,
        invoices=[serialize_invoice(i) for i in invs],
        payment_instructions=payment_instructions,
        my_role=mem.role,
        available_workspaces=[
            {
                "workspaceId": w.id,
                "organizationName": o.name,
                "role": m.role,
                "status": w.status,
            }
            for m, w, o in all_mems
        ],
    )


async def request_subscription_upgrade(
    db: AsyncSession,
    *,
    user: User,
    workspace_id: str | None,
    payload: UpgradeSubscriptionRequest,
    request_id: str | None = None,
) -> Invoice:
    ws, _ = await resolve_customer_workspace(
        db, user=user, workspace_id=workspace_id, require_admin=True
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

    target_plan = (
        await db.execute(
            select(Plan)
            .options(selectinload(Plan.versions))
            .where(Plan.code == payload.target_plan_code, Plan.is_active.is_(True))
        )
    ).scalar_one_or_none()
    if target_plan is None:
        raise ProblemDetailError(
            status_code=404,
            code="plan_not_found",
            title="Plan Not Found",
            detail=f"Plan '{payload.target_plan_code}' does not exist.",
        )
    target_ver = next((v for v in target_plan.versions if v.is_current), None)
    if target_ver is None:
        raise ProblemDetailError(
            status_code=404,
            code="plan_version_missing",
            title="Plan Version Missing",
            detail="Target plan has no active version.",
        )

    active_seats = await count_active_seats(db, ws.id)
    if payload.seat_count < active_seats:
        raise ProblemDetailError(
            status_code=409,
            code="seats_below_active_members",
            title="Active Members Exceed Requested Seats",
            detail=f"You currently have {active_seats} active members. Remove members before lowering seats to {payload.seat_count}.",
        )

    inv = await create_invoice_for_workspace(
        db,
        workspace_id=ws.id,
        subscription_id=sub.id,
        plan_code=target_plan.code,
        plan_version_id=target_ver.id,
        billing_cycle=payload.billing_cycle,
        seat_count=payload.seat_count,
        currency_code=payload.currency_code or sub.currency_code,
        country_code=org.country_code,
        invoice_type=InvoiceType.UPGRADE,
        notes=payload.notes,
    )
    record_audit(
        db,
        actor_type="customer",
        actor_id=user.id,
        action="subscription.upgrade_requested",
        target_type="workspace",
        target_id=ws.id,
        after_json={
            "invoiceNumber": inv.invoice_number,
            "targetPlanCode": target_plan.code,
            "seatCount": payload.seat_count,
        },
        request_id=request_id,
    )
    await db.commit()
    return (
        await db.execute(
            select(Invoice)
            .options(selectinload(Invoice.lines), selectinload(Invoice.payments))
            .where(Invoice.id == inv.id)
        )
    ).scalar_one()


async def list_workspace_members_and_invites(
    db: AsyncSession, *, workspace_id: str, my_role: str = "org_owner"
) -> MembersAndInvitesOut:
    ws = (
        await db.execute(select(Workspace).where(Workspace.id == workspace_id))
    ).scalar_one()
    mem_rows = (
        await db.execute(
            select(WorkspaceMembership, User)
            .join(User, WorkspaceMembership.user_id == User.id)
            .where(WorkspaceMembership.workspace_id == workspace_id)
            .order_by(WorkspaceMembership.joined_at.asc())
        )
    ).all()
    inv_rows = (
        await db.execute(
            select(WorkspaceInvite)
            .where(WorkspaceInvite.workspace_id == workspace_id)
            .order_by(WorkspaceInvite.created_at.desc())
        )
    ).scalars().all()

    active_seats = sum(1 for m, _ in mem_rows if m.status == MembershipStatus.ACTIVE.value)
    now = utcnow()
    pending_invites = sum(
        1
        for i in inv_rows
        if i.status == InviteStatus.PENDING.value
        and ensure_utc(i.expires_at) is not None
        and ensure_utc(i.expires_at) > now
    )

    return MembersAndInvitesOut(
        workspace_id=workspace_id,
        my_role=my_role,
        seat_limit=ws.seat_limit,
        active_seats=active_seats,
        pending_invites=pending_invites,
        members=[
            WorkspaceMemberOut(
                membership_id=m.id,
                user_id=u.id,
                email=u.email,
                full_name=u.full_name,
                phone=u.phone,
                is_ms_verified=u.is_ms_verified,
                role=m.role,
                status=m.status,
                joined_at=m.joined_at,
            )
            for m, u in mem_rows
        ],
        invites=[
            WorkspaceInviteOut(
                id=i.id,
                email=i.email,
                full_name=i.full_name,
                role=i.role,
                status=i.status,
                expires_at=i.expires_at,
                created_at=i.created_at,
                join_url=None,
            )
            for i in inv_rows
        ],
    )


async def create_workspace_invite(
    db: AsyncSession,
    *,
    workspace_id: str,
    actor_user_id: str,
    payload: CreateInviteRequest,
    request_id: str | None = None,
) -> WorkspaceInviteOut:
    await lock_workspace_and_check_seats(db, workspace_id)
    norm_email = str(payload.email).strip().lower()

    existing_mem = (
        await db.execute(
            select(WorkspaceMembership)
            .join(User, WorkspaceMembership.user_id == User.id)
            .where(
                WorkspaceMembership.workspace_id == workspace_id,
                User.email == norm_email,
                WorkspaceMembership.status == MembershipStatus.ACTIVE.value,
            )
        )
    ).scalar_one_or_none()
    if existing_mem is not None:
        raise ProblemDetailError(
            status_code=409,
            code="already_member",
            title="Already a Member",
            detail=f"{norm_email} is already an active member of this workspace.",
        )

    old_invites = (
        await db.execute(
            select(WorkspaceInvite).where(
                WorkspaceInvite.workspace_id == workspace_id,
                WorkspaceInvite.email == norm_email,
                WorkspaceInvite.status == InviteStatus.PENDING.value,
            )
        )
    ).scalars().all()
    for oi in old_invites:
        oi.status = InviteStatus.REVOKED.value

    raw_token = generate_opaque_token(24)
    settings = get_settings()
    inv = WorkspaceInvite(
        workspace_id=workspace_id,
        email=norm_email,
        full_name=payload.full_name.strip(),
        role=payload.role,
        token_hash=hash_token(raw_token),
        status=InviteStatus.PENDING.value,
        invited_by_user_id=actor_user_id,
        expires_at=utcnow() + timedelta(days=settings.invite_ttl_days),
    )
    db.add(inv)
    record_audit(
        db,
        actor_type="customer",
        actor_id=actor_user_id,
        action="invite.created",
        target_type="workspace",
        target_id=workspace_id,
        after_json={"email": norm_email, "role": payload.role},
        request_id=request_id,
    )
    await db.commit()
    await db.refresh(inv)
    return WorkspaceInviteOut(
        id=inv.id,
        email=inv.email,
        full_name=inv.full_name,
        role=inv.role,
        status=inv.status,
        expires_at=inv.expires_at,
        created_at=inv.created_at,
        join_url=f"{settings.portal_base_url.rstrip('/')}/join?token={raw_token}",
    )


async def revoke_workspace_invite(
    db: AsyncSession,
    *,
    workspace_id: str,
    invite_id: str,
    actor_user_id: str,
    request_id: str | None = None,
) -> None:
    inv = (
        await db.execute(
            select(WorkspaceInvite).where(
                WorkspaceInvite.id == invite_id,
                WorkspaceInvite.workspace_id == workspace_id,
            )
        )
    ).scalar_one_or_none()
    if inv is None:
        raise ProblemDetailError(
            status_code=404,
            code="invite_not_found",
            title="Invite Not Found",
            detail="Invitation does not exist.",
        )
    inv.status = InviteStatus.REVOKED.value
    record_audit(
        db,
        actor_type="customer",
        actor_id=actor_user_id,
        action="invite.revoked",
        target_type="workspace_invite",
        target_id=inv.id,
        request_id=request_id,
    )
    await db.commit()


async def get_invite_info(db: AsyncSession, raw_token: str) -> InviteInfoOut:
    token_h = hash_token(raw_token)
    row = (
        await db.execute(
            select(WorkspaceInvite, Workspace, Organization)
            .join(Workspace, WorkspaceInvite.workspace_id == Workspace.id)
            .join(Organization, Workspace.organization_id == Organization.id)
            .where(WorkspaceInvite.token_hash == token_h)
        )
    ).first()
    if row is None:
        raise ProblemDetailError(
            status_code=404,
            code="invite_invalid",
            title="Invalid Invitation Link",
            detail="This invitation link is invalid.",
        )
    inv, ws, org = row
    eff_status = inv.status
    exp = ensure_utc(inv.expires_at)
    if eff_status == InviteStatus.PENDING.value and exp is not None and exp < utcnow():
        eff_status = InviteStatus.EXPIRED.value
    return InviteInfoOut(
        workspace_id=ws.id,
        organization_name=org.name,
        email=inv.email,
        full_name=inv.full_name,
        role=inv.role,
        status=eff_status,
        expires_at=inv.expires_at,
    )


async def accept_workspace_invite(
    db: AsyncSession,
    *,
    raw_token: str,
    payload: AcceptInviteRequest,
    response: Response,
) -> tuple[User, str, int]:
    token_h = hash_token(raw_token)
    inv = (
        await db.execute(
            select(WorkspaceInvite)
            .options(selectinload(WorkspaceInvite.workspace))
            .where(WorkspaceInvite.token_hash == token_h)
        )
    ).scalar_one_or_none()
    if inv is None or inv.status != InviteStatus.PENDING.value:
        raise ProblemDetailError(
            status_code=400,
            code="invite_unavailable",
            title="Invitation Unavailable",
            detail="This invitation has already been used or revoked.",
        )
    exp = ensure_utc(inv.expires_at)
    if exp is not None and exp < utcnow():
        inv.status = InviteStatus.EXPIRED.value
        await db.commit()
        raise ProblemDetailError(
            status_code=400,
            code="invite_expired",
            title="Invitation Expired",
            detail="This invitation link has expired.",
        )

    if payload.code:
        user, token, ttl = await verify_customer_otp(
            db,
            email=inv.email,
            code=payload.code,
            full_name=payload.full_name or inv.full_name,
            response=response,
        )
    elif payload.ms_oid and get_settings().auth_allow_dev_ms_simulator:
        user = (
            await db.execute(select(User).where(User.email == inv.email))
        ).scalar_one_or_none()
        if user is None:
            user = User(
                email=inv.email,
                ms_oid=payload.ms_oid,
                ms_tid=payload.ms_tid,
                full_name=(payload.full_name or inv.full_name or inv.email.split("@")[0]).strip(),
                is_ms_verified=True,
                is_email_verified=True,
                status=UserStatus.ACTIVE.value,
                last_login_at=utcnow(),
            )
            db.add(user)
            await db.flush()
        else:
            user.ms_oid = payload.ms_oid
            user.ms_tid = payload.ms_tid
            user.is_ms_verified = True
            user.is_email_verified = True
        token, ttl = await _issue_customer_session(db, user, response)
    else:
        raise ProblemDetailError(
            status_code=400,
            code="verification_required",
            title="Verification Required",
            detail="Provide a valid 6-digit OTP code or Microsoft identity to accept this invite.",
        )

    existing_mem = (
        await db.execute(
            select(WorkspaceMembership).where(
                WorkspaceMembership.workspace_id == inv.workspace_id,
                WorkspaceMembership.user_id == user.id,
            )
        )
    ).scalar_one_or_none()
    if existing_mem is None:
        db.add(
            WorkspaceMembership(
                workspace_id=inv.workspace_id,
                user_id=user.id,
                role=inv.role,
                status=MembershipStatus.ACTIVE.value,
            )
        )
    else:
        existing_mem.role = inv.role
        existing_mem.status = MembershipStatus.ACTIVE.value

    inv.status = InviteStatus.ACCEPTED.value

    ws = inv.workspace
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
                "role": inv.role,
                "isActive": True,
            },
        )

    await db.commit()
    return user, token, ttl


async def update_workspace_member(
    db: AsyncSession,
    *,
    workspace_id: str,
    membership_id: str,
    payload: UpdateMemberRequest,
    actor_type: str,
    actor_id: str,
    request_id: str | None = None,
) -> WorkspaceMemberOut:
    row = (
        await db.execute(
            select(WorkspaceMembership, User, Workspace)
            .join(User, WorkspaceMembership.user_id == User.id)
            .join(Workspace, WorkspaceMembership.workspace_id == Workspace.id)
            .where(
                WorkspaceMembership.id == membership_id,
                WorkspaceMembership.workspace_id == workspace_id,
            )
        )
    ).first()
    if row is None:
        raise ProblemDetailError(
            status_code=404,
            code="member_not_found",
            title="Member Not Found",
            detail="Workspace member does not exist.",
        )
    mem, user, ws = row

    if mem.role == WorkspaceRole.ORG_OWNER.value and (
        (payload.role and payload.role != WorkspaceRole.ORG_OWNER)
        or (payload.status and payload.status != MembershipStatus.ACTIVE)
    ):
        owner_count = int(
            (
                await db.execute(
                    select(func.count(WorkspaceMembership.id)).where(
                        WorkspaceMembership.workspace_id == workspace_id,
                        WorkspaceMembership.role == WorkspaceRole.ORG_OWNER.value,
                        WorkspaceMembership.status == MembershipStatus.ACTIVE.value,
                    )
                )
            ).scalar_one()
            or 0
        )
        if owner_count <= 1:
            raise ProblemDetailError(
                status_code=409,
                code="sole_owner_protected",
                title="Sole Owner Protected",
                detail="Cannot demote or suspend the only active Organization Owner.",
            )

    if (
        payload.status == MembershipStatus.ACTIVE
        and mem.status != MembershipStatus.ACTIVE.value
    ):
        await lock_workspace_and_check_seats(db, workspace_id)

    before = {"role": mem.role, "status": mem.status}
    if payload.role:
        mem.role = payload.role.value
    if payload.status:
        mem.status = payload.status.value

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
                "isActive": mem.status == MembershipStatus.ACTIVE.value,
            },
        )

    record_audit(
        db,
        actor_type=actor_type,
        actor_id=actor_id,
        action="member.updated",
        target_type="workspace_membership",
        target_id=mem.id,
        before_json=before,
        after_json={"role": mem.role, "status": mem.status},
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


async def remove_workspace_member(
    db: AsyncSession,
    *,
    workspace_id: str,
    membership_id: str,
    actor_type: str,
    actor_id: str,
    request_id: str | None = None,
) -> None:
    row = (
        await db.execute(
            select(WorkspaceMembership, User, Workspace)
            .join(User, WorkspaceMembership.user_id == User.id)
            .join(Workspace, WorkspaceMembership.workspace_id == Workspace.id)
            .where(
                WorkspaceMembership.id == membership_id,
                WorkspaceMembership.workspace_id == workspace_id,
            )
        )
    ).first()
    if row is None:
        raise ProblemDetailError(
            status_code=404,
            code="member_not_found",
            title="Member Not Found",
            detail="Workspace member does not exist.",
        )
    mem, user, ws = row
    if mem.role == WorkspaceRole.ORG_OWNER.value:
        owner_count = int(
            (
                await db.execute(
                    select(func.count(WorkspaceMembership.id)).where(
                        WorkspaceMembership.workspace_id == workspace_id,
                        WorkspaceMembership.role == WorkspaceRole.ORG_OWNER.value,
                        WorkspaceMembership.status == MembershipStatus.ACTIVE.value,
                    )
                )
            ).scalar_one()
            or 0
        )
        if owner_count <= 1:
            raise ProblemDetailError(
                status_code=409,
                code="sole_owner_protected",
                title="Sole Owner Protected",
                detail="Cannot remove the sole Organization Owner.",
            )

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
                "isActive": False,
            },
        )

    await db.delete(mem)
    record_audit(
        db,
        actor_type=actor_type,
        actor_id=actor_id,
        action="member.removed",
        target_type="workspace",
        target_id=workspace_id,
        before_json={"email": user.email, "role": mem.role},
        request_id=request_id,
    )
    await db.commit()
