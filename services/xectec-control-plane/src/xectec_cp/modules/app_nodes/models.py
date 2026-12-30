from __future__ import annotations

from datetime import datetime
from enum import StrEnum

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from xectec_cp.core.db import Base, utcnow
from xectec_cp.core.ids import new_uuid7


class AppNodeStatus(StrEnum):
    ACTIVE = "active"
    FULL = "full"
    DRAINING = "draining"
    OFFLINE = "offline"


class AppNode(Base):
    """Regional Cell App Node registry (app1.onedrive.in/thai, app2.onedrive.in/thai, etc.)."""

    __tablename__ = "app_nodes"

    id: Mapped[str] = mapped_column(sa.String(36), primary_key=True, default=new_uuid7)
    code: Mapped[str] = mapped_column(sa.String(48), unique=True, index=True, nullable=False)
    display_name: Mapped[str] = mapped_column(sa.String(140), nullable=False)
    region_code: Mapped[str] = mapped_column(sa.String(16), index=True, nullable=False)
    launch_url: Mapped[str] = mapped_column(sa.String(255), nullable=False)
    bridge_api_url: Mapped[str] = mapped_column(sa.String(255), nullable=False)
    bridge_secret_ref: Mapped[str] = mapped_column(
        sa.String(128), nullable=False, default="default"
    )
    max_tenants: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=50)
    max_users: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=2500)
    active_tenants: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(
        sa.String(24), nullable=False, default=AppNodeStatus.ACTIVE.value, index=True
    )
    is_self_serve_eligible: Mapped[bool] = mapped_column(
        sa.Boolean, nullable=False, default=True
    )
    version: Mapped[int] = mapped_column(sa.Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )
