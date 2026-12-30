from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import timedelta
from typing import Any, Literal

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

from xectec_cp.core.config import get_settings
from xectec_cp.core.db import utcnow

_ph = PasswordHasher()

CUSTOMER_ACCESS_COOKIE = "xt_portal_access"
CUSTOMER_REFRESH_COOKIE = "xt_portal_refresh"
ADMIN_ACCESS_COOKIE = "xt_admin_access"
ADMIN_REFRESH_COOKIE = "xt_admin_refresh"

CUSTOMER_AUDIENCE = "xectec_customer"
ADMIN_AUDIENCE = "xectec_admin"


def hash_password(plain: str) -> str:
    return _ph.hash(plain)


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return _ph.verify(hashed, plain)
    except VerifyMismatchError:
        return False
    except Exception:
        return False


def generate_otp_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_otp(email: str, code: str) -> str:
    secret = get_settings().otp_hmac_secret.encode("utf-8")
    msg = f"{email.strip().lower()}:{code.strip()}".encode()
    return hmac.new(secret, msg, hashlib.sha256).hexdigest()


def verify_otp_hash(email: str, code: str, expected_hash: str) -> bool:
    return hmac.compare_digest(hash_otp(email, code), expected_hash)


def generate_opaque_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def sign_bridge_payload(timestamp_str: str, raw_body: bytes, secret: str | None = None) -> str:
    key = (secret or get_settings().bridge_hmac_secret).encode("utf-8")
    msg = timestamp_str.encode("utf-8") + b"." + raw_body
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


def verify_bridge_signature(
    timestamp_str: str, raw_body: bytes, signature: str, secret: str | None = None
) -> bool:
    expected = sign_bridge_payload(timestamp_str, raw_body, secret=secret)
    return hmac.compare_digest(expected, signature)


def issue_jwt(
    *,
    subject: str,
    audience: Literal["xectec_customer", "xectec_admin"],
    expires_delta: timedelta,
    claims: dict[str, Any] | None = None,
) -> str:
    settings = get_settings()
    secret = (
        settings.jwt_admin_secret
        if audience == ADMIN_AUDIENCE
        else settings.jwt_customer_secret
    )
    now = utcnow()
    payload: dict[str, Any] = {
        "iss": settings.app_name,
        "sub": subject,
        "aud": audience,
        "iat": int(now.timestamp()),
        "exp": int((now + expires_delta).timestamp()),
    }
    if claims:
        payload.update(claims)
    return jwt.encode(payload, secret, algorithm="HS256")


def decode_jwt(
    *,
    token: str,
    expected_audience: Literal["xectec_customer", "xectec_admin"],
) -> dict[str, Any] | None:
    settings = get_settings()
    secret = (
        settings.jwt_admin_secret
        if expected_audience == ADMIN_AUDIENCE
        else settings.jwt_customer_secret
    )
    try:
        return jwt.decode(
            token,
            secret,
            algorithms=["HS256"],
            audience=expected_audience,
            issuer=settings.app_name,
        )
    except jwt.PyJWTError:
        return None
