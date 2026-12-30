from __future__ import annotations

from datetime import datetime
from enum import StrEnum

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column, relationship

from xectec_cp.core.db import Base, CitextType, utcnow
from xectec_cp.core.ids import new_uuid7


class DeploymentMode(StrEnum):
    SHARED_CLOUD = "shared_cloud"
    DEDICATED_CLOUD = "dedicated_cloud"


class WorkspaceStatus(StrEnum):
    QUEUED_REGISTRATION = "queued_registration"
    PENDING_PAYMENT = "pending_payment"
    TRIALING = "trialing"
    TRIAL_EXPIRED = "trial_expired"
    ACTIVE = "active"
    GRACE_READ_ONLY = "grace_read_only"
    SUSPENDED = "suspended"
    REJECTED = "rejected"
    ARCHIVED = "archived"


class WorkspaceRole(StrEnum):
    ORG_OWNER = "org_owner"
    ORG_ADMIN = "org_admin"
    MEMBER = "member"


class MembershipStatus(StrEnum):
    ACTIVE = "active"
    SUSPENDED = "suspended"
    REMOVED = "removed"


class InviteStatus(StrEnum):
    PENDING = "pending"
    ACCEPTED = "accepted"
    REVOKED = "revoked"
    EXPIRED = "expired"


class Organization(Base):
    __tablename__ = "organizations"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    name: Mapped[str] = mapped_column(sa.String(180), nullable=False)
    org_type: Mapped[str] = mapped_column(sa.String(32), nullable=False, default="school")
    country_code: Mapped[str] = mapped_column(sa.String(8), nullable=False, default="TH")
    tax_id: Mapped[str | None] = mapped_column(sa.String(64), nullable=True)
    billing_address: Mapped[str | None] = mapped_column(sa.Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    workspaces: Mapped[list[Workspace]] = relationship(
        back_populates="organization", cascade="all, delete-orphan"
    )


class Workspace(Base):
    """Tenant workspace whose UUID is mirrored verbatim in App Workspace ws_tenants.workspace_id."""

    __tablename__ = "workspaces"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    organization_id: Mapped[str] = mapped_column(
        sa.String(36),
        sa.ForeignKey("organizations.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    app_node_id: Mapped[str | None] = mapped_column(
        sa.String(36),
        sa.ForeignKey("app_nodes.id", ondelete="RESTRICT"),
        index=True,
        nullable=True,
    )
    deployment_mode: Mapped[str] = mapped_column(
        sa.String(24), nullable=False, default=DeploymentMode.SHARED_CLOUD.value
    )
    status: Mapped[str] = mapped_column(
        sa.String(32),
        nullable=False,
        default=WorkspaceStatus.QUEUED_REGISTRATION.value,
        index=True,
    )
    seat_limit: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=1)
    storage_quota_bytes: Mapped[int] = mapped_column(
        sa.BigInteger, nullable=False, default=100 * 1024**3
    )
    requested_plan_code: Mapped[str | None] = mapped_column(sa.String(32), nullable=True)
    contact_phone: Mapped[str | None] = mapped_column(sa.String(40), nullable=True)
    phone_verified: Mapped[bool] = mapped_column(
        sa.Boolean, nullable=False, default=False
    )
    phone_verified_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    phone_verified_by_admin_id: Mapped[str | None] = mapped_column(
        sa.String(36),
        sa.ForeignKey("admin_users.id", ondelete="SET NULL"),
        nullable=True,
    )
    terms_accepted_at: Mapped[datetime | None] = mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    trial_days_granted: Mapped[int | None] = mapped_column(sa.Integer, nullable=True)
    manual_launch_url: Mapped[str | None] = mapped_column(sa.String(512), nullable=True)
    onboarding_notes: Mapped[str | None] = mapped_column(sa.Text, nullable=True)
    rejected_reason: Mapped[str | None] = mapped_column(sa.Text, nullable=True)
    external_dp_id: Mapped[str | None] = mapped_column(sa.String(128), nullable=True)
    version: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    organization: Mapped[Organization] = relationship(back_populates="workspaces")
    memberships: Mapped[list[WorkspaceMembership]] = relationship(
        back_populates="workspace", cascade="all, delete-orphan"
    )
    invites: Mapped[list[WorkspaceInvite]] = relationship(
        back_populates="workspace", cascade="all, delete-orphan"
    )


class WorkspaceMembership(Base):
    __tablename__ = "workspace_memberships"
    __table_args__ = (
        sa.UniqueConstraint("workspace_id", "user_id", name="uq_workspace_user"),
    )

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    workspace_id: Mapped[str] = mapped_column(
        sa.String(36),
        sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    user_id: Mapped[str] = mapped_column(
        sa.String(36),
        sa.ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    role: Mapped[str] = mapped_column(
        sa.String(24), nullable=False, default=WorkspaceRole.MEMBER.value
    )
    status: Mapped[str] = mapped_column(
        sa.String(24), nullable=False, default=MembershipStatus.ACTIVE.value, index=True
    )
    joined_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )

    workspace: Mapped[Workspace] = relationship(back_populates="memberships")


class WorkspaceInvite(Base):
    __tablename__ = "workspace_invites"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    workspace_id: Mapped[str] = mapped_column(
        sa.String(36),
        sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    email: Mapped[str] = mapped_column(CitextType, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(sa.String(160), nullable=False, default="")
    role: Mapped[str] = mapped_column(
        sa.String(24), nullable=False, default=WorkspaceRole.MEMBER.value
    )
    token_hash: Mapped[str] = mapped_column(sa.String(128), unique=True, nullable=False)
    status: Mapped[str] = mapped_column(
        sa.String(24), nullable=False, default=InviteStatus.PENDING.value, index=True
    )
    invited_by_user_id: Mapped[str | None] = mapped_column(
        sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    expires_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )

    workspace: Mapped[Workspace] = relationship(back_populates="invites")
