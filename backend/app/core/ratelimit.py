"""Fixed-window rate limits in Redis, shared by every API instance."""

from typing import NamedTuple

from fastapi import Request

from . import cache
from .config import get_settings
from .errors import AppError

MINUTE, HOUR, DAY = 60, 3600, 86400


class Limit(NamedTuple):
    attempts: int
    seconds: int


# Every limit in one place. Each is counted per caller: an address, an account or an email.
LIMITS = {
    # Signing in. Few tries per person and place, so a stranger cannot lock someone out; the higher
    # cap per account still holds when the attempts come from many addresses.
    'login-ip': Limit(60, 10 * MINUTE),
    'login-here': Limit(8, 15 * MINUTE),
    'login-email': Limit(40, 15 * MINUTE),
    # Many people share one address: a mobile network, or a clinic's staff joining on its first day
    'register-ip': Limit(30, HOUR),
    'join-ip': Limit(120, HOUR),
    'forgot-ip': Limit(20, HOUR),
    'demo': Limit(30, 10 * MINUTE),
    # Six-digit codes, and the emails that carry them. Counted for each purpose on its own: anyone can ask to
    # reset someone's password, and that must not use up the owner's attempts to sign in
    'code': Limit(12, 15 * MINUTE),
    'code-day': Limit(60, DAY),
    'mail-to': Limit(8, HOUR),
    # Asking for the password again before a sensitive change
    'password': Limit(6, 15 * MINUTE),
    'delete-account': Limit(5, 15 * MINUTE),
    'two-step-setup': Limit(12, 15 * MINUTE),
    # Work that is slow or reaches other people
    'brief': Limit(30, HOUR),
    'upload': Limit(60, HOUR),
    'invite': Limit(40, HOUR),
    'register-patient': Limit(120, HOUR),
    'conversation': Limit(30, HOUR),
    'message': Limit(120, HOUR),
    # Pages open to anyone
    'board': Limit(240, 10 * MINUTE),
    'invite-lookup': Limit(60, 10 * MINUTE),
    'contact-ip': Limit(5, HOUR),
    'contact-all': Limit(200, DAY),
}


def client_ip(request: Request) -> str:
    # X-Forwarded-For is written by the caller, so it is never trusted. Only a header the deployment names is.
    header = get_settings().client_ip_header
    if header and request.headers.get(header):
        return request.headers[header].strip()[:64]
    return request.client.host if request.client else 'unknown'


def hit(bucket: str, identity: str) -> None:
    """Count one attempt; raise 429 once the limit for this bucket is passed."""
    limit = LIMITS[bucket]
    name = cache.key('rl', bucket, identity)
    pipe = cache.r().pipeline()
    pipe.incr(name)
    pipe.expire(name, limit.seconds, nx=True)
    pipe.ttl(name)
    count, _, ttl = pipe.execute()
    if count > limit.attempts:
        wait = max(int(ttl), 1)
        when = f'{wait} seconds' if wait < 90 else f'{(wait + 59) // 60} minutes'
        raise AppError(429, f'Too many attempts. Try again in {when}.', 'rate_limited')


def clear(bucket: str, identity: str) -> None:
    cache.delete(cache.key('rl', bucket, identity))
