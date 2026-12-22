"""Getting in and out: sign-in, one-time codes, sign-up and password reset."""

from __future__ import annotations

import logging
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Request, Response
from pydantic import BaseModel, Field

from ...core import db
from ...core.errors import AppError, invalid
from ...core.ratelimit import clear, client_ip, hit
from ...core.security import check_login, hash_password, password_problem
from ...services import challenges, invitations, mail, policies, registration, two_step
from ..fields import Email, NewPassword, OneLine, Password
from ..sessions import (
    cookie,
    drop_cookie,
    end_all_sessions,
    end_session,
    forget_user,
    load_user,
    sign_in,
    start_session,
)

log = logging.getLogger('healthbridge.auth')
router = APIRouter(prefix='/auth', tags=['signing in'])


class Login(BaseModel):
    email: Email
    password: Password


class Register(BaseModel):
    account_type: Literal['patient', 'clinic']
    name: OneLine = Field(min_length=2, max_length=100)
    email: Email
    password: NewPassword
    clinic_name: OneLine = Field(default='', max_length=160)
    city: OneLine = Field(default='', max_length=80)
    specialty: OneLine = Field(default='', max_length=120)
    invitation: str = Field(default='', max_length=200)
    accepted_terms: bool = False


class CodeIn(BaseModel):
    code: str = Field(min_length=6, max_length=20)
    remember: bool = False


class Forgot(BaseModel):
    email: Email


class Reset(BaseModel):
    code: str = Field(min_length=6, max_length=20)
    password: NewPassword


def open_signup() -> bool:
    """Without email there is no way to check that an address belongs to the person typing it."""
    return mail.available()


@router.get('/options', summary='Whether sign-up and email codes are available')
def options():
    return {'sign_up': open_signup(), 'password_reset': mail.available()}


@router.post('/login', summary='Sign in with email and password')
def login(body: Login, request: Request, response: Response, background: BackgroundTasks):
    here = f'{body.email}|{client_ip(request)}'
    hit('login-ip', client_ip(request))
    hit('login-here', here)
    hit('login-email', body.email)
    user = db.db().users.find_one({'email': body.email})
    if not check_login(body.password, (user or {}).get('password_hash')):
        log.info('sign-in refused', extra={'user': (user or {}).get('_id'), 'ip': client_ip(request)})
        raise AppError(401, 'Incorrect email or password.', 'bad_credentials')
    if user.get('status', 'active') != 'active':
        raise AppError(403, 'This account was deactivated. Contact your clinic administrator.', 'deactivated')
    clear('login-here', here)
    # Second step: the authenticator app if there is one, else a code by email on devices we do not know.
    if not user.get('is_demo') and not two_step.is_trusted(user['_id'], request):
        if user.get('two_step'):
            return challenges.start(
                'login', body.email, response, background, user_id=user['_id'], method='app'
            )
        if mail.available():
            return challenges.start('login', body.email, response, background, user_id=user['_id'])
    return sign_in(user['_id'], request, response)


@router.get('/code', summary='The code step that is open in this browser')
def pending_code(request: Request):
    """So that reloading the page does not lose the place."""
    return challenges.current(request)


@router.post('/code', summary='Enter the one-time or authenticator code')
def enter_code(body: CodeIn, request: Request, response: Response):
    row = challenges.redeem(request, response, body.code, 'login', 'register')
    if row['kind'] == 'register':
        return finish_registration(row['payload'], request, response, verified=True)
    user = db.db().users.find_one({'_id': row['user_id'], 'status': 'active'}, {'_id': 1})
    if not user:
        raise AppError(403, 'This account was deactivated. Contact your clinic administrator.', 'deactivated')
    if row['method'] == 'email':
        db.db().users.update_one(
            {'_id': user['_id'], 'email': row['email'], 'email_verified_at': None},
            {'$set': {'email_verified_at': db.now()}},
        )
    if body.remember:
        two_step.trust_device(user['_id'], response)
    return sign_in(user['_id'], request, response)


