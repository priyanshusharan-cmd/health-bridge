"""Patient invitations sent by clinicians."""

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from pydantic import BaseModel, Field

from ...core import db
from ...core.errors import not_found
from ...core.ratelimit import client_ip, hit
from ...services import invitations, joining_records
from ..deps import clinician, current_user
from ..fields import Email, OneLine
from ..invite_links import share
from ..sessions import forget_user

router = APIRouter(tags=['invitations'])


class InviteCreate(BaseModel):
    email: Email
    name: OneLine = Field(default='', max_length=100)


class InviteAccept(BaseModel):
    token: str = Field(min_length=20, max_length=200)


@router.get('/invitations', summary='Invitations this doctor sent')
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
                'status': invitations.status_of(r),
                'created_at': r['created_at'],
                'expires_at': r['expires_at'],
                'accepted_at': r.get('accepted_at'),
            }
        )
        for r in rows
    ]


@router.post('/invitations', summary='Invite a patient by email', status_code=201)
def create_invitation(
    body: InviteCreate, request: Request, background: BackgroundTasks, user=Depends(clinician)
):
    hit('invite', user['id'])
    row, token = invitations.create(user, body.email, body.name)
    return {
        **db.serialize(
            {
                '_id': row['_id'],
                'name': row['name'],
                'status': 'pending',
                'created_at': row['created_at'],
            }
        ),
        **share(row, token, user, request, background),
    }


@router.delete('/invitations/{invitation_id}', summary='Cancel an invitation')
def revoke_invitation(invitation_id: str, user=Depends(clinician)):
    result = db.db().invitations.update_one(
        {'_id': invitation_id, 'clinician_id': user['id'], 'accepted_by': None},
        {'$set': {'revoked_at': db.now()}},
    )
    if not result.matched_count:
        raise not_found('That invitation')
    return {'ok': True}


@router.get('/invitations/lookup/{token}', summary='What an invitation link is for')
def lookup(token: str, request: Request):
    hit('invite-lookup', client_ip(request))
    return invitations.describe(token)


@router.post('/invitations/accept', summary='Join with an invitation link')
def accept_invitation(body: InviteAccept, user=Depends(current_user)):
    row = invitations.find_valid(body.token, user['email'])
    if row.get('kind') == 'claim':
        joining_records.add(row, user)
    else:
        with db.transaction() as session:
            invitations.accept(row, user, session=session)
    forget_user(user['id'])
    return {'ok': True, 'clinician_id': row['clinician_id']}
