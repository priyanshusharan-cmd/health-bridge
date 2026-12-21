"""Sign in, registration, profile, password and device sessions."""
from __future__ import annotations

import re
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field, field_validator

from ...core import cache, db
from ...core.errors import AppError, invalid, not_found
from ...core.languages import CODES
from ...core.ratelimit import clear, client_ip, hit
from ...core.security import check_login, hash_password, initials, password_problem, verify_password
from ...services import clinic, seed
from ...services import invitations as invites
from ..deps import (COOKIE, current_user, end_all_sessions, end_session, forget_user, load_user, public_user,
                    session_hash, start_session)

router = APIRouter(tags=['account'])

EMAIL = re.compile(r'^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$')


def clean_email(value: str) -> str:
    value = value.strip().lower()
    if not EMAIL.match(value):
        raise ValueError('Enter a valid email address.')
    return value


class Login(BaseModel):
    email: str = Field(max_length=200)
    password: str = Field(min_length=1, max_length=200)

    @field_validator('email')
    @classmethod
    def valid_email(cls, value: str) -> str:
        return clean_email(value)


class Register(BaseModel):
    account_type: Literal['patient', 'clinic']
    name: str = Field(min_length=2, max_length=100)
    email: str = Field(max_length=200)
    password: str = Field(min_length=1, max_length=200)
    clinic_name: str = Field(default='', max_length=160)
    city: str = Field(default='', max_length=80)
    specialty: str = Field(default='', max_length=120)
    invitation: str = Field(default='', max_length=200)

    @field_validator('email')
    @classmethod
    def valid_email(cls, value: str) -> str:
        return clean_email(value)

    @field_validator('name', 'clinic_name', 'city', 'specialty')
    @classmethod
    def strip(cls, value: str) -> str:
        return ' '.join(value.split())

    @field_validator('password')
    @classmethod
    def strong(cls, value: str) -> str:
        problem = password_problem(value)
        if problem:
            raise ValueError(problem)
        return value


class ProfileUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=100)
    phone: str | None = Field(default=None, max_length=24)
    date_of_birth: date | None = None
    sex: Literal['female', 'male', 'other', 'unspecified'] | None = None
    language: str | None = None
    specialty: str | None = Field(default=None, max_length=120)

    @field_validator('language')
    @classmethod
    def supported(cls, value):
        if value is not None and value not in CODES:
            raise ValueError('Choose a supported language.')
        return value

    @field_validator('date_of_birth')
    @classmethod
    def plausible(cls, value):
        if value and (value > date.today() or value.year < 1900):
            raise ValueError('Enter a real date of birth.')
        return value


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=1, max_length=200)

    @field_validator('new_password')
    @classmethod
    def strong(cls, value: str) -> str:
        problem = password_problem(value)
        if problem:
            raise ValueError(problem)
        return value


class AccountDelete(BaseModel):
    password: str = Field(min_length=1, max_length=200)


@router.post('/auth/login')
def login(body: Login, request: Request, response: Response):
    # Few tries per person and place, so a stranger cannot lock someone out; a higher cap per account
    # still holds when the attempts come from many addresses.
    here = f'{body.email}|{client_ip(request)}'
    hit('login-ip', client_ip(request), 60, 600)
    hit('login-here', here, 8, 900)
    hit('login-email', body.email, 40, 900)
    if body.email.endswith('@healthbridge.demo'):
        seed.ensure_demo()
    user = db.db().users.find_one({'email': body.email})
    if not check_login(body.password, (user or {}).get('password_hash')):
        raise AppError(401, 'That email and password do not match.', 'bad_credentials')
    if user.get('status', 'active') != 'active':
        raise AppError(403, 'This account was deactivated. Contact your clinic administrator.', 'deactivated')
    clear('login-here', here)
    start_session(user['_id'], request, response)
    db.db().users.update_one({'_id': user['_id']}, {'$set': {'last_login_at': db.now()}})
    return load_user(user['_id'])


