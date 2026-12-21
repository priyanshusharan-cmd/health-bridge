"""Patient invitations sent by clinicians."""

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from pydantic import BaseModel, Field, field_validator

from ...core import db
from ...core.config import get_settings
from ...core.errors import not_found
from ...core.ratelimit import client_ip, hit
from ...services import invitations as invites
from ...services import mail
from ..deps import clinician, current_user, forget_user
from ..fields import clean_email

router = APIRouter(tags=['invitations'])


class InviteCreate(BaseModel):
    email: str = Field(max_length=200)
    name: str = Field(default='', max_length=100)

    @field_validator('email')
    @classmethod
    def valid_email(cls, value: str) -> str:
        return clean_email(value)


class InviteAccept(BaseModel):
    token: str = Field(min_length=20, max_length=200)


def invite_url(request: Request, token: str) -> str:
    settings = get_settings()
    base = (
        settings.public_url
        or settings.render_external_url
        or request.headers.get('origin')
        or str(request.base_url)
    )
    return f'{base.rstrip("/")}/join/{token}'


def deliver(background: BackgroundTasks, sender: dict, row: dict, url: str) -> bool:
    """Email the link when a mail service is set up. Shared demo accounts never send email to anyone."""
    if sender['is_demo'] or not mail.delivers():
        return False
    background.add_task(
        mail.invitation,
        row['email'],
        sender['name'],
        (sender.get('organization') or {}).get('name', ''),
        row['kind'],
        url,
    )
    return True


@router.get('/invitations')
def list_invitations(user=Depends(clinician)):
    rows = (
        db.db()
        .invitations.find({'clinician_id': user['id'], 'kind': {'$in': [None, 'patient']}})
        .sort('created_at', -1)
        .limit(100)
    )
    return [
        db.serialize(
            {
                '_id': r['_id'],
                'email': r['email'],
                'name': r.get('name', ''),
                'status': invites.status_of(r),
                'created_at': r['created_at'],
                'expires_at': r['expires_at'],
                'accepted_at': r.get('accepted_at'),
            }
        )
        for r in rows
    ]


@router.post('/invitations', status_code=201)
def create_invitation(
    body: InviteCreate, request: Request, background: BackgroundTasks, user=Depends(clinician)
):
    hit('invite', user['id'], 40, 3600)
    row, token = invites.create(user, body.email, body.name.strip())
    url = invite_url(request, token)
    return {
        **db.serialize(
            {
                '_id': row['_id'],
                'email': row['email'],
                'name': row['name'],
                'status': 'pending',
                'created_at': row['created_at'],
                'expires_at': row['expires_at'],
            }
        ),
        'url': url,
        'emailed': deliver(background, user, row, url),
    }


@router.delete('/invitations/{invitation_id}')
def revoke_invitation(invitation_id: str, user=Depends(clinician)):
    result = db.db().invitations.update_one(
        {'_id': invitation_id, 'clinician_id': user['id'], 'accepted_by': None},
        {'$set': {'revoked_at': db.now()}},
    )
    if not result.matched_count:
        raise not_found('That invitation')
    return {'ok': True}


@router.get('/invitations/lookup/{token}')
def lookup(token: str, request: Request):
    hit('invite-lookup', client_ip(request), 60, 600)
    return invites.describe(token)


@router.post('/invitations/accept')
def accept_invitation(body: InviteAccept, user=Depends(current_user)):
    row = invites.find_valid(body.token, user['email'])
    with db.transaction() as session:
        invites.accept(row, user, session=session)
    forget_user(user['id'])
    return {'ok': True, 'clinician_id': row['clinician_id']}
