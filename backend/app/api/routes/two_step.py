"""Set up, renew and turn off two-step sign-in for your own account."""

from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from pydantic import BaseModel, Field

from ...core import db
from ...core.errors import AppError, conflict, invalid
from ...core.ratelimit import clear, hit
from ...core.security import verify_password
from ...services import mail, two_step
from ..deps import current_user
from ..sessions import end_all_sessions, forget_user, session_hash

router = APIRouter(prefix='/me/two-step', tags=['account'])
FRESH_MINUTES = 10


class BeginIn(BaseModel):
    password: str = Field(default='', max_length=200)


class CodeIn(BaseModel):
    code: str = Field(min_length=6, max_length=20)


class ConfirmIn(CodeIn):
    password: str = Field(min_length=1, max_length=200)


def own_account(user: dict = Depends(current_user)) -> dict:
    if user['is_demo']:
        raise AppError(
            403,
            'Two-step sign-in is unavailable for demo accounts, because they are shared.',
            'demo_locked',
        )
    return user


def confirm_password(user: dict, password: str) -> dict:
    hit('password', user['id'])
    row = db.db().users.find_one({'_id': user['id']})
    if not verify_password(password, row['password_hash']):
        raise invalid('That password is not right.', {'password': 'Incorrect password.'})
    clear('password', user['id'])
    return row


@router.get('', summary='Whether two-step sign-in is on')
def status(user=Depends(own_account)):
    row = db.db().users.find_one({'_id': user['id']}, {'two_step': 1}).get('two_step')
    return {
        'on': bool(row),
        'enabled_at': db.serialize(row['enabled_at']) if row else None,
        'recovery_left': len(row['recovery']) if row else 0,
        'required': user['two_step_required'],
    }


@router.post('/begin', summary='Start setting up an authenticator app')
def begin(body: BeginIn, request: Request, user=Depends(own_account)):
    if user['two_step']:
        raise conflict('Two-step sign-in is already on.')
    # Someone at an unlocked computer must not be able to add their own phone and lock the owner out.
    fresh = db.db().sessions.count_documents(
        {'_id': session_hash(request), 'created_at': {'$gt': db.now() - timedelta(minutes=FRESH_MINUTES)}},
        limit=1,
    )
    if not fresh:
        if not body.password:
            raise AppError(
                422,
                'Enter your password to continue.',
                'password_needed',
                {'password': 'Enter your password to continue.'},
            )
        confirm_password(user, body.password)
    return two_step.begin(user)


@router.post('/enable', summary='Turn on two-step sign-in')
def enable(body: CodeIn, request: Request, background: BackgroundTasks, user=Depends(own_account)):
    hit('two-step-setup', user['id'])
    if user['two_step']:
        raise conflict('Two-step sign-in is already on.')
    codes = two_step.enable(user['id'], body.code)
    if not codes:
        raise invalid(
            'That code is not right.',
            {
                'code': 'Incorrect code. Check that your phone sets its time automatically, then enter the newest code.'
            },
        )
    two_step.forget_devices(user['id'])
    end_all_sessions(user['id'], keep=session_hash(request))
    forget_user(user['id'])
    background.add_task(mail.notice, user['email'], 'Two-step sign-in was turned on for your account.')
    return {'recovery_codes': codes}


def _confirm(body: ConfirmIn, user: dict) -> None:
    confirm_password(user, body.password)
    hit('code', user['id'])
    hit('code-day', user['id'])
    if not two_step.check(user['id'], body.code):
        raise invalid(
            'That code is not right.',
            {'code': 'That code is incorrect or has already been used. Wait for the next one.'},
        )
    clear('code', user['id'])


@router.post('/recovery-codes', summary='Replace the recovery codes')
def recovery_codes(body: ConfirmIn, background: BackgroundTasks, user=Depends(own_account)):
    _confirm(body, user)
    background.add_task(
        mail.notice,
        user['email'],
        'New recovery codes were made for your account. The old ones no longer work.',
    )
    return {'recovery_codes': two_step.renew_recovery(user['id'])}


@router.post('/disable', summary='Turn off two-step sign-in')
def disable(body: ConfirmIn, request: Request, background: BackgroundTasks, user=Depends(own_account)):
    if user['two_step_required']:
        raise conflict('Your clinic requires two-step sign-in for staff, so it cannot be turned off.')
    _confirm(body, user)
    two_step.turn_off(user['id'])
    end_all_sessions(user['id'], keep=session_hash(request))
    forget_user(user['id'])
    background.add_task(mail.notice, user['email'], 'Two-step sign-in was turned off for your account.')
    return {'ok': True}
