from __future__ import annotations

from collections.abc import Callable

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.core.db import get_db
from xectec_cp.core.errors import ProblemDetailError
from xectec_cp.core.security import (
    ADMIN_ACCESS_COOKIE,
    ADMIN_AUDIENCE,
    CUSTOMER_ACCESS_COOKIE,
    CUSTOMER_AUDIENCE,
    decode_jwt,
)
from xectec_cp.modules.identity.models import AdminRole, AdminUser, User, UserStatus


def _extract_token(request: Request, cookie_name: str) -> str | None:
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        return auth_header[7:].strip()
    return request.cookies.get(cookie_name)


async def get_current_customer(
    request: Request, db: AsyncSession = Depends(get_db)
) -> User:
    token = _extract_token(request, CUSTOMER_ACCESS_COOKIE)
    if not token:
        raise ProblemDetailError(
            status_code=401,
            code="auth_required",
            title="Authentication Required",
            detail="Please sign in to access this resource.",
        )

    payload = decode_jwt(token=token, expected_audience=CUSTOMER_AUDIENCE)
    if payload is None:
        raise ProblemDetailError(
            status_code=401,
            code="invalid_token",
            title="Invalid Session Token",
            detail="Your session token is invalid or expired.",
        )

    user = (
        await db.execute(select(User).where(User.id == payload["sub"]))
    ).scalar_one_or_none()
    if user is None or user.status != UserStatus.ACTIVE.value:
        raise ProblemDetailError(
            status_code=401,
            code="user_inactive",
            title="Account Inactive",
            detail="Your account is inactive or suspended.",
        )
    return user


async def get_current_admin(
    request: Request, db: AsyncSession = Depends(get_db)
) -> AdminUser:
    token = _extract_token(request, ADMIN_ACCESS_COOKIE)
    if not token:
        raise ProblemDetailError(
            status_code=401,
            code="admin_auth_required",
            title="Admin Authentication Required",
            detail="Sign in with an internal XecTec admin account.",
        )

    payload = decode_jwt(token=token, expected_audience=ADMIN_AUDIENCE)
    if payload is None:
        raise ProblemDetailError(
            status_code=401,
            code="admin_token_invalid",
            title="Invalid Admin Token",
            detail="Your admin session has expired or is invalid.",
        )

    admin = (
        await db.execute(select(AdminUser).where(AdminUser.id == payload["sub"]))
    ).scalar_one_or_none()
    if admin is None or not admin.is_active:
        raise ProblemDetailError(
            status_code=401,
            code="admin_inactive",
            title="Admin Account Inactive",
            detail="This internal admin account is disabled.",
        )
    return admin


def require_admin_roles(*allowed_roles: AdminRole) -> Callable:
    allowed_set = {r.value for r in allowed_roles}

    async def _guard(admin: AdminUser = Depends(get_current_admin)) -> AdminUser:
        if admin.role not in allowed_set:
            raise ProblemDetailError(
                status_code=403,
                code="insufficient_role",
                title="Access Denied",
                detail=f"Role '{admin.role}' is not permitted to perform this action.",
            )
        return admin

    return _guard
