"""The step between knowing a password and being let in: one short code, once, for ten minutes.

The browser holds a random cookie, the database holds the matching challenge, and only a keyed hash of the
code is stored. Five wrong tries end the challenge; limits per person stop someone starting over and over.
"""

from __future__ import annotations

import hmac
import secrets
from datetime import timedelta

from fastapi import BackgroundTasks, Request, Response
from pymongo import ReturnDocument

from ..core import db
from ..core.config import get_settings
from ..core.crypto import fingerprint
from ..core.errors import AppError
from ..core.ratelimit import clear, hit
from ..core.security import new_token, token_hash
from . import mail, two_step

MINUTES, TRIES, SENDS, RESEND_AFTER = 10, 5, 4, 30
SEND = {
    'register': mail.register_code,
    'login': mail.login_code,
    'reset': mail.reset_code,
    'email': mail.new_email_code,
}
PATH = '/api/v1/auth'


def cookie() -> str:
    return '__Secure-hb_step' if get_settings().cookie_secure else 'hb_step'


def drop_cookie(response: Response) -> None:
    response.delete_cookie(
        cookie(), path=PATH, secure=get_settings().cookie_secure, httponly=True, samesite='strict'
    )


def masked(email: str) -> str:
    local, _, domain = email.partition('@')
    return f'{local[:2]}{"•" * 4}@{domain}'


def _hash(challenge_id: str, code: str) -> str:
    return fingerprint('code', challenge_id, code)


def view(row: dict) -> dict:
    return {
        'step': row['kind'],
        'method': row['method'],
        'to': masked(row['email']) if row['method'] == 'email' else None,
        'resend_after': RESEND_AFTER,
        'in_log': row['method'] == 'email' and not mail.delivers(),
    }


def start(
    kind: str,
    email: str,
    response: Response,
    background: BackgroundTasks,
    *,
    user_id: str | None = None,
    method: str = 'email',
    payload: dict | None = None,
    decoy: bool = False,
) -> dict:
    """`decoy` answers exactly like the real thing when there is no account to protect, and can never succeed."""
    if method == 'email':
        hit('mail-to', f'{kind}|{email}')
    token = new_token()
    cid, code, now = token_hash(token), f'{secrets.randbelow(10**6):06d}', db.now()
    row = {
        '_id': cid,
        'kind': kind,
        'method': method,
        'email': email,
        'user_id': user_id,
        'code': _hash(cid, code) if method == 'email' else None,
        'tries': 0,
        'sends': 1,
        'sent_at': now,
        'created_at': now,
        'expires_at': now + timedelta(minutes=MINUTES),
        'payload': payload or {},
        'decoy': decoy,
    }
    db.db().challenges.insert_one(row)
    if method == 'email' and not decoy:
        background.add_task(SEND[kind], email, code)
    response.set_cookie(
        cookie(),
        token,
        httponly=True,
        secure=get_settings().cookie_secure,
        samesite='strict',
        max_age=MINUTES * 60,
        path=PATH,
    )
    return view(row)


def expired() -> AppError:
    return AppError(410, 'That code has expired. Start again to receive a new one.', 'code_expired')


def _id(request: Request) -> str:
    token = request.cookies.get(cookie())
    if not token:
        raise expired()
    return token_hash(token)


def current(request: Request) -> dict | None:
    token = request.cookies.get(cookie())
    row = (
        db.db().challenges.find_one(
            {'_id': token_hash(token), 'expires_at': {'$gt': db.now()}, 'tries': {'$lt': TRIES}}
        )
        if token
        else None
    )
    return view(row) if row else None


def resend(request: Request, background: BackgroundTasks) -> dict:
    cid, now = _id(request), db.now()
    code = f'{secrets.randbelow(10**6):06d}'
    row = db.db().challenges.find_one({'_id': cid, 'method': 'email', 'expires_at': {'$gt': now}})
    if not row:
        raise expired()
    if row['sends'] >= SENDS:
        raise AppError(
            429, 'Several codes have already been sent. Start again in a few minutes.', 'rate_limited'
        )
    hit('mail-to', f'{row["kind"]}|{row["email"]}')
    fresh = db.db().challenges.find_one_and_update(
        {'_id': cid, 'sends': row['sends'], 'sent_at': {'$lte': now - timedelta(seconds=RESEND_AFTER)}},
        {
            '$set': {
                'code': _hash(cid, code),
                'sent_at': now,
                'expires_at': now + timedelta(minutes=MINUTES),
            },
            '$inc': {'sends': 1},
        },
        return_document=ReturnDocument.AFTER,
    )
    if not fresh:
        raise AppError(429, 'Wait 30 seconds before requesting another code.', 'rate_limited')
    if not fresh['decoy']:
        background.add_task(SEND[fresh['kind']], fresh['email'], code)
    return view(fresh)


def redeem(request: Request, response: Response, code: str, *kinds: str) -> dict:
    """Return the challenge if the code is right. It is used up in the same moment, so it cannot work twice."""
    cid = _id(request)
    row = db.db().challenges.find_one_and_update(
        {'_id': cid, 'kind': {'$in': list(kinds)}, 'expires_at': {'$gt': db.now()}, 'tries': {'$lt': TRIES}},
        {'$inc': {'tries': 1}},
        return_document=ReturnDocument.AFTER,
    )
    if not row:
        raise expired()
    who = f'{row["kind"]}|{row["user_id"] or row["email"]}'
    hit('code', who)
    hit('code-day', who)
    code = ''.join(code.split())
    if row['method'] == 'app':
        right = two_step.check(row['user_id'], code)
    else:
        right = not row['decoy'] and hmac.compare_digest(row['code'], _hash(cid, code))
    if not right:
        left = TRIES - row['tries']
        if left <= 0:
            db.db().challenges.delete_one({'_id': cid})
            raise AppError(410, 'Too many incorrect codes. Start again to receive a new one.', 'code_expired')
        raise AppError(
            422,
            'That code is not right.',
            'bad_code',
            {'code': f'Incorrect code. {left} {"attempt" if left == 1 else "attempts"} left.'},
        )
    if db.db().challenges.delete_one({'_id': cid}).deleted_count != 1:
        raise expired()
    clear('code', who)
    drop_cookie(response)
    return row
