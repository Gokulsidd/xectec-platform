from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from typing import Any

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column, relationship

from xectec_cp.core.db import Base, JSONBType, utcnow
from xectec_cp.core.ids import new_uuid7


class InvoiceType(StrEnum):
    INITIAL = "initial"
    UPGRADE = "upgrade"
    SEAT_ADDON = "seat_addon"
    RENEWAL = "renewal"
    CUSTOM = "custom"


class InvoiceStatus(StrEnum):
    OPEN = "open"
    PARTIALLY_PAID = "partially_paid"
    PAID = "paid"
    VOIDED = "voided"


class PaymentMethod(StrEnum):
    BANK_TRANSFER = "bank_transfer"
    PROMPTPAY = "promptpay"
    CORPORATE_PO = "corporate_po"
    GATEWAY = "gateway"


class PaymentStatus(StrEnum):
    PENDING_VERIFICATION = "pending_verification"
    SETTLED = "settled"
    SHORT_PAID = "short_paid"
    INFO_REQUESTED = "info_requested"
    REJECTED = "rejected"


class Invoice(Base):
    """Immutable tax-compliant AR invoice managed by sequential Invoice Number & ID (no S3 required)."""

    __tablename__ = "invoices"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    invoice_number: Mapped[str] = mapped_column(
        sa.String(32), unique=True, index=True, nullable=False
    )
    workspace_id: Mapped[str] = mapped_column(
        sa.String(36),
        sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    subscription_id: Mapped[str | None] = mapped_column(
        sa.String(36),
        sa.ForeignKey("subscriptions.id", ondelete="SET NULL"),
        nullable=True,
    )
    invoice_type: Mapped[str] = mapped_column(
        sa.String(24), nullable=False, default=InvoiceType.INITIAL.value
    )
    plan_code: Mapped[str] = mapped_column(sa.String(32), nullable=False)
    plan_version_id: Mapped[str | None] = mapped_column(
        sa.String(36), sa.ForeignKey("plan_versions.id", ondelete="SET NULL"), nullable=True
    )
    billing_cycle: Mapped[str] = mapped_column(sa.String(24), nullable=False)
    seat_count: Mapped[int] = mapped_column(sa.Integer, nullable=False)
    currency_code: Mapped[str] = mapped_column(sa.String(8), nullable=False, default="THB")
    subtotal_minor: Mapped[int] = mapped_column(sa.BigInteger, nullable=False)
    tax_name: Mapped[str] = mapped_column(sa.String(32), nullable=False, default="VAT")
    tax_rate_bps: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=700)
    tax_minor: Mapped[int] = mapped_column(sa.BigInteger, nullable=False, default=0)
    total_minor: Mapped[int] = mapped_column(sa.BigInteger, nullable=False)
    amount_paid_minor: Mapped[int] = mapped_column(sa.BigInteger, nullable=False, default=0)
    status: Mapped[str] = mapped_column(
        sa.String(24), nullable=False, default=InvoiceStatus.OPEN.value, index=True
    )
    notes: Mapped[str | None] = mapped_column(sa.Text, nullable=True)
    due_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), nullable=False)
    paid_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    version: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )

    lines: Mapped[list[InvoiceLine]] = relationship(
        back_populates="invoice", cascade="all, delete-orphan"
    )
    payments: Mapped[list[Payment]] = relationship(
        back_populates="invoice", cascade="all, delete-orphan"
    )


class InvoiceLine(Base):
    __tablename__ = "invoice_lines"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    invoice_id: Mapped[str] = mapped_column(
        sa.String(36),
        sa.ForeignKey("invoices.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    description: Mapped[str] = mapped_column(sa.String(255), nullable=False)
    quantity: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=1)
    unit_price_minor: Mapped[int] = mapped_column(sa.BigInteger, nullable=False)
    amount_minor: Mapped[int] = mapped_column(sa.BigInteger, nullable=False)
    sort_order: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=0)

    invoice: Mapped[Invoice] = relationship(back_populates="lines")


class Payment(Base):
    """Payment reference record with DB-level Maker-Checker & active unique transaction_ref."""

    __tablename__ = "payments"
    __table_args__ = (
        sa.CheckConstraint(
            "verified_by_actor IS NULL OR submitted_by_actor <> verified_by_actor",
            name="ck_payments_maker_checker",
        ),
        sa.Index(
            "uq_payments_active_tx_ref",
            "transaction_ref",
            unique=True,
            sqlite_where=sa.text(
                "status IN ('pending_verification', 'settled', 'short_paid')"
            ),
            postgresql_where=sa.text(
                "status IN ('pending_verification', 'settled', 'short_paid')"
            ),
        ),
    )

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    invoice_id: Mapped[str] = mapped_column(
        sa.String(36),
        sa.ForeignKey("invoices.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    method: Mapped[str] = mapped_column(
        sa.String(32), nullable=False, default=PaymentMethod.BANK_TRANSFER.value
    )
    transaction_ref: Mapped[str] = mapped_column(sa.String(128), index=True, nullable=False)
    submitted_minor: Mapped[int] = mapped_column(sa.BigInteger, nullable=False)
    received_minor: Mapped[int] = mapped_column(sa.BigInteger, nullable=False, default=0)
    transfer_date: Mapped[str] = mapped_column(sa.String(32), nullable=False)
    payer_note: Mapped[str | None] = mapped_column(sa.Text, nullable=True)
    submitted_by_actor: Mapped[str] = mapped_column(sa.String(80), nullable=False)
    status: Mapped[str] = mapped_column(
        sa.String(32),
        nullable=False,
        default=PaymentStatus.PENDING_VERIFICATION.value,
        index=True,
    )
    verified_by_admin_id: Mapped[str | None] = mapped_column(
        sa.String(36), sa.ForeignKey("admin_users.id", ondelete="SET NULL"), nullable=True
    )
    verified_by_actor: Mapped[str | None] = mapped_column(sa.String(80), nullable=True)
    verification_note: Mapped[str | None] = mapped_column(sa.Text, nullable=True)
    verified_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )

    invoice: Mapped[Invoice] = relationship(back_populates="payments")


class CreditNote(Base):
    __tablename__ = "credit_notes"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    credit_note_number: Mapped[str] = mapped_column(
        sa.String(32), unique=True, index=True, nullable=False
    )
    invoice_id: Mapped[str] = mapped_column(
        sa.String(36),
        sa.ForeignKey("invoices.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    workspace_id: Mapped[str] = mapped_column(
        sa.String(36),
        sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    currency_code: Mapped[str] = mapped_column(sa.String(8), nullable=False, default="THB")
    amount_minor: Mapped[int] = mapped_column(sa.BigInteger, nullable=False)
    reason: Mapped[str] = mapped_column(sa.Text, nullable=False)
    issued_by_admin_id: Mapped[str | None] = mapped_column(
        sa.String(36), sa.ForeignKey("admin_users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )


class WebhookEvent(Base):
    """Idempotent inbox for future online payment gateway webhooks (Stripe / Omise / Razorpay)."""

    __tablename__ = "webhook_events"
    __table_args__ = (
        sa.UniqueConstraint("provider", "external_event_id", name="uq_webhook_provider_event"),
    )

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    provider: Mapped[str] = mapped_column(sa.String(32), nullable=False)
    external_event_id: Mapped[str] = mapped_column(sa.String(128), nullable=False)
    event_type: Mapped[str] = mapped_column(sa.String(80), nullable=False)
    payload_json: Mapped[dict[str, Any]] = mapped_column(
        JSONBType, nullable=False, default=dict
    )
    processed_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )
