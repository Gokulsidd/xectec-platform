from __future__ import annotations

import smtplib
from datetime import timedelta
from email.message import EmailMessage

from fastapi import Request, Response
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.core.config import get_settings
from xectec_cp.core.db import ensure_utc, utcnow
from xectec_cp.core.errors import ProblemDetailError
from xectec_cp.core.ids import new_uuid7
from xectec_cp.core.redis_client import enforce_rate_limit
from xectec_cp.core.security import (
    ADMIN_ACCESS_COOKIE,
    ADMIN_AUDIENCE,
    ADMIN_REFRESH_COOKIE,
    CUSTOMER_ACCESS_COOKIE,
    CUSTOMER_AUDIENCE,
    CUSTOMER_REFRESH_COOKIE,
    generate_opaque_token,
    generate_otp_code,
    hash_otp,
    hash_password,
    hash_token,
    issue_jwt,
    verify_otp_hash,
    verify_password,
)
from xectec_cp.modules.governance.service import record_audit
from xectec_cp.modules.identity.models import (
    AdminRole,
    AdminUser,
    OtpChallenge,
    RefreshSession,
    User,
    UserStatus,
)


def _set_auth_cookies(
    response: Response,
    *,
    access_cookie: str,
    refresh_cookie: str,
    access_token: str,
    refresh_token: str,
    access_max_age: int,
    refresh_max_age: int,
) -> None:
    settings = get_settings()
    response.set_cookie(
        key=access_cookie,
        value=access_token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        max_age=access_max_age,
        path="/",
    )
    response.set_cookie(
        key=refresh_cookie,
        value=refresh_token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        max_age=refresh_max_age,
        path="/",
    )


def _try_send_otp_email(email: str, code: str) -> None:
    settings = get_settings()
    if settings.app_env == "test":
        return
    msg = EmailMessage()
    msg["Subject"] = "Your XecTec verification code"
    msg["From"] = settings.smtp_from
    msg["To"] = email
    msg.set_content(
        f"Your XecTec 6-digit verification code is: {code}\n\n"
        f"This code expires in {settings.otp_ttl_minutes} minutes."
    )
    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=2.0) as smtp:
            smtp.send_message(msg)
    except Exception:
        # In local dev without Mailpit running, fallback to devOtp echo
        pass


async def send_customer_otp(
    db: AsyncSession, *, email: str, client_ip: str | None = None
) -> tuple[str, int, str | None]:
    norm_email = email.strip().lower()
    allowed, retry_after = await enforce_rate_limit(
        f"otp:send:{norm_email}", limit=5, window_seconds=300
    )
    if not allowed:
        raise ProblemDetailError(
            status_code=429,
            code="rate_limit_exceeded",
            title="Too Many Verification Requests",
            detail="Please wait before requesting another verification code.",
            headers={"Retry-After": str(retry_after)},
        )

    settings = get_settings()
    code = generate_otp_code()
    ttl_seconds = settings.otp_ttl_minutes * 60
    challenge = OtpChallenge(
        email=norm_email,
        code_hash=hash_otp(norm_email, code),
        expires_at=utcnow() + timedelta(seconds=ttl_seconds),
    )
    db.add(challenge)
    await db.commit()

    _try_send_otp_email(norm_email, code)
    dev_otp = (
        code if settings.auth_echo_dev_otp and settings.app_env != "production" else None
    )
    return norm_email, ttl_seconds, dev_otp


