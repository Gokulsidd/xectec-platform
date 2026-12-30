from __future__ import annotations

from datetime import datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column, relationship

from xectec_cp.core.db import Base, JSONBType, utcnow
from xectec_cp.core.ids import new_uuid7


class Plan(Base):
    """Canonical plan family (free, bronze, silver, gold)."""

    __tablename__ = "plans"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    code: Mapped[str] = mapped_column(sa.String(32), unique=True, index=True, nullable=False)
    display_order: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=0)
    is_public: Mapped[bool] = mapped_column(sa.Boolean, nullable=False, default=True)
    is_active: Mapped[bool] = mapped_column(sa.Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    versions: Mapped[list[PlanVersion]] = relationship(
        back_populates="plan", cascade="all, delete-orphan"
    )


class PlanVersion(Base):
    """Immutable versioned plan snapshot so pricing/feature edits never break active contracts."""

    __tablename__ = "plan_versions"
    __table_args__ = (
        sa.UniqueConstraint("plan_id", "version_number", name="uq_plan_version_num"),
    )

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    plan_id: Mapped[str] = mapped_column(
        sa.String(36), sa.ForeignKey("plans.id", ondelete="CASCADE"), index=True, nullable=False
    )
    version_number: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=1)
    is_current: Mapped[bool] = mapped_column(
        sa.Boolean, nullable=False, default=True, index=True
    )
    name: Mapped[str] = mapped_column(sa.String(80), nullable=False)
    badge: Mapped[str | None] = mapped_column(sa.String(48), nullable=True)
    accent: Mapped[str] = mapped_column(sa.String(32), nullable=False)
    tagline: Mapped[str] = mapped_column(sa.String(280), nullable=False)

    price_mode: Mapped[str] = mapped_column(sa.String(24), nullable=False)  # free | per_user | starting_at
    free_label: Mapped[str | None] = mapped_column(sa.String(64), nullable=True)
    price_prefix: Mapped[str | None] = mapped_column(sa.String(32), nullable=True)
    unit_label: Mapped[str] = mapped_column(sa.String(32), nullable=False, default="/user/mo")
    savings_badge: Mapped[str | None] = mapped_column(sa.String(32), nullable=True)
    billing_note: Mapped[str] = mapped_column(sa.String(160), nullable=False, default="")

    min_users: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=1)
    max_users: Mapped[int | None] = mapped_column(sa.Integer, nullable=True)
    seat_label: Mapped[str] = mapped_column(sa.String(64), nullable=False)

    storage_label: Mapped[str] = mapped_column(sa.String(48), nullable=False)
    storage_quota_bytes: Mapped[int] = mapped_column(sa.BigInteger, nullable=False)
    term_note: Mapped[str] = mapped_column(sa.String(80), nullable=False)
    min_term_months: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=0)
    trial_days: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=0)

    popular: Mapped[bool] = mapped_column(sa.Boolean, nullable=False, default=False)
    cta_label: Mapped[str] = mapped_column(sa.String(64), nullable=False)
    cta_action: Mapped[str] = mapped_column(sa.String(24), nullable=False)  # signup | sales
    highlights_heading: Mapped[str] = mapped_column(sa.String(80), nullable=False)
    highlights_json: Mapped[list[str]] = mapped_column(
        JSONBType, nullable=False, default=list
    )
    features_json: Mapped[dict[str, bool]] = mapped_column(
        JSONBType, nullable=False, default=dict
    )
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )

    plan: Mapped[Plan] = relationship(back_populates="versions")
    prices: Mapped[list[PlanPrice]] = relationship(
        back_populates="plan_version", cascade="all, delete-orphan"
    )


class PlanPrice(Base):
    """Multi-currency integer minor unit price entries (satang / paise / cents)."""

    __tablename__ = "plan_prices"
    __table_args__ = (
        sa.UniqueConstraint(
            "plan_version_id", "currency_code", name="uq_plan_price_currency"
        ),
    )

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    plan_version_id: Mapped[str] = mapped_column(
        sa.String(36),
        sa.ForeignKey("plan_versions.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    currency_code: Mapped[str] = mapped_column(sa.String(8), nullable=False, index=True)
    monthly_minor: Mapped[int] = mapped_column(sa.BigInteger, nullable=False, default=0)
    yearly_minor: Mapped[int] = mapped_column(sa.BigInteger, nullable=False, default=0)

    plan_version: Mapped[PlanVersion] = relationship(back_populates="prices")


class TaxRule(Base):
    """Country tax rates stored in basis points (700 = 7.00%, 1800 = 18.00%)."""

    __tablename__ = "tax_rules"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    country_code: Mapped[str] = mapped_column(sa.String(8), unique=True, nullable=False)
    currency_code: Mapped[str] = mapped_column(sa.String(8), nullable=False)
    tax_name: Mapped[str] = mapped_column(sa.String(32), nullable=False)
    rate_bps: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=0)
    is_active: Mapped[bool] = mapped_column(sa.Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class CatalogPresentation(Base):
    """DB-stored marketing hero, comparison matrix categories, and FAQs (no disk plans.json)."""

    __tablename__ = "catalog_presentation"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    key: Mapped[str] = mapped_column(sa.String(32), unique=True, nullable=False, default="default")
    version_label: Mapped[str] = mapped_column(sa.String(32), nullable=False, default="1.0.0")
    brand_json: Mapped[dict[str, Any]] = mapped_column(JSONBType, nullable=False, default=dict)
    billing_json: Mapped[dict[str, Any]] = mapped_column(JSONBType, nullable=False, default=dict)
    hero_json: Mapped[dict[str, Any]] = mapped_column(JSONBType, nullable=False, default=dict)
    footnote: Mapped[str] = mapped_column(sa.Text, nullable=False, default="")
    matrix_categories_json: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONBType, nullable=False, default=list
    )
    faqs_json: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONBType, nullable=False, default=list
    )
    updated_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )
