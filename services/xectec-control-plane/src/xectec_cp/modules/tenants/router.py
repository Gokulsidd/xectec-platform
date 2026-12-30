from __future__ import annotations

from fastapi import APIRouter, Depends, Header, Query, Request, Response, status
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.core.db import get_db
from xectec_cp.core.idempotency import check_idempotency, store_idempotency
from xectec_cp.modules.billing.schemas import (
    InvoiceOut,
    PaymentOut,
    SubmitPaymentReferenceRequest,
)
from xectec_cp.modules.billing.service import (
    get_invoice_attachment_file,
    serialize_invoice,
    submit_customer_payment,
)
from xectec_cp.modules.identity.dependencies import get_current_customer
from xectec_cp.modules.identity.models import User
from xectec_cp.modules.identity.schemas import CustomerAuthResponse, CustomerUserOut
from xectec_cp.modules.tenants.schemas import (
    AcceptInviteRequest,
    ConsoleOverviewResponse,
    CreateInviteRequest,
    InviteInfoOut,
    MembersAndInvitesOut,
    RegisterWorkspaceRequest,
    RegisterWorkspaceResponse,
    UpdateMemberRequest,
    UpgradeSubscriptionRequest,
    WorkspaceInviteOut,
    WorkspaceMemberOut,
)
from xectec_cp.modules.tenants.service import (
    accept_workspace_invite,
    create_workspace_invite,
    get_console_overview,
    get_invite_info,
    list_workspace_members_and_invites,
    register_workspace,
    remove_workspace_member,
    request_subscription_upgrade,
    resolve_customer_workspace,
    revoke_workspace_invite,
    update_workspace_member,
)

onboarding_router = APIRouter(prefix="/onboarding", tags=["onboarding"])
console_router = APIRouter(prefix="/console", tags=["customer-console"])
invites_router = APIRouter(prefix="/invites", tags=["invites"])


@onboarding_router.post(
    "/register",
    response_model=RegisterWorkspaceResponse,
    status_code=status.HTTP_201_CREATED,
)
async def onboarding_register(
    payload: RegisterWorkspaceRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: User = Depends(get_current_customer),
    db: AsyncSession = Depends(get_db),
):
    payload_dict = payload.model_dump(mode="json")
    scope = f"onboarding.register:{user.id}"
    cached = await check_idempotency(
        db, key=idempotency_key, scope=scope, request_payload=payload_dict
    )
    if cached is not None:
        return JSONResponse(status_code=cached[0], content=cached[1])

    result = await register_workspace(
        db,
        user=user,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )
    if idempotency_key:
        await store_idempotency(
            db,
            key=idempotency_key,
            scope=scope,
            request_payload=payload_dict,
            status_code=status.HTTP_201_CREATED,
            response_json=result.model_dump(mode="json", by_alias=True),
        )
        await db.commit()
    return result