async def _issue_customer_session(
    db: AsyncSession,
    user: User,
    response: Response,
    *,
    family_id: str | None = None,
) -> tuple[str, int]:
    settings = get_settings()
    access_ttl = settings.customer_access_ttl_minutes * 60
    refresh_ttl = settings.customer_refresh_ttl_days * 86400

    access_token = issue_jwt(
        subject=user.id,
        audience=CUSTOMER_AUDIENCE,
        expires_delta=timedelta(seconds=access_ttl),
        claims={
            "email": user.email,
            "is_ms_verified": user.is_ms_verified,
        },
    )
    raw_refresh = generate_opaque_token(32)
    session_row = RefreshSession(
        actor_type="customer",
        actor_id=user.id,
        family_id=family_id or new_uuid7(),
        token_hash=hash_token(raw_refresh),
        expires_at=utcnow() + timedelta(seconds=refresh_ttl),
    )
    db.add(session_row)
    _set_auth_cookies(
        response,
        access_cookie=CUSTOMER_ACCESS_COOKIE,
        refresh_cookie=CUSTOMER_REFRESH_COOKIE,
        access_token=access_token,
        refresh_token=raw_refresh,
        access_max_age=access_ttl,
        refresh_max_age=refresh_ttl,
    )
    return access_token, access_ttl


