"""Redis clients. Redis holds short-lived state: session and user caches, rate-limit counters,
the background job stream, booking locks, presence and the real-time event bus."""

from __future__ import annotations

import json
import logging
from typing import Any

import redis
import redis.asyncio as aioredis

from .config import get_settings

log = logging.getLogger('healthbridge.redis')

_sync: redis.Redis | None = None
_async: aioredis.Redis | None = None

PREFIX = 'hb:'


def key(*parts: object) -> str:
    return PREFIX + ':'.join(str(p) for p in parts)


def r() -> redis.Redis:
    global _sync
    if _sync is None:
        _sync = redis.Redis.from_url(
            get_settings().redis_url, decode_responses=True, socket_timeout=5, health_check_interval=30
        )
    return _sync


def ar() -> aioredis.Redis:
    global _async
    if _async is None:
        _async = aioredis.Redis.from_url(
            get_settings().redis_url, decode_responses=True, health_check_interval=30
        )
    return _async


def use_clients(sync_client: Any, async_client: Any) -> None:
    """Swap in other clients (tests use fakeredis)."""
    global _sync, _async
    _sync, _async = sync_client, async_client


def get_json(name: str) -> Any | None:
    raw = r().get(name)
    return json.loads(raw) if raw else None


def set_json(name: str, value: Any, ttl: int) -> None:
    r().set(name, json.dumps(value, default=str), ex=ttl)


def delete(*names: str) -> None:
    if names:
        r().delete(*names)


def ping() -> float:
    import time

    start = time.perf_counter()
    r().ping()
    return (time.perf_counter() - start) * 1000
