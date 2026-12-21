"""Fixed-window rate limits in Redis, shared by every API instance."""

from fastapi import Request

from . import cache
from .config import get_settings
from .errors import AppError


def client_ip(request: Request) -> str:
    # X-Forwarded-For is written by the caller, so it is never trusted. Only a header the deployment names is.
    header = get_settings().client_ip_header
    if header and request.headers.get(header):
        return request.headers[header].strip()[:64]
    return request.client.host if request.client else 'unknown'


def hit(bucket: str, identity: str, limit: int, window_seconds: int) -> int:
    """Count one attempt; raise 429 once the window's limit is passed. Returns attempts used."""
    name = cache.key('rl', bucket, identity)
    pipe = cache.r().pipeline()
    pipe.incr(name)
    pipe.expire(name, window_seconds, nx=True)
    pipe.ttl(name)
    count, _, ttl = pipe.execute()
    if count > limit:
        wait = max(int(ttl), 1)
        minutes = (wait + 59) // 60
        when = f'{wait} seconds' if wait < 90 else f'{minutes} minutes'
        raise AppError(429, f'Too many attempts. Try again in {when}.', 'rate_limited')
    return int(count)


def clear(bucket: str, identity: str) -> None:
    cache.delete(cache.key('rl', bucket, identity))
