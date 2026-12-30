from __future__ import annotations

from datetime import datetime
from enum import StrEnum

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from xectec_cp.core.db import Base, CitextType, utcnow
from xectec_cp.core.ids import new_uuid7


class UserStatus(StrEnum):
    ACTIVE = "active"
    SUSPENDED = "suspended"


class AdminRole(StrEnum):
    SUPER_ADMIN = "super_admin"
    OPS_ADMIN = "ops_admin"
    FINANCE_ADMIN = "finance_admin"
    SUPPORT_READONLY = "support_readonly"


class User(Base):
    """Master Customer User directory (UUID shared verbatim with App Workspace ws_users.user_id)."""

    __tablename__ = "users"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    email: Mapped[str] = mapped_column(CitextType, unique=True, index=True, nullable=False)
    ms_oid: Mapped[str | None] = mapped_column(
        sa.String(64), unique=True, index=True, nullable=True
    )
    ms_tid: Mapped[str | None] = mapped_column(sa.String(64), nullable=True)
    full_name: Mapped[str] = mapped_column(sa.String(160), nullable=False, default="")
    phone: Mapped[str | None] = mapped_column(sa.String(40), nullable=True)
    is_ms_verified: Mapped[bool] = mapped_column(sa.Boolean, nullable=False, default=False)
    is_email_verified: Mapped[bool] = mapped_column(sa.Boolean, nullable=False, default=False)
    status: Mapped[str] = mapped_column(
        sa.String(24), nullable=False, default=UserStatus.ACTIVE.value
    )
    last_login_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class OtpChallenge(Base):
    __tablename__ = "otp_challenges"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    email: Mapped[str] = mapped_column(CitextType, index=True, nullable=False)
    code_hash: Mapped[str] = mapped_column(sa.String(128), nullable=False)
    attempts: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=0)
    expires_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), nullable=False)
    consumed_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )


class RefreshSession(Base):
    """Rotated HttpOnly refresh sessions for both customer portal and internal admin."""

    __tablename__ = "refresh_sessions"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    actor_type: Mapped[str] = mapped_column(sa.String(24), nullable=False, index=True)
    actor_id: Mapped[str] = mapped_column(sa.String(36), nullable=False, index=True)
    family_id: Mapped[str] = mapped_column(sa.String(36), nullable=False, index=True)
    token_hash: Mapped[str] = mapped_column(sa.String(128), unique=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )


class AdminUser(Base):
    """Internal XecTec Staff users with strict RBAC isolation from customer accounts."""

    __tablename__ = "admin_users"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    email: Mapped[str] = mapped_column(CitextType, unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(sa.String(160), nullable=False)
    password_hash: Mapped[str] = mapped_column(sa.String(255), nullable=False)
    role: Mapped[str] = mapped_column(
        sa.String(32), nullable=False, default=AdminRole.OPS_ADMIN.value
    )
    is_active: Mapped[bool] = mapped_column(sa.Boolean, nullable=False, default=True)
    last_login_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )
