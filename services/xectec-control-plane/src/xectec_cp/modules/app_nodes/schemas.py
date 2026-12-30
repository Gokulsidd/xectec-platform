from datetime import datetime

from pydantic import Field, HttpUrl

from xectec_cp.core.schemas import CamelModel
from xectec_cp.modules.app_nodes.models import AppNodeStatus


class AppNodeOut(CamelModel):
    id: str
    code: str
    display_name: str
    region_code: str
    launch_url: str
    bridge_api_url: str
    max_tenants: int
    max_users: int
    active_tenants: int
    utilization_pct: int
    is_recommended: bool = False
    status: str
    is_self_serve_eligible: bool
    version: int
    created_at: datetime
    updated_at: datetime


class CreateAppNodeRequest(CamelModel):
    code: str = Field(min_length=3, max_length=48, pattern=r"^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$")
    display_name: str = Field(min_length=2, max_length=140)
    region_code: str = Field(min_length=2, max_length=16)
    launch_url: HttpUrl
    bridge_api_url: HttpUrl
    bridge_secret_ref: str = Field(default="default", min_length=1, max_length=128)
    max_tenants: int = Field(default=50, ge=1, le=50000)
    max_users: int = Field(default=2500, ge=10, le=5000000)
    is_self_serve_eligible: bool = True


class UpdateAppNodeRequest(CamelModel):
    expected_version: int = Field(ge=1)
    display_name: str | None = Field(default=None, min_length=2, max_length=140)
    launch_url: HttpUrl | None = None
    bridge_api_url: HttpUrl | None = None
    max_tenants: int | None = Field(default=None, ge=1, le=50000)
    max_users: int | None = Field(default=None, ge=10, le=5000000)
    status: AppNodeStatus | None = None
    is_self_serve_eligible: bool | None = None
    reason: str = Field(min_length=4, max_length=300)
