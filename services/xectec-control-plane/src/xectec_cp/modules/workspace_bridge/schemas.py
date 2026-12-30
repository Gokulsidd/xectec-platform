from datetime import datetime
from typing import Any

from xectec_cp.core.schemas import CamelModel


class OutboxEventOut(CamelModel):
    id: str
    workspace_id: str
    app_node_id: str | None = None
    event_type: str
    idempotency_key: str
    payload_json: dict[str, Any]
    status: str
    attempts: int
    max_attempts: int
    next_retry_at: datetime
    delivered_at: datetime | None = None
    last_error: str | None = None
    created_at: datetime


class OutboxRelaySummaryOut(CamelModel):
    processed: int
    delivered: int
    failed: int
    dead_letter: int
