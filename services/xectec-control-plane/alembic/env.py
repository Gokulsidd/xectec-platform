from __future__ import annotations

import asyncio
from logging.config import fileConfig

from alembic import context
from sqlalchemy import pool
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import async_engine_from_config

# Import all domain models so Base.metadata is complete
import xectec_cp.modules.app_nodes.models  # noqa: F401
import xectec_cp.modules.billing.models  # noqa: F401
import xectec_cp.modules.catalog.models  # noqa: F401
import xectec_cp.modules.entitlements.models  # noqa: F401
import xectec_cp.modules.governance.models  # noqa: F401
import xectec_cp.modules.identity.models  # noqa: F401
import xectec_cp.modules.subscriptions.models  # noqa: F401
import xectec_cp.modules.tenants.models  # noqa: F401
import xectec_cp.modules.workspace_bridge.models  # noqa: F401
from xectec_cp.core.config import get_settings
from xectec_cp.core.db import Base

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

config.set_main_option("sqlalchemy.url", get_settings().database_url)
target_metadata = Base.metadata


def run_migrations_offline() -> None:
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    context.configure(connection=connection, target_metadata=target_metadata)
    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    connectable = async_engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)
    await connectable.dispose()


def run_migrations_online() -> None:
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
