from __future__ import annotations

from datetime import datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from xectec_cp.core.db import Base, JSONBType, utcnow
from xectec_cp.core.ids import new_uuid7


class AuditLog(Base):
    """Append-only audit trail recording actor, action, before/after diff, and mandatory reason."""

    __tablename__ = "audit_logs"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    actor_type: Mapped[str] = mapped_column(sa.String(24), nullable=False, index=True)
    actor_id: Mapped[str] = mapped_column(sa.String(64), nullable=False, index=True)
    action: Mapped[str] = mapped_column(sa.String(96), nullable=False, index=True)
    target_type: Mapped[str] = mapped_column(sa.String(48), nullable=False, index=True)
    target_id: Mapped[str] = mapped_column(sa.String(64), nullable=False, index=True)
    reason: Mapped[str | None] = mapped_column(sa.Text, nullable=True)
    before_json: Mapped[dict[str, Any] | None] = mapped_column(JSONBType, nullable=True)
    after_json: Mapped[dict[str, Any] | None] = mapped_column(JSONBType, nullable=True)
    request_id: Mapped[str | None] = mapped_column(sa.String(64), nullable=True)
    ip_address: Mapped[str | None] = mapped_column(sa.String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow, index=True
    )


class IdempotencyKeyRecord(Base):
    __tablename__ = "idempotency_keys"
    __table_args__ = (
        sa.UniqueConstraint("key", "scope", name="uq_idempotency_key_scope"),
    )

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    key: Mapped[str] = mapped_column(sa.String(128), nullable=False)
    scope: Mapped[str] = mapped_column(sa.String(128), nullable=False)
    request_hash: Mapped[str] = mapped_column(sa.String(64), nullable=False)
    status_code: Mapped[int] = mapped_column(sa.Integer, nullable=False)
    response_json: Mapped[dict[str, Any]] = mapped_column(
        JSONBType, nullable=False, default=dict
    )
    expires_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )
