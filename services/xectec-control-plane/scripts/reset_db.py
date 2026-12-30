"""Safely wipe all Control Plane database tables (and dev Redis cache) and re-seed fresh local data.

Usage:
    python scripts/reset_db.py                 # Truncate all tables + re-seed plans, tax rules, local app nodes & dev admins
    python scripts/reset_db.py --no-seed       # Truncate all tables only (leave completely empty)
    python scripts/reset_db.py --zero-nodes    # Truncate + re-seed and reset app_nodes.active_tenants to 0
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import os
import sys
from pathlib import Path

from sqlalchemy import delete, text, update

# Import all domain models so Base.metadata discovers every table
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
from xectec_cp.core.db import Base, get_engine, get_session_factory
from xectec_cp.core.redis_client import get_redis
from xectec_cp.modules.app_nodes.models import AppNode
from xectec_cp.modules.catalog.seed_data import seed_phase1_data


async def reset_database(*, reseed: bool = True, zero_nodes: bool = False) -> None:
    os.chdir(Path(__file__).resolve().parents[1])
    settings = get_settings()
    if settings.app_env == "production":
        print(
            "REFUSED: scripts/reset_db.py cannot run when APP_ENV=production.",
            file=sys.stderr,
        )
        raise SystemExit(1)

    engine = get_engine()
    table_names = [t.name for t in reversed(Base.metadata.sorted_tables)]

    async with engine.begin() as conn:
        if conn.dialect.name == "postgresql":
            quoted = ", ".join(f'"{name}"' for name in table_names)
            await conn.execute(text(f"TRUNCATE TABLE {quoted} RESTART IDENTITY CASCADE"))
        else:
            for table in reversed(Base.metadata.sorted_tables):
                await conn.execute(delete(table))

    print(f"Cleared {len(table_names)} database tables ({settings.app_env}).")

    # Best-effort flush of local Redis dev cache (rate limits, OTP state)
    with contextlib.suppress(Exception):
        redis = await get_redis()
        if redis is not None:
            await redis.flushdb()
            print("Cleared Redis dev cache.")

    if reseed:
        factory = get_session_factory()
        async with factory() as session:
            await seed_phase1_data(session)
            if zero_nodes:
                await session.execute(update(AppNode).values(active_tenants=0))
                await session.commit()
        print(
            "Re-seeded fresh catalog (THB/INR/USD), tax rules, local app nodes (localhost:3011 / :3012), and dev admins."
        )
    else:
        print("Skipped re-seeding (--no-seed). Database tables are now completely empty.")

    await engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Reset local XecTec Control Plane database for fresh testing."
    )
    parser.add_argument(
        "--no-seed",
        action="store_true",
        help="Leave all tables empty without re-seeding plans, nodes, or dev admins.",
    )
    parser.add_argument(
        "--zero-nodes",
        action="store_true",
        help="Reset seeded app_nodes.active_tenants counts to 0 after seeding.",
    )
    args = parser.parse_args()
    asyncio.run(reset_database(reseed=not args.no_seed, zero_nodes=args.zero_nodes))


if __name__ == "__main__":
    main()
