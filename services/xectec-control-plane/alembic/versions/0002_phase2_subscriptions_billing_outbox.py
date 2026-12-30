"""Phase 2: subscriptions, Ed25519 entitlements, usage telemetry, billing & outbox.

Revision ID: 0002_phase2_subs_billing
Revises: 0001_phase1_core
Create Date: 2026-12-29
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import CITEXT, JSONB

revision: str = "0002_phase2_subs_billing"
down_revision: str | None = "0001_phase1_core"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _citext() -> sa.types.TypeEngine:
    return sa.String(255).with_variant(CITEXT(), "postgresql")


def _jsonb() -> sa.types.TypeEngine:
    return sa.JSON().with_variant(JSONB(), "postgresql")


def upgrade() -> None:
    op.create_table(
        "subscriptions",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("workspace_id", sa.String(36), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("plan_id", sa.String(36), sa.ForeignKey("plans.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("plan_version_id", sa.String(36), sa.ForeignKey("plan_versions.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("billing_cycle", sa.String(24), nullable=False, server_default="yearly"),
        sa.Column("payment_mode", sa.String(32), nullable=False, server_default="manual_invoice"),
        sa.Column("currency_code", sa.String(8), nullable=False, server_default="THB"),
        sa.Column("seat_count", sa.Integer(), nullable=False, server_default="2"),
        sa.Column("status", sa.String(32), nullable=False, server_default="pending_payment"),
        sa.Column("trial_ends_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("period_start_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("period_end_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("contract_end_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("grace_ends_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("cancel_at_period_end", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_subscriptions_workspace_id", "subscriptions", ["workspace_id"])
    op.create_index("ix_subscriptions_plan_id", "subscriptions", ["plan_id"])
    op.create_index("ix_subscriptions_status", "subscriptions", ["status"])
    op.create_index("ix_subscriptions_trial_ends_at", "subscriptions", ["trial_ends_at"])
    op.create_index("ix_subscriptions_period_end_at", "subscriptions", ["period_end_at"])
    op.create_index("ix_subscriptions_grace_ends_at", "subscriptions", ["grace_ends_at"])

    op.create_table(
        "subscription_events",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("subscription_id", sa.String(36), sa.ForeignKey("subscriptions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("workspace_id", sa.String(36), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("event_type", sa.String(64), nullable=False),
        sa.Column("from_status", sa.String(32), nullable=True),
        sa.Column("to_status", sa.String(32), nullable=True),
        sa.Column("actor_type", sa.String(24), nullable=False),
        sa.Column("actor_id", sa.String(64), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("metadata_json", _jsonb(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_subscription_events_subscription_id", "subscription_events", ["subscription_id"])
    op.create_index("ix_subscription_events_workspace_id", "subscription_events", ["workspace_id"])
    op.create_index("ix_subscription_events_event_type", "subscription_events", ["event_type"])
    op.create_index("ix_subscription_events_created_at", "subscription_events", ["created_at"])

    op.create_table(
        "sales_inquiries",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("full_name", sa.String(160), nullable=False),
        sa.Column("work_email", _citext(), nullable=False),
        sa.Column("phone", sa.String(40), nullable=True),
        sa.Column("organization_name", sa.String(180), nullable=False),
        sa.Column("country_code", sa.String(8), nullable=False, server_default="TH"),
        sa.Column("plan_code", sa.String(32), nullable=False, server_default="gold"),
        sa.Column("estimated_users", sa.Integer(), nullable=False, server_default="10"),
        sa.Column("billing_cycle", sa.String(24), nullable=False, server_default="yearly"),
        sa.Column("currency_code", sa.String(8), nullable=False, server_default="THB"),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("status", sa.String(24), nullable=False, server_default="new"),
        sa.Column("converted_workspace_id", sa.String(36), sa.ForeignKey("workspaces.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_sales_inquiries_work_email", "sales_inquiries", ["work_email"])
    op.create_index("ix_sales_inquiries_status", "sales_inquiries", ["status"])

    op.create_table(
        "entitlement_snapshots",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("workspace_id", sa.String(36), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("snapshot_version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("plan_code", sa.String(32), nullable=False),
        sa.Column("plan_version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column("read_only_mode", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("seat_limit", sa.Integer(), nullable=False),
        sa.Column("storage_quota_bytes", sa.BigInteger(), nullable=False),
        sa.Column("features_json", _jsonb(), nullable=False),
        sa.Column("claims_json", _jsonb(), nullable=False),
        sa.Column("capability_token_jwt", sa.Text(), nullable=False),
        sa.Column("issued_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("workspace_id", "snapshot_version", name="uq_workspace_snapshot_version"),
    )
    op.create_index("ix_entitlement_snapshots_workspace_id", "entitlement_snapshots", ["workspace_id"])

    op.create_table(
        "entitlement_overrides",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("workspace_id", sa.String(36), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("override_type", sa.String(32), nullable=False),
        sa.Column("override_key", sa.String(64), nullable=False),
        sa.Column("override_value_json", _jsonb(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by_admin_id", sa.String(36), sa.ForeignKey("admin_users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_entitlement_overrides_workspace_id", "entitlement_overrides", ["workspace_id"])
    op.create_index("ix_entitlement_overrides_expires_at", "entitlement_overrides", ["expires_at"])

    op.create_table(
        "workspace_usage_metrics",
        sa.Column("workspace_id", sa.String(36), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("storage_used_bytes", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("file_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("active_users_30d", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("ocr_pages_month", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("ai_queries_month", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("storage_pct", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_alert_level", sa.String(24), nullable=False, server_default="none"),
        sa.Column("reported_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "invoices",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("invoice_number", sa.String(32), nullable=False, unique=True),
        sa.Column("workspace_id", sa.String(36), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("subscription_id", sa.String(36), sa.ForeignKey("subscriptions.id", ondelete="SET NULL"), nullable=True),
        sa.Column("invoice_type", sa.String(24), nullable=False, server_default="initial"),
        sa.Column("plan_code", sa.String(32), nullable=False),
        sa.Column("plan_version_id", sa.String(36), sa.ForeignKey("plan_versions.id", ondelete="SET NULL"), nullable=True),
        sa.Column("billing_cycle", sa.String(24), nullable=False),
        sa.Column("seat_count", sa.Integer(), nullable=False),
        sa.Column("currency_code", sa.String(8), nullable=False, server_default="THB"),
        sa.Column("subtotal_minor", sa.BigInteger(), nullable=False),
        sa.Column("tax_name", sa.String(32), nullable=False, server_default="VAT"),
        sa.Column("tax_rate_bps", sa.Integer(), nullable=False, server_default="700"),
        sa.Column("tax_minor", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("total_minor", sa.BigInteger(), nullable=False),
        sa.Column("amount_paid_minor", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(24), nullable=False, server_default="open"),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_invoices_invoice_number", "invoices", ["invoice_number"])
    op.create_index("ix_invoices_workspace_id", "invoices", ["workspace_id"])
    op.create_index("ix_invoices_status", "invoices", ["status"])

    op.create_table(
        "invoice_lines",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("invoice_id", sa.String(36), sa.ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False),
        sa.Column("description", sa.String(255), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("unit_price_minor", sa.BigInteger(), nullable=False),
        sa.Column("amount_minor", sa.BigInteger(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_index("ix_invoice_lines_invoice_id", "invoice_lines", ["invoice_id"])

    op.create_table(
        "payments",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("invoice_id", sa.String(36), sa.ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False),
        sa.Column("method", sa.String(32), nullable=False, server_default="bank_transfer"),
        sa.Column("transaction_ref", sa.String(128), nullable=False),
        sa.Column("submitted_minor", sa.BigInteger(), nullable=False),
        sa.Column("received_minor", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("transfer_date", sa.String(32), nullable=False),
        sa.Column("payer_note", sa.Text(), nullable=True),
        sa.Column("submitted_by_actor", sa.String(80), nullable=False),
        sa.Column("status", sa.String(32), nullable=False, server_default="pending_verification"),
        sa.Column("verified_by_admin_id", sa.String(36), sa.ForeignKey("admin_users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("verified_by_actor", sa.String(80), nullable=True),
        sa.Column("verification_note", sa.Text(), nullable=True),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "verified_by_actor IS NULL OR submitted_by_actor <> verified_by_actor",
            name="ck_payments_maker_checker",
        ),
    )
    op.create_index("ix_payments_invoice_id", "payments", ["invoice_id"])
    op.create_index("ix_payments_transaction_ref", "payments", ["transaction_ref"])
    op.create_index("ix_payments_status", "payments", ["status"])
    op.create_index(
        "uq_payments_active_tx_ref",
        "payments",
        ["transaction_ref"],
        unique=True,
        sqlite_where=sa.text("status IN ('pending_verification', 'settled', 'short_paid')"),
        postgresql_where=sa.text("status IN ('pending_verification', 'settled', 'short_paid')"),
    )

    op.create_table(
        "credit_notes",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("credit_note_number", sa.String(32), nullable=False, unique=True),
        sa.Column("invoice_id", sa.String(36), sa.ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False),
        sa.Column("workspace_id", sa.String(36), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("currency_code", sa.String(8), nullable=False, server_default="THB"),
        sa.Column("amount_minor", sa.BigInteger(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("issued_by_admin_id", sa.String(36), sa.ForeignKey("admin_users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_credit_notes_credit_note_number", "credit_notes", ["credit_note_number"])
    op.create_index("ix_credit_notes_invoice_id", "credit_notes", ["invoice_id"])
    op.create_index("ix_credit_notes_workspace_id", "credit_notes", ["workspace_id"])

    op.create_table(
        "webhook_events",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("provider", sa.String(32), nullable=False),
        sa.Column("external_event_id", sa.String(128), nullable=False),
        sa.Column("event_type", sa.String(80), nullable=False),
        sa.Column("payload_json", _jsonb(), nullable=False),
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("provider", "external_event_id", name="uq_webhook_provider_event"),
    )

    op.create_table(
        "outbox_events",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("workspace_id", sa.String(36), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("app_node_id", sa.String(36), sa.ForeignKey("app_nodes.id", ondelete="SET NULL"), nullable=True),
        sa.Column("event_type", sa.String(64), nullable=False),
        sa.Column("idempotency_key", sa.String(128), nullable=False, unique=True),
        sa.Column("payload_json", _jsonb(), nullable=False),
        sa.Column("status", sa.String(24), nullable=False, server_default="pending"),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("max_attempts", sa.Integer(), nullable=False, server_default="6"),
        sa.Column("next_retry_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_outbox_events_workspace_id", "outbox_events", ["workspace_id"])
    op.create_index("ix_outbox_events_app_node_id", "outbox_events", ["app_node_id"])
    op.create_index("ix_outbox_events_event_type", "outbox_events", ["event_type"])
    op.create_index("ix_outbox_events_status", "outbox_events", ["status"])
    op.create_index("ix_outbox_events_next_retry_at", "outbox_events", ["next_retry_at"])


def downgrade() -> None:
    for tbl in (
        "outbox_events",
        "webhook_events",
        "credit_notes",
        "payments",
        "invoice_lines",
        "invoices",
        "workspace_usage_metrics",
        "entitlement_overrides",
        "entitlement_snapshots",
        "sales_inquiries",
        "subscription_events",
        "subscriptions",
    ):
        op.drop_table(tbl)
