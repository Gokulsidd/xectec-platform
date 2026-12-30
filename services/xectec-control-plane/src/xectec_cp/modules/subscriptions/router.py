from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.core.db import get_db
from xectec_cp.modules.entitlements.schemas import (
    CreateEntitlementOverrideRequest,
    EntitlementOverrideOut,
)
from xectec_cp.modules.identity.dependencies import require_admin_roles
from xectec_cp.modules.identity.models import AdminRole, AdminUser
from xectec_cp.modules.subscriptions.lifecycle import run_subscription_lifecycle_sweep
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
    LifecycleSweepOut,
    RegisterWorkspaceResponse,
    SalesInquiryOut,
    SalesInquiryRequest,
    UpdateInquiryRequest,
)
from xectec_cp.modules.subscriptions.service import (
    admin_add_workspace_member,
    admin_reject_registration,
    admin_resend_app_url_email,
    admin_start_customer_trial,
    admin_update_customer_profile,
    apply_admin_workspace_control,
    convert_inquiry_to_workspace,
    create_entitlement_override,
    create_sales_inquiry,
    get_admin_action_queue_overview,
    get_admin_workspace_detail,
    list_admin_workspaces,
    list_sales_inquiries,
    revoke_entitlement_override,
    update_sales_inquiry,
)
from xectec_cp.modules.tenants.schemas import UpdateMemberRequest, WorkspaceMemberOut
from xectec_cp.modules.tenants.service import (
    remove_workspace_member,
    update_workspace_member,
)

sales_router = APIRouter(prefix="/sales", tags=["sales"])
admin_subscriptions_router = APIRouter(prefix="/admin", tags=["admin-subscriptions"])

ALL_VIEW_ROLES = (
    AdminRole.SUPER_ADMIN,
    AdminRole.OPS_ADMIN,
    AdminRole.FINANCE_ADMIN,
    AdminRole.SUPPORT_READONLY,
)
OPS_ROLES = (AdminRole.SUPER_ADMIN, AdminRole.OPS_ADMIN)


@sales_router.post(
    "/inquiries", response_model=SalesInquiryOut, status_code=status.HTTP_201_CREATED
)
async def public_create_sales_inquiry(
    payload: SalesInquiryRequest, db: AsyncSession = Depends(get_db)
):
    return await create_sales_inquiry(db, payload)


