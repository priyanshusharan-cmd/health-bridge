"""A person's own account: profile, password, devices and closing it."""

from __future__ import annotations

import re

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from pydantic import BaseModel, Field, field_validator

from ...core import cache, db
from ...core.errors import AppError, invalid, not_found
from ...core.languages import CODES
from ...core.ratelimit import clear, hit
from ...core.security import hash_password, initials, password_problem, verify_password
from ...services import accounts, clinic, mail, two_step
from ..deps import current_user
from ..fields import BirthDate, NewPassword, OneLine, Password, Sex
from ..sessions import drop_cookie, end_all_sessions, forget_user, load_user, session_hash, start_session

router = APIRouter(prefix='/me', tags=['account'])
SESSION_ID = 16  # characters of a session's hash, enough to name it and useless for signing in


class ProfileUpdate(BaseModel):
    name: OneLine | None = Field(default=None, min_length=2, max_length=100)
    phone: str | None = Field(default=None, max_length=24)
    date_of_birth: BirthDate | None = None
    sex: Sex | None = None
    language: str | None = None
    specialty: str | None = Field(default=None, max_length=120)

    @field_validator('language')
    @classmethod
    def supported(cls, value):
        if value is not None and value not in CODES:
            raise ValueError('Choose a supported language.')
        return value


class PasswordChange(BaseModel):
    current_password: Password
    new_password: NewPassword


class AccountDelete(BaseModel):
    password: Password


@router.get('', summary='The signed-in account')
def me(user=Depends(current_user)):
    return user


@router.patch('', summary='Change profile details')
def update_me(body: ProfileUpdate, user=Depends(current_user)):
    changes = body.model_dump(exclude_unset=True)
    if 'name' in changes:
        changes['initials'] = initials(changes['name'])
    if 'phone' in changes:
        changes['phone_digits'] = clinic.digits(changes['phone'] or '')
    if 'date_of_birth' in changes and changes['date_of_birth']:
        changes['date_of_birth'] = changes['date_of_birth'].isoformat()
    if user['role'] != 'clinician':
        changes.pop('specialty', None)
    if changes:
        db.db().users.update_one({'_id': user['id']}, {'$set': changes})
        forget_user(user['id'])
    return load_user(user['id'])


@router.post('/password', summary='Change password and sign out other devices')
def change_password(
    body: PasswordChange,
    request: Request,
    response: Response,
    background: BackgroundTasks,
    user=Depends(current_user),
):
    if user['is_demo']:
        raise AppError(
            403,
            'Demo accounts are shared, so the password cannot be changed.',
            'demo_locked',
        )
    hit('password', user['id'])
    row = db.db().users.find_one({'_id': user['id']})
    if not verify_password(body.current_password, row['password_hash']):
        raise invalid('Your current password is incorrect.', {'current_password': 'Incorrect password.'})
    if body.current_password == body.new_password:
        raise invalid(
            'Choose a password you have not used here.', {'new_password': 'Same as the current password.'}
        )
    problem = password_problem(body.new_password, user['name'], user['email'])
    if problem:
        raise invalid(problem, {'new_password': problem})
    db.db().users.update_one(
        {'_id': user['id']}, {'$set': {'password_hash': hash_password(body.new_password)}}
    )
    end_all_sessions(user['id'])
    two_step.forget_devices(user['id'])
    start_session(user['id'], request, response)
    clear('password', user['id'])
    background.add_task(mail.notice, user['email'], 'Your password was changed.')
    return {'ok': True}


@router.get('/sessions', summary='Devices that are signed in')
def sessions(request: Request, user=Depends(current_user)):
    current = session_hash(request)
    rows = (
        db.db()
        .sessions.find({'user_id': user['id'], 'expires_at': {'$gt': db.now()}})
        .sort('last_seen_at', -1)
    )
    return [
        {
            'id': row['_id'][:SESSION_ID],
            'current': row['_id'] == current,
            'user_agent': row.get('user_agent', ''),
            'ip': row.get('ip', ''),
            'created_at': db.serialize(row['created_at']),
            'last_seen_at': db.serialize(row.get('last_seen_at')),
        }
        for row in rows
    ]


@router.delete('/sessions/{session_id}', summary='Sign out one device')
def revoke_session(session_id: str, request: Request, user=Depends(current_user)):
    if len(session_id) != SESSION_ID:
        raise not_found('That session')
    current = session_hash(request)
    row = db.db().sessions.find_one({'user_id': user['id'], '_id': {'$regex': f'^{re.escape(session_id)}'}})
    if not row:
        raise not_found('That session')
    if row['_id'] == current:
        raise invalid('Use Sign out to end this session.')
    db.db().sessions.delete_one({'_id': row['_id']})
    cache.delete(cache.key('session', row['_id']))
    return {'ok': True}


@router.post('/sessions/revoke-others', summary='Sign out all other devices')
def revoke_others(request: Request, user=Depends(current_user)):
    two_step.forget_devices(user['id'])
    return {'ended': end_all_sessions(user['id'], keep=session_hash(request))}


@router.delete('', summary='Delete the account')
def delete_account(body: AccountDelete, request: Request, response: Response, user=Depends(current_user)):
    if user['is_demo']:
        raise AppError(403, 'Demo accounts are shared and cannot be deleted.', 'demo_locked')
    hit('delete-account', user['id'])
    row = db.db().users.find_one({'_id': user['id']})
    if not verify_password(body.password, row['password_hash']):
        raise invalid('That password is not right.', {'password': 'Incorrect password.'})
    accounts.erase_user(user)
    end_all_sessions(user['id'])
    forget_user(user['id'])
    drop_cookie(response)
    return {'ok': True}
