"""The front desk's patient register."""

from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from pydantic import BaseModel, Field

from ...core import db, events
from ...core.errors import AppError, conflict
from ...core.ratelimit import hit
from ...services import directory, invitations
from ..access import log_view
from ..deps import allow, org_id
from ..fields import BirthDate, OneLine, OptionalEmail, Phone, Sex
from ..invite_links import share
from ..sessions import forget_user

router = APIRouter(prefix='/directory', tags=['patient register'])


class PatientIn(BaseModel):
    name: OneLine = Field(min_length=2, max_length=100)
    phone: Phone
    date_of_birth: BirthDate | None = None
    sex: Sex = 'unspecified'
    email: OptionalEmail = ''
    address: OneLine = Field(default='', max_length=240)
    emergency_contact: OneLine = Field(default='', max_length=160)
    confirm_new: bool = False


@router.get('', summary='Find a registered patient')
def search(q: str = '', user=Depends(allow('directory'))):
    return directory.search(org_id(user), q)


@router.post('', summary='Register a patient', status_code=201)
def register(body: PatientIn, user=Depends(allow('desk'))):
    hit('register-patient', user['id'])
    details = body.model_dump(exclude={'confirm_new'})
    return directory.register(org_id(user), details, user, confirm_new=body.confirm_new)


@router.get('/{patient_id}', summary='Contact details, visits and bills of a patient')
def read(patient_id: str, user=Depends(allow('directory'))):
    directory.find(org_id(user), patient_id)
    log_view(user, patient_id, 'contact details')
    return {
        **directory.identities(org_id(user), [patient_id])[patient_id],
        'visits': db.serialize(directory.past_visits(org_id(user), patient_id)),
    }


@router.patch('/{patient_id}', summary='Edit contact details')
def edit(patient_id: str, body: PatientIn, user=Depends(allow('desk'))):
    saved = directory.edit(org_id(user), patient_id, body.model_dump(exclude={'confirm_new'}), user)
    forget_user(patient_id)
    events.changed(patient_id, 'overview', actor_id=user['id'])
    return saved


@router.post('/{patient_id}/invite', status_code=201)
def invite_to_login(
    patient_id: str, request: Request, background: BackgroundTasks, user=Depends(allow('desk'))
):
    """A link that lets a desk-registered patient set their own password and see their record."""
    row = directory.find(org_id(user), patient_id)
    if row.get('password_hash'):
        raise conflict('This patient already has a login.')
    if not row.get('contact_email'):
        raise AppError(
            422,
            'Add an email address first. The link only works for that address.',
            'email_needed',
            {'email': 'Needed for the link.'},
        )
    invitation, token = invitations.create_claim(user, row)
    return share(invitation, token, user, request, background)
