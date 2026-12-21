"""Authentication and authorisation dependencies."""
from __future__ import annotations

from datetime import timedelta

from fastapi import Depends, Request, Response

from ..core import cache, db, permissions
from ..core.config import get_settings
from ..core.errors import AppError, forbidden, not_found
from ..core.ratelimit import client_ip
from ..core.security import new_token, token_hash

COOKIE = 'hb_session'
USER_TTL = 300


def public_user(user: dict) -> dict:
    org = None
    if user.get('organization_id'):
        row = db.db().organizations.find_one({'_id': user['organization_id']}, {'name': 1, 'city': 1})
        if row:
            org = {'id': row['_id'], 'name': row['name'], 'city': row.get('city', '')}
    return db.serialize({
        '_id': user['_id'], 'name': user['name'], 'email': user['email'], 'role': user['role'],
        'initials': user.get('initials', ''), 'language': user.get('language', 'en'),
        'date_of_birth': user.get('date_of_birth'), 'sex': user.get('sex'), 'phone': user.get('phone', ''),
        'specialty': user.get('specialty', ''), 'department': user.get('department', ''), 'organization': org,
        'is_admin': bool(user.get('is_admin')), 'permissions': sorted(permissions.grants(user)), 'is_demo': bool(user.get('is_demo')),
        'created_at': user.get('created_at'),
    })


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
    old = request.cookies.get(COOKIE)
    if old:
        end_session(old)
    settings = get_settings()
    token = new_token()
    hashed = token_hash(token)
    created = db.now()
    expires = created + timedelta(hours=settings.session_hours)
    db.db().sessions.insert_one({
        '_id': hashed, 'user_id': user_id, 'created_at': created, 'last_seen_at': created, 'expires_at': expires,
        'user_agent': request.headers.get('user-agent', '')[:300], 'ip': client_ip(request),
    }, session=session)
    cache.r().set(cache.key('session', hashed), user_id, ex=settings.session_hours * 3600)
    response.set_cookie(COOKIE, token, httponly=True, secure=settings.cookie_secure, samesite='lax',
                        max_age=settings.session_hours * 3600, path='/')


def end_session(token: str) -> None:
    hashed = token_hash(token)
    db.db().sessions.delete_one({'_id': hashed})
    cache.delete(cache.key('session', hashed))


def end_all_sessions(user_id: str, keep: str | None = None) -> int:
    hashes = [row['_id'] for row in db.db().sessions.find({'user_id': user_id}, {'_id': 1}) if row['_id'] != keep]
    if hashes:
        db.db().sessions.delete_many({'_id': {'$in': hashes}})
        cache.delete(*[cache.key('session', h) for h in hashes])
    return len(hashes)


def session_hash(request: Request) -> str | None:
    token = request.cookies.get(COOKIE)
    return token_hash(token) if token else None


def current_user(request: Request) -> dict:
    hashed = session_hash(request)
    if not hashed:
        raise AppError(401, 'Sign in to continue.', 'unauthenticated')
    user_id = cache.r().get(cache.key('session', hashed))
    if not user_id:
        row = db.db().sessions.find_one({'_id': hashed, 'expires_at': {'$gt': db.now()}})
        if not row:
            raise AppError(401, 'Your session has ended. Sign in again.', 'unauthenticated')
        user_id = row['user_id']
        remaining = int((row['expires_at'] - db.now()).total_seconds())
        if remaining > 0:
            cache.r().set(cache.key('session', hashed), user_id, ex=remaining)
    if cache.r().set(cache.key('seen', hashed), '1', ex=300, nx=True):
        db.db().sessions.update_one({'_id': hashed}, {'$set': {'last_seen_at': db.now()}})
    user = load_user(user_id)
    if not user:
        raise AppError(401, 'Your account is no longer available.', 'unauthenticated')
    request.state.user = user
    return user


def clinician(user: dict = Depends(current_user)) -> dict:
    if user['role'] != 'clinician':
        raise forbidden('Only clinicians can do this.')
    return user


def patient(user: dict = Depends(current_user)) -> dict:
    if user['role'] != 'patient':
        raise forbidden('Only patients can do this.')
    return user


def allow(area: str):
    """Dependency: a staff member of a clinic whose role covers this area."""
    def check(user: dict = Depends(current_user)) -> dict:
        if not user.get('organization') or not permissions.has(user, area):
            raise forbidden('Your role does not include this. Ask your clinic administrator.')
        return user
    return check


def org_id(user: dict) -> str:
    return user['organization']['id']


def registered(organization_id: str, patient_id: str) -> bool:
    return db.db().org_patients.count_documents({'org_id': organization_id, 'patient_id': patient_id}, limit=1) > 0


def on_care_team(user: dict, patient_id: str) -> bool:
    return user['role'] == 'clinician' and db.db().care_team.count_documents({'clinician_id': user['id'], 'patient_id': patient_id}, limit=1) > 0


def can_access(user: dict, patient_id: str, area: str = 'chart') -> bool:
    """`chart` covers records, briefs, notes and messages. Other areas follow the role's grants."""
    if user['role'] == 'patient':
        return user['id'] == patient_id
    if on_care_team(user, patient_id):
        return True
    return area != 'chart' and bool(user.get('organization')) and permissions.has(user, area) and registered(org_id(user), patient_id)


def ensure_access(user: dict, patient_id: str, area: str = 'chart') -> None:
    if can_access(user, patient_id, area):
        return
    if user['role'] == 'patient':
        raise forbidden('You can only see your own records.')
    raise forbidden('This patient is not on your care list.' if user['role'] == 'clinician' else 'Your role does not include this part of the record.')


def log_view(user: dict, patient_id: str, what: str) -> None:
    """Note that a staff member opened this patient's information, once per person and hour."""
    if user['role'] == 'patient':
        return
    if cache.r().set(cache.key('viewed', user['id'], patient_id, what), '1', ex=3600, nx=True):
        db.db().access_log.insert_one({'_id': db.new_id(), 'org_id': (user.get('organization') or {}).get('id'), 'patient_id': patient_id,
                                       'user': {'id': user['id'], 'name': user['name'], 'role': user['role']}, 'what': what, 'at': db.now()})


def patient_or_404(patient_id: str) -> dict:
    row = db.db().users.find_one({'_id': patient_id, 'role': 'patient', 'status': {'$ne': 'closed'}})
    if not row:
        raise not_found('That patient')
    return row
