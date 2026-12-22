"""Changing the address someone signs in with. It moves only after a code sent to the new address comes back."""

from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from pydantic import BaseModel, Field

from ...core import db, events
from ...core.errors import AppError, invalid
from ...core.ratelimit import hit
from ...core.security import verify_password
from ...services import accounts, challenges, mail, registration, two_step
from ..deps import current_user
from ..fields import Email, Password
from ..sessions import end_all_sessions, forget_user, load_user, session_hash

router = APIRouter(prefix='/auth/email', tags=['account'])  # under /auth, where the code's cookie is sent


class NewEmail(BaseModel):
    email: Email
    password: Password


class CodeIn(BaseModel):
    code: str = Field(min_length=6, max_length=20)


@router.post('', summary='Ask to change the sign-in email')
def ask(body: NewEmail, response: Response, background: BackgroundTasks, user=Depends(current_user)):
    if user['is_demo']:
        raise AppError(403, 'Demo accounts are shared, so the email cannot be changed.', 'demo_locked')
    if not mail.available():
        raise AppError(503, 'Changing your email is not available yet. Ask your clinic for help.', 'mail_off')
    hit('password', user['id'])
    row = db.db().users.find_one({'_id': user['id']}, {'password_hash': 1})
    if not verify_password(body.password, row['password_hash']):
        raise invalid('Your current password is incorrect.', {'password': 'Incorrect password.'})
    if body.email == user['email']:
        raise invalid('This is already your email.', {'email': 'Enter a different address.'})
    taken = registration.has_account(body.email)
    if taken:  # say nothing here; tell the owner of the address instead
        background.add_task(mail.address_in_use, body.email)
    return challenges.start('email', body.email, response, background, user_id=user['id'], decoy=taken)


@router.post('/confirm', summary='Confirm the new email with its code')
def confirm(
    body: CodeIn,
    request: Request,
    response: Response,
    background: BackgroundTasks,
    user=Depends(current_user),
):
    row = challenges.redeem(request, response, body.code, 'email')
    if row['user_id'] != user['id']:
        raise challenges.expired()
    accounts.change_email(user, row['email'])
    end_all_sessions(user['id'], keep=session_hash(request))
    two_step.forget_devices(user['id'])
    forget_user(user['id'])
    background.add_task(mail.email_changed, user['email'], challenges.masked(row['email']))
    if user['role'] == 'patient':
        events.changed(user['id'], 'overview', actor_id=user['id'])
    return load_user(user['id'])