async def verify_customer_otp(
    db: AsyncSession,
    *,
    email: str,
    code: str,
    full_name: str | None,
    response: Response,
) -> tuple[User, str, int]:
    norm_email = email.strip().lower()
    settings = get_settings()

    challenge = (
        await db.execute(
            select(OtpChallenge)
            .where(
                OtpChallenge.email == norm_email,
                OtpChallenge.consumed_at.is_(None),
            )
            .order_by(OtpChallenge.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()

    if challenge is None:
        raise ProblemDetailError(
            status_code=400,
            code="otp_invalid",
            title="Invalid Verification Code",
            detail="No active verification code was found. Please request a new code.",
        )

    now = utcnow()
    expires_at = ensure_utc(challenge.expires_at)
    if expires_at is not None and expires_at < now:
        raise ProblemDetailError(
            status_code=400,
            code="otp_expired",
            title="Verification Code Expired",
            detail="Your verification code has expired. Please request a new code.",
        )

    if challenge.attempts >= settings.otp_max_attempts:
        raise ProblemDetailError(
            status_code=429,
            code="otp_attempts_exceeded",
            title="Too Many Incorrect Attempts",
            detail="Too many failed verification attempts. Request a new code.",
        )

    if not verify_otp_hash(norm_email, code, challenge.code_hash):
        challenge.attempts += 1
        await db.commit()
        raise ProblemDetailError(
            status_code=400,
            code="otp_invalid",
            title="Invalid Verification Code",
            detail="The 6-digit verification code is incorrect.",
        )

    challenge.consumed_at = now
    user = (
        await db.execute(select(User).where(User.email == norm_email))
    ).scalar_one_or_none()

    if user is None:
        user = User(
            email=norm_email,
            full_name=(full_name or norm_email.split("@")[0]).strip(),
            is_email_verified=True,
            status=UserStatus.ACTIVE.value,
            last_login_at=now,
        )
        db.add(user)
        await db.flush()
    else:
        if user.status != UserStatus.ACTIVE.value:
            raise ProblemDetailError(
                status_code=403,
                code="user_suspended",
                title="Account Suspended",
                detail="This account has been suspended. Contact support for assistance.",
            )
        user.is_email_verified = True
        if full_name and full_name.strip():
            user.full_name = full_name.strip()
        user.last_login_at = now

    access_token, ttl = await _issue_customer_session(db, user, response)
    await db.commit()
    await db.refresh(user)
    return user, access_token, ttl


async def verify_microsoft_customer(
    db: AsyncSession,
    *,
    email: str,
    full_name: str,
    ms_oid: str,
    ms_tid: str,
    id_token: str | None,
    response: Response,
) -> tuple[User, str, int]:
    """Verify & link mandatory Microsoft (/common) identity permanently to User.ms_oid."""
    settings = get_settings()
    if not settings.auth_allow_dev_ms_simulator and not id_token:
        raise ProblemDetailError(
            status_code=400,
            code="ms_id_token_required",
            title="Microsoft ID Token Required",
            detail="Production Microsoft authentication requires a signed Entra ID token.",
        )

    norm_email = email.strip().lower()
    now = utcnow()

    user = (
        await db.execute(select(User).where(User.ms_oid == ms_oid))
    ).scalar_one_or_none()
    if user is None:
        user = (
            await db.execute(select(User).where(User.email == norm_email))
        ).scalar_one_or_none()

    if user is None:
        user = User(
            email=norm_email,
            ms_oid=ms_oid,
            ms_tid=ms_tid,
            full_name=full_name.strip(),
            is_ms_verified=True,
            is_email_verified=True,
            status=UserStatus.ACTIVE.value,
            last_login_at=now,
        )
        db.add(user)
        await db.flush()
    else:
        if user.status != UserStatus.ACTIVE.value:
            raise ProblemDetailError(
                status_code=403,
                code="user_suspended",
                title="Account Suspended",
                detail="This account has been suspended.",
            )
        user.ms_oid = ms_oid
        user.ms_tid = ms_tid
        user.is_ms_verified = True
        user.is_email_verified = True
        if full_name.strip():
            user.full_name = full_name.strip()
        user.last_login_at = now

    access_token, ttl = await _issue_customer_session(db, user, response)
    await db.commit()
    await db.refresh(user)
    return user, access_token, ttl


async def rotate_customer_refresh(
    db: AsyncSession, *, request: Request, response: Response
) -> tuple[User, str, int]:
    raw_refresh = request.cookies.get(CUSTOMER_REFRESH_COOKIE)
    if not raw_refresh:
        raise ProblemDetailError(
            status_code=401,
            code="refresh_missing",
            title="Session Expired",
            detail="Please sign in again.",
        )

    token_h = hash_token(raw_refresh)
    session_row = (
        await db.execute(
            select(RefreshSession).where(
                RefreshSession.token_hash == token_h,
                RefreshSession.actor_type == "customer",
            )
        )
    ).scalar_one_or_none()

    now = utcnow()
    if session_row is None:
        raise ProblemDetailError(
            status_code=401,
            code="refresh_invalid",
            title="Invalid Session",
            detail="Refresh token is invalid.",
        )

    # Reuse detection: if an already-revoked token is replayed, revoke entire session family!
    if session_row.revoked_at is not None:
        await db.execute(
            update(RefreshSession)
            .where(RefreshSession.family_id == session_row.family_id)
            .values(revoked_at=now)
        )
        await db.commit()
        raise ProblemDetailError(
            status_code=401,
            code="refresh_reused",
            title="Session Revoked",
            detail="Security check detected token reuse. Please sign in again.",
        )

    exp = ensure_utc(session_row.expires_at)
    if exp is not None and exp < now:
        session_row.revoked_at = now
        await db.commit()
        raise ProblemDetailError(
            status_code=401,
            code="refresh_expired",
            title="Session Expired",
            detail="Your session has expired. Please sign in again.",
        )

    user = (
        await db.execute(select(User).where(User.id == session_row.actor_id))
    ).scalar_one_or_none()
    if user is None or user.status != UserStatus.ACTIVE.value:
        raise ProblemDetailError(
            status_code=401,
            code="user_inactive",
            title="Account Inactive",
            detail="This account is no longer active.",
        )

    session_row.revoked_at = now
    access_token, ttl = await _issue_customer_session(
        db, user, response, family_id=session_row.family_id
    )
    await db.commit()
    return user, access_token, ttl


async def logout_customer(
    db: AsyncSession, *, request: Request, response: Response
) -> None:
    raw_refresh = request.cookies.get(CUSTOMER_REFRESH_COOKIE)
    if raw_refresh:
        token_h = hash_token(raw_refresh)
        row = (
            await db.execute(
                select(RefreshSession).where(RefreshSession.token_hash == token_h)
            )
        ).scalar_one_or_none()
        if row:
            await db.execute(
                update(RefreshSession)
                .where(RefreshSession.family_id == row.family_id)
                .values(revoked_at=utcnow())
            )
            await db.commit()

    response.delete_cookie(CUSTOMER_ACCESS_COOKIE, path="/")
    response.delete_cookie(CUSTOMER_REFRESH_COOKIE, path="/")


# ======================== ISOLATED ADMIN AUTH ========================


async def _issue_admin_session(
    db: AsyncSession,
    admin: AdminUser,
    response: Response,
    *,
    family_id: str | None = None,
) -> tuple[str, int]:
    settings = get_settings()
    access_ttl = settings.admin_access_ttl_minutes * 60
    refresh_ttl = settings.admin_refresh_ttl_hours * 3600

    access_token = issue_jwt(
        subject=admin.id,
        audience=ADMIN_AUDIENCE,
        expires_delta=timedelta(seconds=access_ttl),
        claims={"email": admin.email, "role": admin.role},
    )
    raw_refresh = generate_opaque_token(32)
    db.add(
        RefreshSession(
            actor_type="admin",
            actor_id=admin.id,
            family_id=family_id or new_uuid7(),
            token_hash=hash_token(raw_refresh),
            expires_at=utcnow() + timedelta(seconds=refresh_ttl),
        )
    )
    _set_auth_cookies(
        response,
        access_cookie=ADMIN_ACCESS_COOKIE,
        refresh_cookie=ADMIN_REFRESH_COOKIE,
        access_token=access_token,
        refresh_token=raw_refresh,
        access_max_age=access_ttl,
        refresh_max_age=refresh_ttl,
    )
    return access_token, access_ttl


async def login_admin(
    db: AsyncSession,
    *,
    email: str,
    password: str,
    response: Response,
    request_id: str | None = None,
    ip_address: str | None = None,
) -> tuple[AdminUser, str, int]:
    norm_email = email.strip().lower()
    allowed, retry_after = await enforce_rate_limit(
        f"admin:login:{norm_email}", limit=8, window_seconds=300
    )
    if not allowed:
        raise ProblemDetailError(
            status_code=429,
            code="rate_limit_exceeded",
            title="Too Many Sign-In Attempts",
            detail="Too many failed sign-in attempts. Please try again later.",
            headers={"Retry-After": str(retry_after)},
        )

    admin = (
        await db.execute(select(AdminUser).where(AdminUser.email == norm_email))
    ).scalar_one_or_none()
    if (
        admin is None
        or not admin.is_active
        or not verify_password(password, admin.password_hash)
    ):
        raise ProblemDetailError(
            status_code=401,
            code="invalid_credentials",
            title="Invalid Credentials",
            detail="Email or password is incorrect.",
        )

    admin.last_login_at = utcnow()
    access_token, ttl = await _issue_admin_session(db, admin, response)
    record_audit(
        db,
        actor_type="admin",
        actor_id=admin.id,
        action="admin.signed_in",
        target_type="admin_user",
        target_id=admin.id,
        request_id=request_id,
        ip_address=ip_address,
    )
    await db.commit()
    await db.refresh(admin)
    return admin, access_token, ttl


async def create_admin_staff(
    db: AsyncSession,
    *,
    actor: AdminUser,
    email: str,
    full_name: str,
    password: str,
    role: AdminRole,
    request_id: str | None = None,
) -> AdminUser:
    norm_email = email.strip().lower()
    existing = (
        await db.execute(select(AdminUser).where(AdminUser.email == norm_email))
    ).scalar_one_or_none()
    if existing is not None:
        raise ProblemDetailError(
            status_code=409,
            code="admin_email_exists",
            title="Staff Account Exists",
            detail=f"An admin staff account already exists for {norm_email}.",
        )

    staff = AdminUser(
        email=norm_email,
        full_name=full_name.strip(),
        password_hash=hash_password(password),
        role=role.value,
        is_active=True,
    )
    db.add(staff)
    await db.flush()
    record_audit(
        db,
        actor_type="admin",
        actor_id=actor.id,
        action="admin.staff_created",
        target_type="admin_user",
        target_id=staff.id,
        after_json={"email": staff.email, "role": staff.role, "fullName": staff.full_name},
        request_id=request_id,
    )
    await db.commit()
    await db.refresh(staff)
    return staff
