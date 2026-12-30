from __future__ import annotations

import time
from typing import Protocol

from redis.asyncio import Redis

from xectec_cp.core.config import get_settings


class RateLimiterStore(Protocol):
    async def check_and_increment(
        self, key: str, limit: int, window_seconds: int
    ) -> tuple[bool, int]:
        """Return (allowed, retry_after_seconds)."""
        ...


class MemoryRateLimiter:
    """In-process fallback used in unit tests or when Redis is unavailable in dev."""

    def __init__(self) -> None:
        self._buckets: dict[str, tuple[int, float]] = {}

    async def check_and_increment(
        self, key: str, limit: int, window_seconds: int
    ) -> tuple[bool, int]:
        now = time.monotonic()
        count, reset_at = self._buckets.get(key, (0, now + window_seconds))
        if now >= reset_at:
            count = 0
            reset_at = now + window_seconds
        count += 1
        self._buckets[key] = (count, reset_at)
        if count > limit:
            return False, max(1, int(reset_at - now))
        return True, 0


class RedisRateLimiter:
    def __init__(self, redis: Redis) -> None:
        self._redis = redis

    async def check_and_increment(
        self, key: str, limit: int, window_seconds: int
    ) -> tuple[bool, int]:
        full_key = f"xt:rl:{key}"
        pipe = self._redis.pipeline()
        pipe.incr(full_key)
        pipe.ttl(full_key)
        count, ttl = await pipe.execute()
        if ttl < 0:
            await self._redis.expire(full_key, window_seconds)
            ttl = window_seconds
        if int(count) > limit:
            return False, max(1, int(ttl))
        return True, 0


_redis_client: Redis | None = None
_redis_retry_after: float = 0.0
_memory_fallback = MemoryRateLimiter()


async def get_redis() -> Redis | None:
    global _redis_client, _redis_retry_after
    settings = get_settings()
    if settings.app_env == "test" or not settings.redis_url.strip():
        return None
    if _redis_client is None:
        now = time.monotonic()
        if now < _redis_retry_after:
            return None
        try:
            client = Redis.from_url(
                settings.redis_url,
                decode_responses=True,
                socket_connect_timeout=1.0,
                socket_timeout=1.0,
            )
            await client.ping()
            _redis_client = client
        except Exception:
            _redis_retry_after = now + 60.0
            return None
    return _redis_client


async def enforce_rate_limit(key: str, limit: int, window_seconds: int) -> tuple[bool, int]:
    redis = await get_redis()
    if redis is not None:
        try:
            return await RedisRateLimiter(redis).check_and_increment(
                key, limit, window_seconds
            )
        except Exception:
            pass
    return await _memory_fallback.check_and_increment(key, limit, window_seconds)
