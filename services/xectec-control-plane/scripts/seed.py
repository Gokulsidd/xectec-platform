"""CLI script to idempotently seed Phase 1 plans, prices, tax rules, app nodes, and dev admins."""

from __future__ import annotations

import asyncio

from xectec_cp.core.db import get_session_factory
from xectec_cp.modules.catalog.seed_data import seed_phase1_data


async def main() -> None:
    factory = get_session_factory()
    async with factory() as session:
        await seed_phase1_data(session)
    print("Seeded Phase 1 catalog, multi-currency price books, tax rules, app_nodes, and dev admins.")


if __name__ == "__main__":
    asyncio.run(main())
