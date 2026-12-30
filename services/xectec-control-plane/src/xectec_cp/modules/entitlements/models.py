from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from typing import Any

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from xectec_cp.core.db import Base, JSONBType, utcnow
from xectec_cp.core.ids import new_uuid7


class OverrideType(StrEnum):
    FEATURE_FLAG = "feature_flag"
    STORAGE_BONUS_BYTES = "storage_bonus_bytes"
    SEAT_BONUS = "seat_bonus"
    READ_ONLY_FORCE = "read_only_force"


class UsageAlertLevel(StrEnum):
    NONE = "none"
    WARN_85 = "warn_85"
    LIMIT_100 = "limit_100"


class EntitlementSnapshot(Base):
    """Monotonically versioned, Ed25519-signed capability snapshot verified offline by App Workspace."""

    __tablename__ = "entitlement_snapshots"
    __table_args__ = (
        sa.UniqueConstraint(
            "workspace_id", "snapshot_version", name="uq_workspace_snapshot_version"
        ),
    )

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    workspace_id: Mapped[str] = mapped_column(
        sa.String(36),
        sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    snapshot_version: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=1)
    plan_code: Mapped[str] = mapped_column(sa.String(32), nullable=False)
    plan_version: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=1)
    status: Mapped[str] = mapped_column(sa.String(32), nullable=False)
    read_only_mode: Mapped[bool] = mapped_column(sa.Boolean, nullable=False, default=False)
    seat_limit: Mapped[int] = mapped_column(sa.Integer, nullable=False)
    storage_quota_bytes: Mapped[int] = mapped_column(sa.BigInteger, nullable=False)
    features_json: Mapped[dict[str, bool]] = mapped_column(
        JSONBType, nullable=False, default=dict
    )
    claims_json: Mapped[dict[str, Any]] = mapped_column(
        JSONBType, nullable=False, default=dict
    )
    capability_token_jwt: Mapped[str] = mapped_column(sa.Text, nullable=False)
    issued_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )
    expires_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False
    )


class EntitlementOverride(Base):
    """Time-bounded admin overrides (e.g., temporary +200 GB or OCR toggle) that auto-revert on expiry."""

    __tablename__ = "entitlement_overrides"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    workspace_id: Mapped[str] = mapped_column(
        sa.String(36),
        sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    override_type: Mapped[str] = mapped_column(sa.String(32), nullable=False)
    override_key: Mapped[str] = mapped_column(sa.String(64), nullable=False)
    override_value_json: Mapped[dict[str, Any]] = mapped_column(
        JSONBType, nullable=False, default=dict
    )
    reason: Mapped[str] = mapped_column(sa.Text, nullable=False)
    expires_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True, index=True
    )
    revoked_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    created_by_admin_id: Mapped[str | None] = mapped_column(
        sa.String(36), sa.ForeignKey("admin_users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )


class WorkspaceUsageMetric(Base):
    """Latest usage telemetry reported periodically by the App Workspace node."""

    __tablename__ = "workspace_usage_metrics"

    workspace_id: Mapped[str] = mapped_column(
        sa.String(36),
        sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
        primary_key=True,
    )
    storage_used_bytes: Mapped[int] = mapped_column(sa.BigInteger, nullable=False, default=0)
    file_count: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=0)
    active_users_30d: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=0)
    ocr_pages_month: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=0)
    ai_queries_month: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=0)
    storage_pct: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=0)
    last_alert_level: Mapped[str] = mapped_column(
        sa.String(24), nullable=False, default=UsageAlertLevel.NONE.value
    )
    reported_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )
