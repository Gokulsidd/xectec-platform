"""RFC 9562 time-ordered UUIDv7 generator for B-tree friendly PostgreSQL primary keys."""

from __future__ import annotations

import secrets
import time
import uuid


def new_uuid7() -> str:
    """Return a canonical RFC 9562 UUIDv7 string (millisecond timestamp + 74 bits entropy)."""
    unix_ms = time.time_ns() // 1_000_000
    rand_a = secrets.randbits(12)
    rand_b = secrets.randbits(62)

    uuid_int = (unix_ms & 0xFFFFFFFFFFFF) << 80
    uuid_int |= 0x7 << 76  # version 7
    uuid_int |= rand_a << 64
    uuid_int |= 0b10 << 62  # RFC 4122 / 9562 variant
    uuid_int |= rand_b

    return str(uuid.UUID(int=uuid_int))
