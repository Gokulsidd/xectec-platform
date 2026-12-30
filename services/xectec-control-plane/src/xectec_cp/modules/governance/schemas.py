from datetime import datetime
from typing import Any

from xectec_cp.core.schemas import CamelModel


class AuditLogOut(CamelModel):
    id: str
    actor_type: str
    actor_id: str
    action: str
    target_type: str
    target_id: str
    reason: str | None = None
    before_json: dict[str, Any] | None = None
    after_json: dict[str, Any] | None = None
    request_id: str | None = None
    ip_address: str | None = None
    created_at: datetime


class AuditLogListOut(CamelModel):
    items: list[AuditLogOut]
    total: int