@console_router.get("/overview", response_model=ConsoleOverviewResponse)
async def console_overview_route(
    response: Response,
    workspace_id: str | None = Query(default=None, alias="workspaceId"),
    user: User = Depends(get_current_customer),
    db: AsyncSession = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return await get_console_overview(db, user=user, workspace_id=workspace_id)


@console_router.get("/invoices/{invoice_id}/attachment")
async def console_download_invoice_attachment(
    invoice_id: str,
    download: bool = Query(default=False),
    workspace_id: str | None = Query(default=None, alias="workspaceId"),
    user: User = Depends(get_current_customer),
    db: AsyncSession = Depends(get_db),
):
    """Allow authenticated workspace members to view/download only their own workspace's invoice attachment."""
    ws, _ = await resolve_customer_workspace(db, user=user, workspace_id=workspace_id)
    file_path, filename, mime_type = await get_invoice_attachment_file(
        db, invoice_id=invoice_id, workspace_id=ws.id
    )
    disposition = "attachment" if download else "inline"
    return FileResponse(
        path=file_path,
        media_type=mime_type,
        headers={
            "Content-Disposition": f'{disposition}; filename="{filename}"',
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "X-Content-Type-Options": "nosniff",
        },
    )


@console_router.post(
    "/invoices/{invoice_ref}/payments",
    response_model=PaymentOut,
    status_code=status.HTTP_201_CREATED,
)
async def console_submit_payment_ref(
    invoice_ref: str,
    payload: SubmitPaymentReferenceRequest,
    request: Request,
    workspace_id: str | None = Query(default=None, alias="workspaceId"),
    user: User = Depends(get_current_customer),
    db: AsyncSession = Depends(get_db),
):
    ws, _ = await resolve_customer_workspace(
        db, user=user, workspace_id=workspace_id, require_admin=True
    )
    return await submit_customer_payment(
        db,
        workspace_id=ws.id,
        user_id=user.id,
        invoice_ref=invoice_ref,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )


@console_router.post(
    "/subscription/upgrade",
    response_model=InvoiceOut,
    status_code=status.HTTP_201_CREATED,
)
async def console_request_upgrade(
    payload: UpgradeSubscriptionRequest,
    request: Request,
    workspace_id: str | None = Query(default=None, alias="workspaceId"),
    user: User = Depends(get_current_customer),
    db: AsyncSession = Depends(get_db),
):
    inv = await request_subscription_upgrade(
        db,
        user=user,
        workspace_id=workspace_id,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )
    return serialize_invoice(inv)


@console_router.get("/members", response_model=MembersAndInvitesOut)
async def console_list_members(
    response: Response,
    workspace_id: str | None = Query(default=None, alias="workspaceId"),
    user: User = Depends(get_current_customer),
    db: AsyncSession = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    ws, mem = await resolve_customer_workspace(db, user=user, workspace_id=workspace_id)
    return await list_workspace_members_and_invites(
        db, workspace_id=ws.id, my_role=mem.role
    )


@console_router.post(
    "/invites", response_model=WorkspaceInviteOut, status_code=status.HTTP_201_CREATED
)
async def console_create_invite(
    payload: CreateInviteRequest,
    request: Request,
    workspace_id: str | None = Query(default=None, alias="workspaceId"),
    user: User = Depends(get_current_customer),
    db: AsyncSession = Depends(get_db),
):
    ws, _ = await resolve_customer_workspace(
        db, user=user, workspace_id=workspace_id, require_admin=True
    )
    return await create_workspace_invite(
        db,
        workspace_id=ws.id,
        actor_user_id=user.id,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )


@console_router.delete("/invites/{invite_id}", status_code=status.HTTP_204_NO_CONTENT)
async def console_revoke_invite(
    invite_id: str,
    request: Request,
    workspace_id: str | None = Query(default=None, alias="workspaceId"),
    user: User = Depends(get_current_customer),
    db: AsyncSession = Depends(get_db),
):
    ws, _ = await resolve_customer_workspace(
        db, user=user, workspace_id=workspace_id, require_admin=True
    )
    await revoke_workspace_invite(
        db,
        workspace_id=ws.id,
        invite_id=invite_id,
        actor_user_id=user.id,
        request_id=getattr(request.state, "request_id", None),
    )


@console_router.patch("/members/{membership_id}", response_model=WorkspaceMemberOut)
async def console_update_member(
    membership_id: str,
    payload: UpdateMemberRequest,
    request: Request,
    workspace_id: str | None = Query(default=None, alias="workspaceId"),
    user: User = Depends(get_current_customer),
    db: AsyncSession = Depends(get_db),
):
    ws, _ = await resolve_customer_workspace(
        db, user=user, workspace_id=workspace_id, require_admin=True
    )
    return await update_workspace_member(
        db,
        workspace_id=ws.id,
        membership_id=membership_id,
        payload=payload,
        actor_type="customer",
        actor_id=user.id,
        request_id=getattr(request.state, "request_id", None),
    )


@console_router.delete("/members/{membership_id}", status_code=status.HTTP_204_NO_CONTENT)
async def console_remove_member(
    membership_id: str,
    request: Request,
    workspace_id: str | None = Query(default=None, alias="workspaceId"),
    user: User = Depends(get_current_customer),
    db: AsyncSession = Depends(get_db),
):
    ws, _ = await resolve_customer_workspace(
        db, user=user, workspace_id=workspace_id, require_admin=True
    )
    await remove_workspace_member(
        db,
        workspace_id=ws.id,
        membership_id=membership_id,
        actor_type="customer",
        actor_id=user.id,
        request_id=getattr(request.state, "request_id", None),
    )


@invites_router.get("/{raw_token}", response_model=InviteInfoOut)
async def public_get_invite(raw_token: str, db: AsyncSession = Depends(get_db)):
    return await get_invite_info(db, raw_token)


@invites_router.post("/{raw_token}/accept", response_model=CustomerAuthResponse)
async def public_accept_invite(
    raw_token: str,
    payload: AcceptInviteRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    user, token, ttl = await accept_workspace_invite(
        db, raw_token=raw_token, payload=payload, response=response
    )
    return CustomerAuthResponse(
        user=CustomerUserOut.model_validate(user),
        access_token=token,
        expires_in_seconds=ttl,
    )
