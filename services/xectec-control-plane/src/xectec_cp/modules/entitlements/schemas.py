from datetime import datetime
from typing import Any

from pydantic import EmailStr, Field

from xectec_cp.core.schemas import CamelModel


class EntitlementSnapshotOut(CamelModel):
    id: str
    workspace_id: str
    snapshot_version: int
    plan_code: str
    plan_version: int
    status: str
    read_only_mode: bool
    seat_limit: int
    storage_quota_bytes: int
    features: dict[str, bool]
    capability_token: str
    issued_at: datetime
    expires_at: datetime


class EntitlementOverrideOut(CamelModel):
    id: str
    workspace_id: str
    override_type: str
    override_key: str
    override_value_json: dict[str, Any]
    reason: str
    expires_at: datetime | None = None
    revoked_at: datetime | None = None
    created_at: datetime


class CreateEntitlementOverrideRequest(CamelModel):
    override_type: str = Field(
        pattern=r"^(feature_flag|storage_bonus_bytes|seat_bonus|read_only_force)$"
    )
    override_key: str = Field(min_length=2, max_length=64)
    override_value: dict[str, Any]
    reason: str = Field(min_length=4, max_length=300)
    expires_in_days: int | None = Field(default=None, ge=1, le=365)


class DpAuthResolveRequest(CamelModel):
    email: EmailStr
    ms_oid: str | None = Field(default=None, max_length=64)
    ms_tid: str | None = Field(default=None, max_length=64)
    full_name: str | None = Field(default=None, max_length=160)
    app_node_code: str | None = Field(default=None, max_length=48)
    workspace_id: str | None = Field(default=None, max_length=36)


class DpWorkspaceChoice(CamelModel):
    workspace_id: str
    organization_name: str
    role: str
    status: str
    launch_url: str | None = None


class DpAuthResolveResponse(CamelModel):
    allowed: bool
    reason: str | None = None
    requires_workspace_selection: bool = False
    workspaces: list[DpWorkspaceChoice] = Field(default_factory=list)
    assigned_node_code: str | None = None
    redirect_url: str | None = None
    signup_url: str | None = None
    billing_url: str | None = None
    workspace_id: str | None = None
    organization_name: str | None = None
    user_id: str | None = None
    email: str | None = None
    full_name: str | None = None
    member_role: str | None = None
    status: str | None = None
    read_only_mode: bool = False
    snapshot_version: int | None = None
    capability_token: str | None = None


class UsageTelemetryItem(CamelModel):
    workspace_id: str
    storage_used_bytes: int = Field(ge=0)
    file_count: int = Field(default=0, ge=0)
    active_users_30d: int = Field(default=0, ge=0)
    ocr_pages_month: int = Field(default=0, ge=0)
    ai_queries_month: int = Field(default=0, ge=0)


class UsageTelemetryBatchRequest(CamelModel):
    app_node_code: str = Field(min_length=2, max_length=48)
    metrics: list[UsageTelemetryItem] = Field(min_length=1, max_length=500)


class UsageMetricOut(CamelModel):
    workspace_id: str
    storage_used_bytes: int
    storage_quota_bytes: int
    storage_pct: int
    file_count: int
    active_users_30d: int
    ocr_pages_month: int
    ai_queries_month: int
    alert_level: str
    reported_at: datetime
