"""Sign-in sessions: the cookie, the stored session, and the account it belongs to."""

from __future__ import annotations

from datetime import timedelta

from fastapi import Request, Response

from ..core import cache, db, permissions
from ..core.config import get_settings
from ..core.ratelimit import client_ip
from ..core.security import new_token, token_hash
from ..services import challenges

USER_TTL = 300
SEEN_EVERY = 300


def cookie() -> str:
    """`__Host-` makes the browser refuse this cookie from any other host, subdomains included."""
    return '__Host-hb_session' if get_settings().cookie_secure else 'hb_session'


def drop_cookie(response: Response) -> None:
    response.delete_cookie(
        cookie(), path='/', secure=get_settings().cookie_secure, httponly=True, samesite='lax'
    )


def public_user(user: dict) -> dict:
    org, required = None, False
    if user.get('organization_id'):
        row = db.db().organizations.find_one(
            {'_id': user['organization_id']}, {'name': 1, 'city': 1, 'require_two_step': 1}
        )
        if row:
            required = (
                bool(row.get('require_two_step')) and user['role'] != 'patient' and not user.get('is_demo')
            )
            org = {'id': row['_id'], 'name': row['name'], 'city': row.get('city', '')}
    return db.serialize(
        {
            '_id': user['_id'],
            'name': user['name'],
            'email': user['email'],
            'role': user['role'],
            'initials': user.get('initials', ''),
            'language': user.get('language', 'en'),
            'date_of_birth': user.get('date_of_birth'),
            'sex': user.get('sex'),
            'phone': user.get('phone', ''),
            'specialty': user.get('specialty', ''),
            'department': user.get('department', ''),
            'organization': org,
            'is_admin': bool(user.get('is_admin')),
            'permissions': sorted(permissions.grants(user)),
            'is_demo': bool(user.get('is_demo')),
            'two_step': bool(user.get('two_step')),
            'two_step_required': required,
            'created_at': user.get('created_at'),
        }
    )


def load_user(user_id: str) -> dict | None:
    cached = cache.get_json(cache.key('user', user_id))
    if cached:
        return cached
    row = db.db().users.find_one({'_id': user_id})
    if not row or row.get('status', 'active') != 'active':
        return None
    user = public_user(row)
    cache.set_json(cache.key('user', user_id), user, USER_TTL)
    return user


def forget_user(user_id: str) -> None:
    cache.delete(cache.key('user', user_id))


def start_session(user_id: str, request: Request, response: Response, session=None) -> None:
    challenges.drop_cookie(response)  # a code someone else asked for here and never entered
    old = request.cookies.get(cookie())
    if old:
        end_session(old)
    settings = get_settings()
    token = new_token()
    hashed = token_hash(token)
    created = db.now()
    expires = created + timedelta(hours=settings.session_hours)
    db.db().sessions.insert_one(
        {
            '_id': hashed,
            'user_id': user_id,
            'created_at': created,
            'last_seen_at': created,
            'expires_at': expires,
            'user_agent': request.headers.get('user-agent', '')[:300],
            'ip': client_ip(request),
        },
        session=session,
    )
    _remember(hashed, user_id, expires)
    response.set_cookie(
        cookie(),
        token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite='lax',
        max_age=settings.session_hours * 3600,
        path='/',
    )


def sign_in(user_id: str, request: Request, response: Response) -> dict:
    start_session(user_id, request, response)
    db.db().users.update_one({'_id': user_id}, {'$set': {'last_login_at': db.now()}})
    return load_user(user_id)


def _remember(hashed: str, user_id: str, expires) -> None:
    cache.r().set(
        cache.key('session', hashed),
        f'{user_id}|{int(expires.timestamp())}',
        ex=get_settings().session_idle_minutes * 60,
    )


def session_owner(hashed: str) -> str | None:
    """Whose session this is, or None when it is over. Asking also pushes the idle limit back."""
    # The absolute end is stored with the session and never moves.
    idle = get_settings().session_idle_minutes * 60
    user_id, _, ends = (cache.r().getex(cache.key('session', hashed), ex=idle) or '').partition('|')
    if not ends or int(ends) <= db.now().timestamp():
        row = live_session(hashed)
        if not row:
            return None
        user_id = row['user_id']
        _remember(hashed, user_id, row['expires_at'])
    if cache.r().set(cache.key('seen', hashed), '1', ex=SEEN_EVERY, nx=True):
        db.db().sessions.update_one({'_id': hashed}, {'$set': {'last_seen_at': db.now()}})
    return user_id


def live_session(hashed: str) -> dict | None:
    """The stored session, unless it is over or nobody has used it for the idle limit."""
    now = db.now()
    idle = now - timedelta(minutes=get_settings().session_idle_minutes, seconds=SEEN_EVERY)
    return db.db().sessions.find_one(
        {'_id': hashed, 'expires_at': {'$gt': now}, 'last_seen_at': {'$gt': idle}}
    )


def end_session(token: str) -> None:
    hashed = token_hash(token)
    db.db().sessions.delete_one({'_id': hashed})
    cache.delete(cache.key('session', hashed))


def end_all_sessions(user_id: str, keep: str | None = None) -> int:
    hashes = [
        row['_id'] for row in db.db().sessions.find({'user_id': user_id}, {'_id': 1}) if row['_id'] != keep
    ]
    if hashes:
        db.db().sessions.delete_many({'_id': {'$in': hashes}})
        cache.delete(*[cache.key('session', h) for h in hashes])
    return len(hashes)


def session_hash(request: Request) -> str | None:
    token = request.cookies.get(cookie())
    return token_hash(token) if token else None