@router.post('/auth/register', status_code=201)
def register(body: Register, request: Request, response: Response):
    hit('register-ip', client_ip(request), 10, 3600)
    if body.account_type == 'clinic' and len(body.clinic_name) < 2:
        raise invalid('Add the name of your clinic or hospital.', {'clinic_name': 'This is required.'})
    if body.account_type == 'clinic' and body.invitation:
        raise invalid('Invitations are for patients. Create the clinic account without one.')
    invitation = invites.find_valid(body.invitation, body.email) if body.invitation else None
    kind = invitation.get('kind', 'patient') if invitation else None
    taken = db.db().users.find_one({'email': body.email}, {'_id': 1, 'password_hash': 1})
    if taken and not (kind == 'claim' and taken['_id'] == invitation['patient_id'] and not taken.get('password_hash')):
        if not taken.get('password_hash'):
            raise AppError(409, 'A clinic has already registered this email. Ask its front desk for your login link.', 'email_taken', {'email': 'Registered by a clinic.'})
        raise AppError(409, 'An account with this email already exists. Sign in instead.', 'email_taken', {'email': 'Already registered.'})

    created = db.now()
    if kind == 'claim':
        user_id = invitation['patient_id']
        with db.transaction() as session:
            invites.use(invitation, user_id, session)
            db.db().users.update_one({'_id': user_id}, {'$set': {'password_hash': hash_password(body.password), 'last_login_at': created}}, session=session)
            start_session(user_id, request, response, session=session)
        forget_user(user_id)
        return load_user(user_id)

    user_id = db.new_id()
    staff = kind == 'staff'
    role = invitation['role'] if staff else 'patient' if body.account_type == 'patient' else 'clinician'
    user = {
        '_id': user_id, 'email': body.email, 'name': body.name, 'initials': initials(body.name), 'password_hash': hash_password(body.password), 'role': role, 'status': 'active',
        'is_admin': bool(invitation.get('is_admin')) if staff else body.account_type == 'clinic', 'department': invitation.get('department', '') if staff else '',
        'language': 'en', 'phone': '', 'specialty': body.specialty if role == 'clinician' else '',
        # Someone who joins the demo clinic's staff belongs to the demo and is cleared with it.
        'organization_id': invitation['organization_id'] if staff else None, 'is_demo': staff and invitation['organization_id'] == seed.CLINIC_ID, 'created_at': created, 'last_login_at': created,
    }
    with db.transaction() as session:
        if body.account_type == 'clinic':
            user['organization_id'] = clinic.create_org(body.clinic_name, body.city, user_id, session)
        db.db().users.insert_one(user, session=session)
        if staff:
            invites.use(invitation, user_id, session)
        elif invitation:
            invites.accept(invitation, user, session=session)
        start_session(user_id, request, response, session=session)
    return load_user(user_id)


@router.post('/auth/logout')
def logout(request: Request, response: Response):
    token = request.cookies.get(COOKIE)
    if token:
        end_session(token)
    response.delete_cookie(COOKIE, path='/')
    return {'ok': True}


@router.get('/me')
def me(user=Depends(current_user)):
    return user


@router.patch('/me')
def update_me(body: ProfileUpdate, user=Depends(current_user)):
    changes = body.model_dump(exclude_unset=True)
    if 'name' in changes:
        changes['name'] = ' '.join(changes['name'].split())
        changes['initials'] = initials(changes['name'])
    if 'phone' in changes:
        changes['phone_digits'] = re.sub(r'\D', '', changes['phone'] or '')[-10:]
    if 'date_of_birth' in changes and changes['date_of_birth']:
        changes['date_of_birth'] = changes['date_of_birth'].isoformat()
    if user['role'] != 'clinician':
        changes.pop('specialty', None)
    if changes:
        db.db().users.update_one({'_id': user['id']}, {'$set': changes})
        forget_user(user['id'])
    return load_user(user['id'])


@router.post('/me/password')
def change_password(body: PasswordChange, request: Request, response: Response, user=Depends(current_user)):
    if user['is_demo']:
        raise AppError(403, 'Demo account passwords are shared and cannot be changed. Create your own account to set one.', 'demo_locked')
    hit('password', user['id'], 6, 900)
    row = db.db().users.find_one({'_id': user['id']})
    if not verify_password(body.current_password, row['password_hash']):
        raise invalid('Your current password is not right.', {'current_password': 'Incorrect password.'})
    if body.current_password == body.new_password:
        raise invalid('Choose a password you have not used here.', {'new_password': 'Same as the current password.'})
    db.db().users.update_one({'_id': user['id']}, {'$set': {'password_hash': hash_password(body.new_password)}})
    end_all_sessions(user['id'])
    start_session(user['id'], request, response)
    clear('password', user['id'])
    return {'ok': True}


@router.get('/me/sessions')
def sessions(request: Request, user=Depends(current_user)):
    current = session_hash(request)
    rows = db.db().sessions.find({'user_id': user['id'], 'expires_at': {'$gt': db.now()}}).sort('last_seen_at', -1)
    return [{
        'id': row['_id'][:16], 'current': row['_id'] == current, 'user_agent': row.get('user_agent', ''),
        'ip': row.get('ip', ''), 'created_at': db.serialize(row['created_at']), 'last_seen_at': db.serialize(row.get('last_seen_at')),
    } for row in rows]


@router.delete('/me/sessions/{session_id}')
def revoke_session(session_id: str, request: Request, user=Depends(current_user)):
    if len(session_id) != 16:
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


@router.post('/me/sessions/revoke-others')
def revoke_others(request: Request, user=Depends(current_user)):
    return {'ended': end_all_sessions(user['id'], keep=session_hash(request))}


@router.delete('/me')
def delete_account(body: AccountDelete, request: Request, response: Response, user=Depends(current_user)):
    if user['is_demo']:
        raise AppError(403, 'Demo accounts are shared and cannot be deleted.', 'demo_locked')
    hit('delete-account', user['id'], 5, 900)
    row = db.db().users.find_one({'_id': user['id']})
    if not verify_password(body.password, row['password_hash']):
        raise invalid('That password is not right.', {'password': 'Incorrect password.'})
    from ...services.accounts import erase_user
    erase_user(user)
    end_all_sessions(user['id'])
    forget_user(user['id'])
    response.delete_cookie(COOKIE, path='/')
    return {'ok': True}