@router.post('/code/resend', summary='Send a new code')
def resend_code(request: Request, background: BackgroundTasks):
    return challenges.resend(request, background)


@router.post('/forgot', summary='Ask for a code to choose a new password')
def forgot(body: Forgot, request: Request, response: Response, background: BackgroundTasks):
    """Answers the same whether or not the address has an account."""
    if not mail.available():
        raise AppError(
            503, 'Password reset by email is not available yet. Ask your clinic for help.', 'mail_off'
        )
    hit('forgot-ip', client_ip(request))
    user = db.db().users.find_one(
        {
            'email': body.email,
            'status': 'active',
            'password_hash': {'$type': 'string'},
            'is_demo': {'$ne': True},
        },
        {'_id': 1},
    )
    return challenges.start(
        'reset', body.email, response, background, user_id=user['_id'] if user else None, decoy=not user
    )


@router.post('/reset', summary='Choose a new password')
def reset(body: Reset, request: Request, response: Response, background: BackgroundTasks):
    """A new password alone does not sign anyone in: the authenticator step, if set up, still applies."""
    row = challenges.redeem(request, response, body.code, 'reset')
    db.db().users.update_one(
        {'_id': row['user_id']},
        {'$set': {'password_hash': hash_password(body.password), 'email_verified_at': db.now()}},
    )
    end_all_sessions(row['user_id'])
    two_step.forget_devices(row['user_id'])
    forget_user(row['user_id'])
    background.add_task(mail.notice, row['email'], 'Your password was changed.')
    return {'ok': True}


@router.post('/register', summary='Create a patient or clinic account', status_code=201)
def register(body: Register, request: Request, response: Response, background: BackgroundTasks):
    hit('join-ip' if body.invitation else 'register-ip', client_ip(request))
    if not body.accepted_terms:
        raise invalid(
            'Agree to the terms and the privacy policy to create an account.',
            {'accepted_terms': 'This is required.'},
        )
    if body.account_type == 'clinic' and len(body.clinic_name) < 2:
        raise invalid('Add the name of your clinic or hospital.', {'clinic_name': 'This is required.'})
    if body.account_type == 'clinic' and body.invitation:
        raise invalid('Invitations are for patients. Create the clinic account without one.')
    problem = password_problem(body.password, body.name, body.email)
    if problem:
        raise invalid(problem, {'password': problem})
    invitation = invitations.find_valid(body.invitation, body.email) if body.invitation else None
    if not invitation and not open_signup():
        raise AppError(
            503,
            'Sign-up is not open yet. The demo clinic is available in the meantime.',
            'signup_closed',
        )
    data = {
        **body.model_dump(exclude={'password', 'invitation', 'accepted_terms'}),
        'password_hash': hash_password(body.password),
        'invitation_id': invitation['_id'] if invitation else None,
        'terms': policies.agreement(db.now()),
    }
    if not mail.available():
        return finish_registration(data, request, response, verified=False)
    taken = registration.has_account(body.email)
    if taken:  # say nothing here; tell the owner of the address instead
        background.add_task(mail.already_registered, body.email)
    elif not invitation and (clinics := registration.clinics_waiting(body.email)):
        background.add_task(mail.record_waiting, body.email, clinics)
    return challenges.start(
        'register', body.email, response, background, payload=None if taken else data, decoy=taken
    )


def finish_registration(form: dict, request: Request, response: Response, *, verified: bool) -> dict:
    invitation = registration.check(form)
    with db.transaction() as session:
        user_id = registration.create(form, invitation, verified=verified, session=session)
        start_session(user_id, request, response, session=session)
    forget_user(user_id)
    return load_user(user_id)


@router.post('/logout', summary='Sign out')
def logout(request: Request, response: Response):
    token = request.cookies.get(cookie())
    if token:
        end_session(token)
    drop_cookie(response)
    challenges.drop_cookie(response)
    return {'ok': True}