@admin_subscriptions_router.get("/overview", response_model=AdminActionQueueOverviewOut)
async def admin_overview_route(
    response: Response,
    _admin: AdminUser = Depends(require_admin_roles(*ALL_VIEW_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return await get_admin_action_queue_overview(db)


@admin_subscriptions_router.get("/customers", response_model=list[AdminWorkspaceListItem])
@admin_subscriptions_router.get("/workspaces", response_model=list[AdminWorkspaceListItem])
async def admin_list_workspaces_route(
    response: Response,
    search: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    plan_filter: str | None = Query(default=None, alias="plan"),
    _admin: AdminUser = Depends(require_admin_roles(*ALL_VIEW_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return await list_admin_workspaces(
        db, search=search, status_filter=status_filter, plan_filter=plan_filter
    )


@admin_subscriptions_router.get(
    "/customers/{workspace_id}", response_model=AdminWorkspaceDetailOut
)
@admin_subscriptions_router.get(
    "/workspaces/{workspace_id}", response_model=AdminWorkspaceDetailOut
)
async def admin_workspace_detail_route(
    workspace_id: str,
    response: Response,
    _admin: AdminUser = Depends(require_admin_roles(*ALL_VIEW_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return await get_admin_workspace_detail(db, workspace_id)


@admin_subscriptions_router.post(
    "/customers/{workspace_id}/start-trial",
    response_model=AdminStartTrialResponse,
)
@admin_subscriptions_router.post(
    "/workspaces/{workspace_id}/start-trial",
    response_model=AdminStartTrialResponse,
)
async def admin_start_trial_route(
    workspace_id: str,
    payload: AdminStartTrialRequest,
    request: Request,
    admin: AdminUser = Depends(require_admin_roles(*OPS_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    return await admin_start_customer_trial(
        db,
        admin=admin,
        workspace_id=workspace_id,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )


@admin_subscriptions_router.post(
    "/customers/{workspace_id}/resend-app-url",
    response_model=AdminResendAppUrlResponse,
)
async def admin_resend_app_url_route(
    workspace_id: str,
    request: Request,
    admin: AdminUser = Depends(require_admin_roles(*OPS_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    return await admin_resend_app_url_email(
        db,
        admin=admin,
        workspace_id=workspace_id,
        request_id=getattr(request.state, "request_id", None),
    )


@admin_subscriptions_router.post(
    "/customers/{workspace_id}/reject",
    response_model=AdminWorkspaceDetailOut,
)
async def admin_reject_registration_route(
    workspace_id: str,
    payload: AdminRejectRegistrationRequest,
    request: Request,
    admin: AdminUser = Depends(require_admin_roles(*OPS_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    return await admin_reject_registration(
        db,
        admin=admin,
        workspace_id=workspace_id,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )


@admin_subscriptions_router.patch(
    "/customers/{workspace_id}/profile",
    response_model=AdminWorkspaceDetailOut,
)
async def admin_update_customer_profile_route(
    workspace_id: str,
    payload: AdminUpdateCustomerProfileRequest,
    request: Request,
    admin: AdminUser = Depends(require_admin_roles(*OPS_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    return await admin_update_customer_profile(
        db,
        admin=admin,
        workspace_id=workspace_id,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )


@admin_subscriptions_router.patch(
    "/customers/{workspace_id}/control", response_model=AdminWorkspaceDetailOut
)
@admin_subscriptions_router.patch(
    "/workspaces/{workspace_id}/control", response_model=AdminWorkspaceDetailOut
)
async def admin_workspace_control_route(
    workspace_id: str,
    payload: AdminWorkspaceControlRequest,
    request: Request,
    admin: AdminUser = Depends(require_admin_roles(*OPS_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    return await apply_admin_workspace_control(
        db,
        admin=admin,
        workspace_id=workspace_id,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )


@admin_subscriptions_router.post(
    "/customers/{workspace_id}/overrides",
    response_model=EntitlementOverrideOut,
    status_code=status.HTTP_201_CREATED,
)
@admin_subscriptions_router.post(
    "/workspaces/{workspace_id}/overrides",
    response_model=EntitlementOverrideOut,
    status_code=status.HTTP_201_CREATED,
)
async def admin_create_override_route(
    workspace_id: str,
    payload: CreateEntitlementOverrideRequest,
    request: Request,
    admin: AdminUser = Depends(require_admin_roles(*OPS_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    return await create_entitlement_override(
        db,
        admin=admin,
        workspace_id=workspace_id,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )


@admin_subscriptions_router.delete(
    "/customers/{workspace_id}/overrides/{override_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
@admin_subscriptions_router.delete(
    "/workspaces/{workspace_id}/overrides/{override_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def admin_revoke_override_route(
    workspace_id: str,
    override_id: str,
    request: Request,
    admin: AdminUser = Depends(require_admin_roles(*OPS_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    await revoke_entitlement_override(
        db,
        admin=admin,
        workspace_id=workspace_id,
        override_id=override_id,
        request_id=getattr(request.state, "request_id", None),
    )


@admin_subscriptions_router.post(
    "/customers/{workspace_id}/members",
    response_model=WorkspaceMemberOut,
    status_code=status.HTTP_201_CREATED,
)
@admin_subscriptions_router.post(
    "/workspaces/{workspace_id}/members",
    response_model=WorkspaceMemberOut,
    status_code=status.HTTP_201_CREATED,
)
async def admin_add_member_route(
    workspace_id: str,
    payload: AdminAddMemberRequest,
    request: Request,
    admin: AdminUser = Depends(require_admin_roles(*OPS_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    return await admin_add_workspace_member(
        db,
        admin=admin,
        workspace_id=workspace_id,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )


@admin_subscriptions_router.patch(
    "/customers/{workspace_id}/members/{membership_id}",
    response_model=WorkspaceMemberOut,
)
@admin_subscriptions_router.patch(
    "/workspaces/{workspace_id}/members/{membership_id}",
    response_model=WorkspaceMemberOut,
)
async def admin_update_member_route(
    workspace_id: str,
    membership_id: str,
    payload: UpdateMemberRequest,
    request: Request,
    admin: AdminUser = Depends(require_admin_roles(*OPS_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    return await update_workspace_member(
        db,
        workspace_id=workspace_id,
        membership_id=membership_id,
        payload=payload,
        actor_type="admin",
        actor_id=admin.id,
        request_id=getattr(request.state, "request_id", None),
    )


@admin_subscriptions_router.delete(
    "/customers/{workspace_id}/members/{membership_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
@admin_subscriptions_router.delete(
    "/workspaces/{workspace_id}/members/{membership_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def admin_remove_member_route(
    workspace_id: str,
    membership_id: str,
    request: Request,
    admin: AdminUser = Depends(require_admin_roles(*OPS_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    await remove_workspace_member(
        db,
        workspace_id=workspace_id,
        membership_id=membership_id,
        actor_type="admin",
        actor_id=admin.id,
        request_id=getattr(request.state, "request_id", None),
    )


@admin_subscriptions_router.post(
    "/subscriptions/run-lifecycle-sweep", response_model=LifecycleSweepOut
)
async def admin_run_lifecycle_sweep_route(
    _admin: AdminUser = Depends(require_admin_roles(*OPS_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    result = await run_subscription_lifecycle_sweep(db)
    return LifecycleSweepOut(
        trials_to_grace=result["trialsToGrace"],
        active_to_past_due=result["activeToPastDue"],
        past_due_to_grace=result["pastDueToGrace"],
        grace_to_suspended=result["graceToSuspended"],
        expired_overrides_recomputed=result["expiredOverridesRecomputed"],
    )


@admin_subscriptions_router.get("/inquiries", response_model=list[SalesInquiryOut])
async def admin_list_inquiries_route(
    response: Response,
    status_filter: str | None = Query(default=None, alias="status"),
    _admin: AdminUser = Depends(require_admin_roles(*ALL_VIEW_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return await list_sales_inquiries(db, status_filter=status_filter)


@admin_subscriptions_router.patch(
    "/inquiries/{inquiry_id}", response_model=SalesInquiryOut
)
async def admin_update_inquiry_route(
    inquiry_id: str,
    payload: UpdateInquiryRequest,
    request: Request,
    admin: AdminUser = Depends(require_admin_roles(*OPS_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    return await update_sales_inquiry(
        db,
        admin=admin,
        inquiry_id=inquiry_id,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )


@admin_subscriptions_router.post(
    "/inquiries/{inquiry_id}/convert", response_model=RegisterWorkspaceResponse
)
async def admin_convert_inquiry_route(
    inquiry_id: str,
    payload: ConvertInquiryRequest,
    request: Request,
    admin: AdminUser = Depends(require_admin_roles(*OPS_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    return await convert_inquiry_to_workspace(
        db,
        admin=admin,
        inquiry_id=inquiry_id,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )
