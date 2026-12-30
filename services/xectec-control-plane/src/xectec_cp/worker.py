"""Background async worker for Transactional Outbox webhook relay & Subscription Lifecycle cron."""

from __future__ import annotations

import asyncio
import contextlib
import logging
import signal

from xectec_cp.core.db import get_session_factory
from xectec_cp.modules.subscriptions.lifecycle import run_subscription_lifecycle_sweep
from xectec_cp.modules.workspace_bridge.service import relay_pending_outbox_events

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [xectec-worker] %(message)s",
)
logger = logging.getLogger("xectec_cp.worker")


async def run_worker_loop(
    *, outbox_interval_seconds: float = 2.0, sweep_interval_seconds: float = 300.0
) -> None:
    stop_event = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        with contextlib.suppress(NotImplementedError):
            loop.add_signal_handler(sig, stop_event.set)

    factory = get_session_factory()
    last_sweep = 0.0
    logger.info("Starting xectec-worker (outbox=%ss, lifecycle_sweep=%ss)", outbox_interval_seconds, sweep_interval_seconds)

    while not stop_event.is_set():
        try:
            async with factory() as db:
                summary = await relay_pending_outbox_events(db)
                if summary.processed > 0:
                    logger.info(
                        "Outbox batch processed=%d delivered=%d failed=%d dead_letter=%d",
                        summary.processed,
                        summary.delivered,
                        summary.failed,
                        summary.dead_letter,
                    )

            now_mono = asyncio.get_running_loop().time()
            if now_mono - last_sweep >= sweep_interval_seconds:
                async with factory() as db:
                    sweep = await run_subscription_lifecycle_sweep(db)
                    if any(sweep.values()):
                        logger.info("Lifecycle sweep transitions: %s", sweep)
                last_sweep = now_mono
        except Exception:
            logger.exception("Unhandled error in xectec-worker tick")

        try:
            await asyncio.wait_for(stop_event.wait(), timeout=outbox_interval_seconds)
        except TimeoutError:
            continue

    logger.info("xectec-worker stopped cleanly.")


if __name__ == "__main__":
    asyncio.run(run_worker_loop())
