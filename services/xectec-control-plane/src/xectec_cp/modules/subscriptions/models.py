from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from typing import Any

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from xectec_cp.core.db import Base, CitextType, JSONBType, utcnow
from xectec_cp.core.ids import new_uuid7


class BillingCycle(StrEnum):
    MONTHLY = "monthly"
    YEARLY = "yearly"


class PaymentMode(StrEnum):
    SYSTEM_FREE = "system_free"
    SYSTEM_TRIAL = "system_trial"
    MANUAL_INVOICE = "manual_invoice"
    GATEWAY = "gateway"


class SubscriptionStatus(StrEnum):
    QUEUED_REGISTRATION = "queued_registration"
    PENDING_PAYMENT = "pending_payment"
    TRIALING = "trialing"
    TRIAL_EXPIRED = "trial_expired"
    ACTIVE = "active"
    PAST_DUE = "past_due"
    GRACE_READ_ONLY = "grace_read_only"
    SUSPENDED = "suspended"
    REJECTED = "rejected"
    CANCELLED = "cancelled"
    EXPIRED = "expired"


class InquiryStatus(StrEnum):
    NEW = "new"
    CONTACTED = "contacted"
    CONVERTED = "converted"
    CLOSED = "closed"


class Subscription(Base):
    """Authoritative subscription state machine for a workspace."""

    __tablename__ = "subscriptions"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    workspace_id: Mapped[str] = mapped_column(
        sa.String(36),
        sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    plan_id: Mapped[str] = mapped_column(
        sa.String(36),
        sa.ForeignKey("plans.id", ondelete="RESTRICT"),
        index=True,
        nullable=False,
    )
    plan_version_id: Mapped[str] = mapped_column(
        sa.String(36),
        sa.ForeignKey("plan_versions.id", ondelete="RESTRICT"),
        nullable=False,
    )
    billing_cycle: Mapped[str] = mapped_column(
        sa.String(24), nullable=False, default=BillingCycle.YEARLY.value
    )
    payment_mode: Mapped[str] = mapped_column(
        sa.String(32), nullable=False, default=PaymentMode.MANUAL_INVOICE.value
    )
    currency_code: Mapped[str] = mapped_column(sa.String(8), nullable=False, default="THB")
    seat_count: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=2)
    status: Mapped[str] = mapped_column(
        sa.String(32),
        nullable=False,
        default=SubscriptionStatus.PENDING_PAYMENT.value,
        index=True,
    )
    trial_ends_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True, index=True
    )
    period_start_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    period_end_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True, index=True
    )
    contract_end_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    grace_ends_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True, index=True
    )
    cancel_at_period_end: Mapped[bool] = mapped_column(
        sa.Boolean, nullable=False, default=False
    )
    version: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class SubscriptionEvent(Base):
    """Immutable ledger of every subscription state transition & control override."""

    __tablename__ = "subscription_events"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    subscription_id: Mapped[str] = mapped_column(
        sa.String(36),
        sa.ForeignKey("subscriptions.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    workspace_id: Mapped[str] = mapped_column(
        sa.String(36),
        sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    event_type: Mapped[str] = mapped_column(sa.String(64), nullable=False, index=True)
    from_status: Mapped[str | None] = mapped_column(sa.String(32), nullable=True)
    to_status: Mapped[str | None] = mapped_column(sa.String(32), nullable=True)
    actor_type: Mapped[str] = mapped_column(sa.String(24), nullable=False)
    actor_id: Mapped[str] = mapped_column(sa.String(64), nullable=False)
    reason: Mapped[str | None] = mapped_column(sa.Text, nullable=True)
    metadata_json: Mapped[dict[str, Any]] = mapped_column(
        JSONBType, nullable=False, default=dict
    )
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow, index=True
    )


class SalesInquiry(Base):
    """Gold / Enterprise institutional lead intake converted in 1 click by Admin."""

    __tablename__ = "sales_inquiries"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    full_name: Mapped[str] = mapped_column(sa.String(160), nullable=False)
    work_email: Mapped[str] = mapped_column(CitextType, index=True, nullable=False)
    phone: Mapped[str | None] = mapped_column(sa.String(40), nullable=True)
    organization_name: Mapped[str] = mapped_column(sa.String(180), nullable=False)
    country_code: Mapped[str] = mapped_column(sa.String(8), nullable=False, default="TH")
    plan_code: Mapped[str] = mapped_column(sa.String(32), nullable=False, default="gold")
    estimated_users: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=10)
    billing_cycle: Mapped[str] = mapped_column(sa.String(24), nullable=False, default="yearly")
    currency_code: Mapped[str] = mapped_column(sa.String(8), nullable=False, default="THB")
    notes: Mapped[str | None] = mapped_column(sa.Text, nullable=True)
    status: Mapped[str] = mapped_column(
        sa.String(24), nullable=False, default=InquiryStatus.NEW.value, index=True
    )
    converted_workspace_id: Mapped[str | None] = mapped_column(
        sa.String(36), sa.ForeignKey("workspaces.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )
