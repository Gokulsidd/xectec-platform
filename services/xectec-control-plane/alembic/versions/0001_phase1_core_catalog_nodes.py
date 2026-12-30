"""Phase 1 core schema: identity, catalog, app_nodes, tenants, governance.

Revision ID: 0001_phase1_core
Revises:
Create Date: 2026-12-29
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import CITEXT, JSONB

revision: str = "0001_phase1_core"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _citext() -> sa.types.TypeEngine:
    return sa.String(255).with_variant(CITEXT(), "postgresql")


def _jsonb() -> sa.types.TypeEngine:
    return sa.JSON().with_variant(JSONB(), "postgresql")


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("CREATE EXTENSION IF NOT EXISTS citext")

    op.create_table(
        "audit_logs",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("actor_type", sa.String(24), nullable=False),
        sa.Column("actor_id", sa.String(64), nullable=False),
        sa.Column("action", sa.String(96), nullable=False),
        sa.Column("target_type", sa.String(48), nullable=False),
        sa.Column("target_id", sa.String(64), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("before_json", _jsonb(), nullable=True),
        sa.Column("after_json", _jsonb(), nullable=True),
        sa.Column("request_id", sa.String(64), nullable=True),
        sa.Column("ip_address", sa.String(64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_audit_logs_actor_type", "audit_logs", ["actor_type"])
    op.create_index("ix_audit_logs_actor_id", "audit_logs", ["actor_id"])
    op.create_index("ix_audit_logs_action", "audit_logs", ["action"])
    op.create_index("ix_audit_logs_target_type", "audit_logs", ["target_type"])
    op.create_index("ix_audit_logs_target_id", "audit_logs", ["target_id"])
    op.create_index("ix_audit_logs_created_at", "audit_logs", ["created_at"])

    op.create_table(
        "idempotency_keys",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("key", sa.String(128), nullable=False),
        sa.Column("scope", sa.String(128), nullable=False),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("status_code", sa.Integer(), nullable=False),
        sa.Column("response_json", _jsonb(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("key", "scope", name="uq_idempotency_key_scope"),
    )
    op.create_index("ix_idempotency_keys_expires_at", "idempotency_keys", ["expires_at"])

    op.create_table(
        "users",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("email", _citext(), nullable=False, unique=True),
        sa.Column("ms_oid", sa.String(64), nullable=True, unique=True),
        sa.Column("ms_tid", sa.String(64), nullable=True),
        sa.Column("full_name", sa.String(160), nullable=False, server_default=""),
        sa.Column("phone", sa.String(40), nullable=True),
        sa.Column("is_ms_verified", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_email_verified", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("status", sa.String(24), nullable=False, server_default="active"),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_users_email", "users", ["email"])
    op.create_index("ix_users_ms_oid", "users", ["ms_oid"])

    op.create_table(
        "otp_challenges",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("email", _citext(), nullable=False),
        sa.Column("code_hash", sa.String(128), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_otp_challenges_email", "otp_challenges", ["email"])

    op.create_table(
        "refresh_sessions",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("actor_type", sa.String(24), nullable=False),
        sa.Column("actor_id", sa.String(36), nullable=False),
        sa.Column("family_id", sa.String(36), nullable=False),
        sa.Column("token_hash", sa.String(128), nullable=False, unique=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_refresh_sessions_actor_type", "refresh_sessions", ["actor_type"])
    op.create_index("ix_refresh_sessions_actor_id", "refresh_sessions", ["actor_id"])
    op.create_index("ix_refresh_sessions_family_id", "refresh_sessions", ["family_id"])

    op.create_table(
        "admin_users",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("email", _citext(), nullable=False, unique=True),
        sa.Column("full_name", sa.String(160), nullable=False),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("role", sa.String(32), nullable=False, server_default="ops_admin"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_admin_users_email", "admin_users", ["email"])

    op.create_table(
        "app_nodes",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("code", sa.String(48), nullable=False, unique=True),
        sa.Column("display_name", sa.String(140), nullable=False),
        sa.Column("region_code", sa.String(16), nullable=False),
        sa.Column("launch_url", sa.String(255), nullable=False),
        sa.Column("bridge_api_url", sa.String(255), nullable=False),
        sa.Column("bridge_secret_ref", sa.String(128), nullable=False, server_default="default"),
        sa.Column("max_tenants", sa.Integer(), nullable=False, server_default="50"),
        sa.Column("max_users", sa.Integer(), nullable=False, server_default="2500"),
        sa.Column("active_tenants", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(24), nullable=False, server_default="active"),
        sa.Column("is_self_serve_eligible", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_app_nodes_code", "app_nodes", ["code"])
    op.create_index("ix_app_nodes_region_code", "app_nodes", ["region_code"])
    op.create_index("ix_app_nodes_status", "app_nodes", ["status"])

    op.create_table(
        "plans",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("code", sa.String(32), nullable=False, unique=True),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_public", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_plans_code", "plans", ["code"])

    op.create_table(
        "plan_versions",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("plan_id", sa.String(36), sa.ForeignKey("plans.id", ondelete="CASCADE"), nullable=False),
        sa.Column("version_number", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("is_current", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("badge", sa.String(48), nullable=True),
        sa.Column("accent", sa.String(32), nullable=False),
        sa.Column("tagline", sa.String(280), nullable=False),
        sa.Column("price_mode", sa.String(24), nullable=False),
        sa.Column("free_label", sa.String(64), nullable=True),
        sa.Column("price_prefix", sa.String(32), nullable=True),
        sa.Column("unit_label", sa.String(32), nullable=False, server_default="/user/mo"),
        sa.Column("savings_badge", sa.String(32), nullable=True),
        sa.Column("billing_note", sa.String(160), nullable=False, server_default=""),
        sa.Column("min_users", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("max_users", sa.Integer(), nullable=True),
        sa.Column("seat_label", sa.String(64), nullable=False),
        sa.Column("storage_label", sa.String(48), nullable=False),
        sa.Column("storage_quota_bytes", sa.BigInteger(), nullable=False),
        sa.Column("term_note", sa.String(80), nullable=False),
        sa.Column("min_term_months", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("trial_days", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("popular", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("cta_label", sa.String(64), nullable=False),
        sa.Column("cta_action", sa.String(24), nullable=False),
        sa.Column("highlights_heading", sa.String(80), nullable=False),
        sa.Column("highlights_json", _jsonb(), nullable=False),
        sa.Column("features_json", _jsonb(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("plan_id", "version_number", name="uq_plan_version_num"),
    )
    op.create_index("ix_plan_versions_plan_id", "plan_versions", ["plan_id"])
    op.create_index("ix_plan_versions_is_current", "plan_versions", ["is_current"])

    op.create_table(
        "plan_prices",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "plan_version_id",
            sa.String(36),
            sa.ForeignKey("plan_versions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("currency_code", sa.String(8), nullable=False),
        sa.Column("monthly_minor", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("yearly_minor", sa.BigInteger(), nullable=False, server_default="0"),
        sa.UniqueConstraint("plan_version_id", "currency_code", name="uq_plan_price_currency"),
    )
    op.create_index("ix_plan_prices_plan_version_id", "plan_prices", ["plan_version_id"])
    op.create_index("ix_plan_prices_currency_code", "plan_prices", ["currency_code"])

    op.create_table(
        "tax_rules",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("country_code", sa.String(8), nullable=False, unique=True),
        sa.Column("currency_code", sa.String(8), nullable=False),
        sa.Column("tax_name", sa.String(32), nullable=False),
        sa.Column("rate_bps", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "catalog_presentation",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("key", sa.String(32), nullable=False, unique=True),
        sa.Column("version_label", sa.String(32), nullable=False),
        sa.Column("brand_json", _jsonb(), nullable=False),
        sa.Column("billing_json", _jsonb(), nullable=False),
        sa.Column("hero_json", _jsonb(), nullable=False),
        sa.Column("footnote", sa.Text(), nullable=False, server_default=""),
        sa.Column("matrix_categories_json", _jsonb(), nullable=False),
        sa.Column("faqs_json", _jsonb(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "organizations",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("name", sa.String(180), nullable=False),
        sa.Column("org_type", sa.String(32), nullable=False, server_default="school"),
        sa.Column("country_code", sa.String(8), nullable=False, server_default="TH"),
        sa.Column("tax_id", sa.String(64), nullable=True),
        sa.Column("billing_address", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "workspaces",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "organization_id",
            sa.String(36),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "app_node_id",
            sa.String(36),
            sa.ForeignKey("app_nodes.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column("deployment_mode", sa.String(24), nullable=False, server_default="shared_cloud"),
        sa.Column("status", sa.String(32), nullable=False, server_default="pending_payment"),
        sa.Column("seat_limit", sa.Integer(), nullable=False, server_default="2"),
        sa.Column("storage_quota_bytes", sa.BigInteger(), nullable=False),
        sa.Column("external_dp_id", sa.String(128), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_workspaces_organization_id", "workspaces", ["organization_id"])
    op.create_index("ix_workspaces_app_node_id", "workspaces", ["app_node_id"])
    op.create_index("ix_workspaces_status", "workspaces", ["status"])

    op.create_table(
        "workspace_memberships",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "workspace_id",
            sa.String(36),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("role", sa.String(24), nullable=False, server_default="member"),
        sa.Column("status", sa.String(24), nullable=False, server_default="active"),
        sa.Column("joined_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("workspace_id", "user_id", name="uq_workspace_user"),
    )
    op.create_index("ix_workspace_memberships_workspace_id", "workspace_memberships", ["workspace_id"])
    op.create_index("ix_workspace_memberships_user_id", "workspace_memberships", ["user_id"])
    op.create_index("ix_workspace_memberships_status", "workspace_memberships", ["status"])

    op.create_table(
        "workspace_invites",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "workspace_id",
            sa.String(36),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("email", _citext(), nullable=False),
        sa.Column("full_name", sa.String(160), nullable=False, server_default=""),
        sa.Column("role", sa.String(24), nullable=False, server_default="member"),
        sa.Column("token_hash", sa.String(128), nullable=False, unique=True),
        sa.Column("status", sa.String(24), nullable=False, server_default="pending"),
        sa.Column(
            "invited_by_user_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_workspace_invites_workspace_id", "workspace_invites", ["workspace_id"])
    op.create_index("ix_workspace_invites_email", "workspace_invites", ["email"])
    op.create_index("ix_workspace_invites_status", "workspace_invites", ["status"])


def downgrade() -> None:
    for tbl in (
        "workspace_invites",
        "workspace_memberships",
        "workspaces",
        "organizations",
        "catalog_presentation",
        "tax_rules",
        "plan_prices",
        "plan_versions",
        "plans",
        "app_nodes",
        "admin_users",
        "refresh_sessions",
        "otp_challenges",
        "users",
        "idempotency_keys",
        "audit_logs",
    ):
        op.drop_table(tbl)
