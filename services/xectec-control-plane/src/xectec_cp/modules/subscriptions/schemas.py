from datetime import datetime
from typing import Any, Literal

from pydantic import EmailStr, Field

from xectec_cp.core.schemas import CamelModel
from xectec_cp.modules.billing.schemas import InvoiceOut
from xectec_cp.modules.entitlements.schemas import (
    EntitlementOverrideOut,
    EntitlementSnapshotOut,
    UsageMetricOut,
)
from xectec_cp.modules.subscriptions.models import InquiryStatus
from xectec_cp.modules.tenants.schemas import (
    RegisterWorkspaceResponse,
    SubscriptionSummaryOut,
    WorkspaceInviteOut,
    WorkspaceMemberOut,
    WorkspaceSummaryOut,
)


class SalesInquiryRequest(CamelModel):
    full_name: str = Field(min_length=2, max_length=160)
    work_email: EmailStr
    phone: str | None = Field(default=None, max_length=40)
    organization_name: str = Field(min_length=2, max_length=180)
    country_code: str = Field(default="TH", min_length=2, max_length=8)
    plan_code: Literal["bronze", "silver", "gold"] = "gold"
    estimated_users: int = Field(default=10, ge=1, le=50000)
    billing_cycle: Literal["monthly", "yearly"] = "yearly"
    currency_code: Literal["THB", "INR", "USD"] = "THB"
    notes: str | None = Field(default=None, max_length=1000)


class SalesInquiryOut(CamelModel):
    id: str
    full_name: str
    work_email: str
    phone: str | None = None
    organization_name: str
    country_code: str
    plan_code: str
    estimated_users: int
    billing_cycle: str
    currency_code: str
    notes: str | None = None
    status: str
    converted_workspace_id: str | None = None
    created_at: datetime


class UpdateInquiryRequest(CamelModel):
    status: InquiryStatus
    notes: str | None = Field(default=None, max_length=1000)


class ConvertInquiryRequest(CamelModel):
    plan_code: Literal["individual", "bronze", "silver", "gold"] = "gold"
    billing_cycle: Literal["monthly", "yearly"] = "yearly"
    currency_code: Literal["THB", "INR", "USD"] = "THB"
    seat_count: int = Field(ge=1, le=50000)
    app_node_id: str | None = None
    custom_subtotal_minor: int | None = Field(default=None, ge=0)
    activate_immediately: bool = False
    note: str | None = Field(default=None, max_length=400)


class AdminActionQueueOverviewOut(CamelModel):
    total_workspaces: int
    queued_registrations: int = 0
    active_workspaces: int
    trialing_workspaces: int
    trial_expired_workspaces: int = 0
    pending_payment_workspaces: int
    grace_read_only_workspaces: int
    suspended_workspaces: int
    rejected_workspaces: int = 0
    pending_invoices: int = 0
    pending_payments: int
    open_inquiries: int
    expiring_in_14_days: int
    high_storage_workspaces: int
    failed_outbox_events: int
    total_licensed_seats: int


class AdminWorkspaceListItem(CamelModel):
    workspace: WorkspaceSummaryOut
    subscription: SubscriptionSummaryOut
    usage: UsageMetricOut | None = None
    status_stage: str = ""
    status_detail: str = ""


class AdminWorkspaceDetailOut(CamelModel):
    workspace: WorkspaceSummaryOut
    subscription: SubscriptionSummaryOut
    status_stage: str = ""
    status_detail: str = ""
    latest_entitlement: EntitlementSnapshotOut | None = None
    overrides: list[EntitlementOverrideOut] = Field(default_factory=list)
    usage: UsageMetricOut | None = None
    invoices: list[InvoiceOut] = Field(default_factory=list)
    members: list[WorkspaceMemberOut] = Field(default_factory=list)
    invites: list[WorkspaceInviteOut] = Field(default_factory=list)
    timeline: list[dict[str, Any]] = Field(default_factory=list)


class AdminStartTrialRequest(CamelModel):
    phone: str | None = Field(default=None, max_length=40)
    phone_verified: bool = True
    tax_id: str | None = Field(default=None, max_length=64)
    billing_address: str | None = Field(default=None, max_length=500)
    plan_code: Literal["individual", "bronze", "silver", "gold"]
    billing_cycle: Literal["monthly", "yearly"] = "yearly"
    currency_code: Literal["THB", "INR", "USD"] = "THB"
    seat_limit: int = Field(ge=1, le=50000)
    trial_days: int = Field(default=14, ge=1, le=365)
    app_node_id: str | None = None
    manual_launch_url: str | None = Field(default=None, max_length=512)
    onboarding_notes: str | None = Field(default=None, max_length=2000)
    send_app_url_email: bool = True


class AdminStartTrialResponse(CamelModel):
    customer: AdminWorkspaceDetailOut
    app_url: str
    email_sent: bool
    email_error: str | None = None


class AdminResendAppUrlResponse(CamelModel):
    app_url: str
    to_email: str
    email_sent: bool
    email_error: str | None = None


class AdminRejectRegistrationRequest(CamelModel):
    reason: str = Field(min_length=4, max_length=400)


class AdminUpdateCustomerProfileRequest(CamelModel):
    organization_name: str | None = Field(default=None, min_length=2, max_length=180)
    contact_phone: str | None = Field(default=None, max_length=40)
    phone_verified: bool | None = None
    tax_id: str | None = Field(default=None, max_length=64)
    billing_address: str | None = Field(default=None, max_length=500)
    manual_launch_url: str | None = Field(default=None, max_length=512)
    onboarding_notes: str | None = Field(default=None, max_length=2000)


class AdminWorkspaceControlRequest(CamelModel):
    expected_version: int = Field(ge=1)
    app_node_id: str | None = None
    plan_code: Literal["individual", "bronze", "silver", "gold"] | None = None
    seat_limit: int | None = Field(default=None, ge=1, le=50000)
    status: Literal[
        "trialing",
        "trial_expired",
        "active",
        "grace_read_only",
        "suspended",
        "archived",
    ] | None = None
    extend_days: int | None = Field(default=None, ge=1, le=1825)
    reason: str = Field(min_length=4, max_length=400)


class AdminAddMemberRequest(CamelModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=160)
    role: Literal["org_owner", "org_admin", "member"] = "member"


class LifecycleSweepOut(CamelModel):
    trials_to_grace: int
    active_to_past_due: int
    past_due_to_grace: int
    grace_to_suspended: int
    expired_overrides_recomputed: int


__all__ = [
    "AdminActionQueueOverviewOut",
    "AdminAddMemberRequest",
    "AdminRejectRegistrationRequest",
    "AdminResendAppUrlResponse",
    "AdminStartTrialRequest",
    "AdminStartTrialResponse",
    "AdminUpdateCustomerProfileRequest",
    "AdminWorkspaceControlRequest",
    "AdminWorkspaceDetailOut",
    "AdminWorkspaceListItem",
    "ConvertInquiryRequest",
    "LifecycleSweepOut",
    "RegisterWorkspaceResponse",
    "SalesInquiryOut",
    "SalesInquiryRequest",
    "UpdateInquiryRequest",
]
