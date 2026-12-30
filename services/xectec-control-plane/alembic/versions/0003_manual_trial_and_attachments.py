"""Phase 3: simplified registration queue, manual free-trial onboarding, attachments, drop maker-checker.

Revision ID: 0003_manual_trial_attachments
Revises: 0002_phase2_subs_billing
Create Date: 2026-12-30
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003_manual_trial_attachments"
down_revision: str | None = "0002_phase2_subs_billing"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    is_pg = bind.dialect.name == "postgresql"

    # 1. Workspaces onboarding & manual review fields
    op.add_column("workspaces", sa.Column("requested_plan_code", sa.String(32), nullable=True))
    op.add_column("workspaces", sa.Column("contact_phone", sa.String(40), nullable=True))
    op.add_column(
        "workspaces",
        sa.Column("phone_verified", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        "workspaces", sa.Column("phone_verified_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("workspaces", sa.Column("phone_verified_by_admin_id", sa.String(36), nullable=True))
    op.add_column(
        "workspaces", sa.Column("terms_accepted_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("workspaces", sa.Column("trial_days_granted", sa.Integer(), nullable=True))
    op.add_column("workspaces", sa.Column("manual_launch_url", sa.String(512), nullable=True))
    op.add_column("workspaces", sa.Column("onboarding_notes", sa.Text(), nullable=True))
    op.add_column("workspaces", sa.Column("rejected_reason", sa.Text(), nullable=True))

    if is_pg:
        op.create_foreign_key(
            "fk_workspaces_phone_verified_by_admin_id",
            "workspaces",
            "admin_users",
            ["phone_verified_by_admin_id"],
            ["id"],
            ondelete="SET NULL",
        )

    # 2. Invoices manual date & file attachment fields
    op.add_column("invoices", sa.Column("invoice_date", sa.String(32), nullable=True))
    op.add_column("invoices", sa.Column("attachment_path", sa.String(255), nullable=True))
    op.add_column("invoices", sa.Column("attachment_name", sa.String(255), nullable=True))
    op.add_column("invoices", sa.Column("attachment_mime", sa.String(100), nullable=True))
    op.add_column("invoices", sa.Column("attachment_size", sa.Integer(), nullable=True))
    op.add_column("invoices", sa.Column("created_by_admin_id", sa.String(36), nullable=True))

    if is_pg:
        op.create_foreign_key(
            "fk_invoices_created_by_admin_id",
            "invoices",
            "admin_users",
            ["created_by_admin_id"],
            ["id"],
            ondelete="SET NULL",
        )

    # 3. Payments: receipt attachments, nullable transaction_ref / transfer_date, drop maker-checker
    op.add_column("payments", sa.Column("receipt_path", sa.String(255), nullable=True))
    op.add_column("payments", sa.Column("receipt_name", sa.String(255), nullable=True))
    op.add_column("payments", sa.Column("receipt_mime", sa.String(100), nullable=True))
    op.add_column("payments", sa.Column("receipt_size", sa.Integer(), nullable=True))

    if is_pg:
        op.drop_constraint("ck_payments_maker_checker", "payments", type_="check")
        op.alter_column("payments", "transaction_ref", existing_type=sa.String(128), nullable=True)
        op.alter_column("payments", "transfer_date", existing_type=sa.String(32), nullable=True)
        op.drop_index("uq_payments_active_tx_ref", table_name="payments")
        op.create_index(
            "uq_payments_active_tx_ref",
            "payments",
            ["transaction_ref"],
            unique=True,
            postgresql_where=sa.text(
                "transaction_ref IS NOT NULL AND transaction_ref <> '' "
                "AND status IN ('pending_verification', 'settled', 'short_paid')"
            ),
        )
    else:
        with op.batch_alter_table("payments") as batch_op:
            batch_op.drop_constraint("ck_payments_maker_checker", type_="check")
            batch_op.alter_column(
                "transaction_ref", existing_type=sa.String(128), nullable=True
            )
            batch_op.alter_column(
                "transfer_date", existing_type=sa.String(32), nullable=True
            )


def downgrade() -> None:
    bind = op.get_bind()
    is_pg = bind.dialect.name == "postgresql"
    if is_pg:
        op.drop_constraint("fk_invoices_created_by_admin_id", "invoices", type_="foreignkey")
        op.drop_constraint("fk_workspaces_phone_verified_by_admin_id", "workspaces", type_="foreignkey")

    for col in ("receipt_size", "receipt_mime", "receipt_name", "receipt_path"):
        op.drop_column("payments", col)
    for col in (
        "created_by_admin_id",
        "attachment_size",
        "attachment_mime",
        "attachment_name",
        "attachment_path",
        "invoice_date",
    ):
        op.drop_column("invoices", col)
    for col in (
        "rejected_reason",
        "onboarding_notes",
        "manual_launch_url",
        "trial_days_granted",
        "terms_accepted_at",
        "phone_verified_by_admin_id",
        "phone_verified_at",
        "phone_verified",
        "contact_phone",
        "requested_plan_code",
    ):
        op.drop_column("workspaces", col)
