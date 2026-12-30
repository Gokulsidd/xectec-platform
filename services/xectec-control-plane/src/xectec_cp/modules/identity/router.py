from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.core.db import get_db
from xectec_cp.core.security import ADMIN_ACCESS_COOKIE, ADMIN_REFRESH_COOKIE
from xectec_cp.modules.identity.dependencies import (
    get_current_admin,
    get_current_customer,
    require_admin_roles,
)
from xectec_cp.modules.identity.models import AdminRole, AdminUser, User
from xectec_cp.modules.identity.schemas import (
    AdminAuthResponse,
    AdminLoginRequest,
    AdminUserOut,
    CreateAdminStaffRequest,
    CustomerAuthResponse,
    CustomerUserOut,
    MicrosoftVerifyRequest,
    SendOtpRequest,
    SendOtpResponse,
    VerifyOtpRequest,
)
from xectec_cp.modules.identity.service import (
    create_admin_staff,
    login_admin,
    logout_customer,
    rotate_customer_refresh,
    send_customer_otp,
    verify_customer_otp,
    verify_microsoft_customer,
)

customer_auth_router = APIRouter(prefix="/auth", tags=["customer-auth"])
admin_auth_router = APIRouter(prefix="/admin", tags=["admin-auth"])


@customer_auth_router.post("/otp/send", response_model=SendOtpResponse)
async def otp_send(
    payload: SendOtpRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    ip = request.client.host if request.client else None
    email, ttl, dev_otp = await send_customer_otp(
        db, email=str(payload.email), client_ip=ip
    )
    return SendOtpResponse(email=email, expires_in_seconds=ttl, dev_otp=dev_otp)


@customer_auth_router.post("/otp/verify", response_model=CustomerAuthResponse)
async def otp_verify(
    payload: VerifyOtpRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    user, token, ttl = await verify_customer_otp(
        db,
        email=str(payload.email),
        code=payload.code,
        full_name=payload.full_name,
        response=response,
    )
    return CustomerAuthResponse(
        user=CustomerUserOut.model_validate(user),
        access_token=token,
        expires_in_seconds=ttl,
    )


@customer_auth_router.post("/microsoft/verify", response_model=CustomerAuthResponse)
async def microsoft_verify(
    payload: MicrosoftVerifyRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    user, token, ttl = await verify_microsoft_customer(
        db,
        email=str(payload.email),
        full_name=payload.full_name,
        ms_oid=payload.ms_oid,
        ms_tid=payload.ms_tid,
        id_token=payload.id_token,
        response=response,
    )
    return CustomerAuthResponse(
        user=CustomerUserOut.model_validate(user),
        access_token=token,
        expires_in_seconds=ttl,
    )


@customer_auth_router.post("/refresh", response_model=CustomerAuthResponse)
async def customer_refresh(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    user, token, ttl = await rotate_customer_refresh(
        db, request=request, response=response
    )
    return CustomerAuthResponse(
        user=CustomerUserOut.model_validate(user),
        access_token=token,
        expires_in_seconds=ttl,
    )


@customer_auth_router.post("/logout")
async def customer_logout(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    await logout_customer(db, request=request, response=response)
    return {"status": "signed_out"}


@customer_auth_router.get("/me", response_model=CustomerUserOut)
async def customer_me(
    response: Response, user: User = Depends(get_current_customer)
):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return CustomerUserOut.model_validate(user)


# ======================== ADMIN AUTH ROUTES ========================


@admin_auth_router.post("/auth/login", response_model=AdminAuthResponse)
async def admin_login_route(
    payload: AdminLoginRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    admin, token, ttl = await login_admin(
        db,
        email=str(payload.email),
        password=payload.password,
        response=response,
        request_id=getattr(request.state, "request_id", None),
        ip_address=request.client.host if request.client else None,
    )
    return AdminAuthResponse(
        admin=AdminUserOut.model_validate(admin),
        access_token=token,
        expires_in_seconds=ttl,
    )


@admin_auth_router.post("/auth/logout")
async def admin_logout_route(response: Response):
    response.delete_cookie(ADMIN_ACCESS_COOKIE, path="/")
    response.delete_cookie(ADMIN_REFRESH_COOKIE, path="/")
    return {"status": "signed_out"}


@admin_auth_router.get("/auth/me", response_model=AdminUserOut)
async def admin_me_route(
    response: Response, admin: AdminUser = Depends(get_current_admin)
):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return AdminUserOut.model_validate(admin)


@admin_auth_router.get("/staff", response_model=list[AdminUserOut])
async def list_admin_staff(
    response: Response,
    _admin: AdminUser = Depends(require_admin_roles(AdminRole.SUPER_ADMIN)),
    db: AsyncSession = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    rows = (
        await db.execute(select(AdminUser).order_by(AdminUser.created_at.asc()))
    ).scalars().all()
    return [AdminUserOut.model_validate(r) for r in rows]


@admin_auth_router.post(
    "/staff", response_model=AdminUserOut, status_code=status.HTTP_201_CREATED
)
async def create_staff_route(
    payload: CreateAdminStaffRequest,
    request: Request,
    actor: AdminUser = Depends(require_admin_roles(AdminRole.SUPER_ADMIN)),
    db: AsyncSession = Depends(get_db),
):
    staff = await create_admin_staff(
        db,
        actor=actor,
        email=str(payload.email),
        full_name=payload.full_name,
        password=payload.password,
        role=payload.role,
        request_id=getattr(request.state, "request_id", None),
    )
    return AdminUserOut.model_validate(staff)
