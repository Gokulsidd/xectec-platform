from datetime import datetime
from typing import Any, Literal

from pydantic import EmailStr, Field

from xectec_cp.core.schemas import CamelModel
from xectec_cp.modules.billing.schemas import InvoiceOut
from xectec_cp.modules.entitlements.schemas import UsageMetricOut
from xectec_cp.modules.tenants.models import MembershipStatus, WorkspaceRole


class RegisterWorkspaceRequest(CamelModel):
    organization_name: str | None = Field(default=None, max_length=180)
    org_type: Literal["school", "business", "individual"] = "school"
    country_code: str = Field(default="TH", min_length=2, max_length=8)
    tax_id: str | None = Field(default=None, max_length=64)
    billing_address: str | None = Field(default=None, max_length=400)
    full_name: str = Field(min_length=2, max_length=160)
    phone: str | None = Field(default=None, max_length=40)
    plan_code: Literal["free", "bronze", "silver"] = "free"
    billing_cycle: Literal["monthly", "yearly"] = "yearly"
    currency_code: Literal["THB", "INR", "USD"] = "THB"
    seat_count: int = Field(default=1, ge=1, le=10000)
    activation_choice: Literal["instant", "trial", "manual_invoice"] = "instant"


class WorkspaceSummaryOut(CamelModel):
    id: str
    organization_id: str
    organization_name: str
    org_type: str
    country_code: str
    tax_id: str | None = None
    billing_address: str | None = None
    app_node_id: str | None = None
    app_node_code: str | None = None
    launch_url: str | None = None
    deployment_mode: str
    status: str
    seat_limit: int
    active_seats: int
    storage_quota_bytes: int
    version: int
    created_at: datetime


class SubscriptionSummaryOut(CamelModel):
    id: str
    plan_code: str
    plan_name: str
    plan_version: int
    billing_cycle: str
    payment_mode: str
    currency_code: str
    seat_count: int
    status: str
    trial_ends_at: datetime | None = None
    period_start_at: datetime | None = None
    period_end_at: datetime | None = None
    contract_end_at: datetime | None = None
    grace_ends_at: datetime | None = None
    days_remaining: int | None = None
    features: dict[str, bool] = Field(default_factory=dict)


class RegisterWorkspaceResponse(CamelModel):
    workspace: WorkspaceSummaryOut
    subscription: SubscriptionSummaryOut
    invoice: InvoiceOut | None = None
    payment_instructions: dict[str, Any] | None = None


class ConsoleOverviewResponse(CamelModel):
    workspace: WorkspaceSummaryOut
    subscription: SubscriptionSummaryOut
    usage: UsageMetricOut | None = None
    invoices: list[InvoiceOut] = Field(default_factory=list)
    payment_instructions: dict[str, Any] | None = None
    my_role: str
    available_workspaces: list[dict[str, Any]] = Field(default_factory=list)


class WorkspaceMemberOut(CamelModel):
    membership_id: str
    user_id: str
    email: str
    full_name: str
    phone: str | None = None
    is_ms_verified: bool
    role: str
    status: str
    joined_at: datetime


class WorkspaceInviteOut(CamelModel):
    id: str
    email: str
    full_name: str
    role: str
    status: str
    expires_at: datetime
    created_at: datetime
    join_url: str | None = None


class MembersAndInvitesOut(CamelModel):
    workspace_id: str
    my_role: str
    seat_limit: int
    active_seats: int
    pending_invites: int
    members: list[WorkspaceMemberOut]
    invites: list[WorkspaceInviteOut]


class CreateInviteRequest(CamelModel):
    email: EmailStr
    full_name: str = Field(default="", max_length=160)
    role: Literal["org_admin", "member"] = "member"


class UpdateMemberRequest(CamelModel):
    role: WorkspaceRole | None = None
    status: MembershipStatus | None = None


class InviteInfoOut(CamelModel):
    workspace_id: str
    organization_name: str
    email: str
    full_name: str
    role: str
    status: str
    expires_at: datetime


class AcceptInviteRequest(CamelModel):
    code: str | None = Field(default=None, min_length=6, max_length=6, pattern=r"^\d{6}$")
    ms_oid: str | None = Field(default=None, max_length=64)
    ms_tid: str | None = Field(default=None, max_length=64)
    full_name: str | None = Field(default=None, max_length=160)


class UpgradeSubscriptionRequest(CamelModel):
    target_plan_code: Literal["bronze", "silver", "gold"]
    billing_cycle: Literal["monthly", "yearly"] = "yearly"
    seat_count: int = Field(ge=1, le=10000)
    currency_code: Literal["THB", "INR", "USD"] | None = None
    notes: str | None = Field(default=None, max_length=300)
