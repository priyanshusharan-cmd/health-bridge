"""Authenticator-app codes (TOTP, RFC 6238), recovery codes and devices that may skip the second step."""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import struct
import time
from datetime import timedelta
from urllib.parse import quote

from fastapi import Request, Response

from ..core import db
from ..core.config import get_settings
from ..core.crypto import fingerprint, seal, unseal
from ..core.security import new_token, token_hash

PERIOD, DIGITS, TRUST_DAYS, RECOVERY_CODES = 30, 6, 30, 10
SETUP_MINUTES = 20  # to scan the picture and enter the first code
ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'  # nothing that is easy to misread
PATH = '/api/v1/auth'


def totp(secret: str, step: int) -> str:
    digest = hmac.new(
        base64.b32decode(secret), struct.pack('>Q', step), hashlib.sha1
    ).digest()  # SHA-1 is what authenticator apps support
    at = digest[-1] & 15
    return f'{(struct.unpack(">I", digest[at : at + 4])[0] & 0x7FFFFFFF) % 10**DIGITS:0{DIGITS}d}'


def current_step() -> int:
    """Authenticator codes change with this number, every PERIOD seconds."""
    return int(time.time()) // PERIOD


def matching_step(secret: str, code: str) -> int | None:
    """The time step this code belongs to, allowing one step either way for clocks that drift."""
    now = current_step()
    found = None
    for step in (now - 1, now, now + 1):
        if hmac.compare_digest(totp(secret, step), code):
            found = step
    return found


def begin(user: dict) -> dict:
    secret = base64.b32encode(secrets.token_bytes(20)).decode()
    db.db().users.update_one(
        {'_id': user['id']},
        {'$set': {'two_step_pending': {'secret': seal(secret, user['id']), 'at': db.now()}}},
    )
    label = quote(f'HealthBridge:{user["email"]}')
    return {
        'secret': secret,
        'uri': f'otpauth://totp/{label}?secret={secret}&issuer=HealthBridge&digits={DIGITS}&period={PERIOD}',
    }


def _new_recovery(user_id: str) -> tuple[list[str], list[str]]:
    codes = [''.join(secrets.choice(ALPHABET) for _ in range(10)) for _ in range(RECOVERY_CODES)]
    return [f'{c[:5]}-{c[5:]}' for c in codes], [fingerprint('recovery', user_id, c) for c in codes]


def enable(user_id: str, code: str) -> list[str] | None:
    row = db.db().users.find_one({'_id': user_id}, {'two_step_pending': 1}) or {}
    pending = row.get('two_step_pending')
    if not pending or pending['at'] < db.now() - timedelta(minutes=SETUP_MINUTES):
        return None
    secret = unseal(pending['secret'], user_id)
    step = matching_step(secret, ''.join(code.split())) if secret else None
    if step is None:
        return None
    shown, stored = _new_recovery(user_id)
    done = db.db().users.update_one(
        {'_id': user_id, 'two_step_pending.secret': pending['secret']},
        {
            '$set': {
                'two_step': {
                    'secret': pending['secret'],
                    'last_step': step,
                    'recovery': stored,
                    'enabled_at': db.now(),
                }
            },
            '$unset': {'two_step_pending': ''},
        },
    )
    return shown if done.modified_count else None


def check(user_id: str, code: str) -> bool:
    """An app code works once, and so does a recovery code. Both are used up by the same query that accepts them."""
    code = code.replace('-', '').replace(' ', '').upper()
    users = db.db().users
    if len(code) == DIGITS and code.isascii() and code.isdigit():
        row = users.find_one({'_id': user_id, 'two_step': {'$type': 'object'}}, {'two_step': 1})
        secret = unseal(row['two_step']['secret'], user_id) if row else None
        step = matching_step(secret, code) if secret else None
        return (
            step is not None
            and users.update_one(
                {'_id': user_id, 'two_step.last_step': {'$lt': step}}, {'$set': {'two_step.last_step': step}}
            ).modified_count
            == 1
        )
    if len(code) == 10:
        used = fingerprint('recovery', user_id, code)
        return (
            users.update_one(
                {'_id': user_id, 'two_step.recovery': used}, {'$pull': {'two_step.recovery': used}}
            ).modified_count
            == 1
        )
    return False


def renew_recovery(user_id: str) -> list[str]:
    shown, stored = _new_recovery(user_id)
    db.db().users.update_one(
        {'_id': user_id, 'two_step': {'$type': 'object'}}, {'$set': {'two_step.recovery': stored}}
    )
    return shown


def turn_off(user_id: str) -> None:
    db.db().users.update_one({'_id': user_id}, {'$unset': {'two_step': '', 'two_step_pending': ''}})
    forget_devices(user_id)


# ---------- Devices the person ticked "do not ask again" on ----------


def _cookie() -> str:
    return '__Secure-hb_device' if get_settings().cookie_secure else 'hb_device'


def trust_device(user_id: str, response: Response) -> None:
    token = new_token()
    db.db().trusted_devices.insert_one(
        {
            '_id': token_hash(token),
            'user_id': user_id,
            'created_at': db.now(),
            'expires_at': db.now() + timedelta(days=TRUST_DAYS),
        }
    )
    response.set_cookie(
        _cookie(),
        token,
        httponly=True,
        secure=get_settings().cookie_secure,
        samesite='strict',
        max_age=TRUST_DAYS * 86400,
        path=PATH,
    )


def is_trusted(user_id: str, request: Request) -> bool:
    token = request.cookies.get(_cookie())
    return (
        bool(token)
        and db.db().trusted_devices.count_documents(
            {'_id': token_hash(token), 'user_id': user_id, 'expires_at': {'$gt': db.now()}}, limit=1
        )
        > 0
    )


def forget_devices(user_id: str) -> None:
    db.db().trusted_devices.delete_many({'user_id': user_id})
