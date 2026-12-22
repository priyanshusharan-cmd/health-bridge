"""The clinic itself: its details, its activity and its reports."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field, field_validator

from ...core import audit, db
from ...core.errors import AppError
from ...services import clinic
from ...services import reports as clinic_reports
from ..deps import allow, org_id
from ..sessions import forget_user

router = APIRouter(tags=['clinic'])
SHOWN = 150


class ClinicIn(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    city: str = Field(default='', max_length=80)
    address: str = Field(default='', max_length=240)
    phone: str = Field(default='', max_length=40)
    registration_no: str = Field(default='', max_length=60)
    departments: list[str] = Field(default_factory=list, max_length=40)
    require_two_step: bool | None = None

    @field_validator('departments')
    @classmethod
    def tidy(cls, value):
        return list(dict.fromkeys(' '.join(v.split())[:60] for v in value if v.strip()))


@router.get('/clinic', summary='Clinic details')
def read_clinic(user=Depends(allow('clinic'))):
    return db.serialize(clinic.org_or_404(org_id(user)))


@router.put('/clinic', summary='Change clinic details')
def edit_clinic(body: ClinicIn, user=Depends(allow('clinic'))):
    before = clinic.org_or_404(org_id(user))
    changes = body.model_dump(exclude_none=True)
    if changes.get('require_two_step') and user['is_demo']:
        raise AppError(
            403,
            'Two-step sign-in cannot be required in the demo clinic, because its accounts are shared.',
            'demo_locked',
        )
    db.db().organizations.update_one({'_id': org_id(user)}, {'$set': changes})
    if 'require_two_step' in changes and changes['require_two_step'] != bool(before.get('require_two_step')):
        audit.record_clinic(
            user, 'Two-step sign-in for staff', 'Required' if changes['require_two_step'] else 'Optional'
        )
    for uid in clinic.staff_ids(org_id(user)):
        forget_user(uid)
    audit.record_clinic(user, 'Clinic profile updated', body.name)
    return db.serialize(clinic.org_or_404(org_id(user)))


@router.get('/clinic/setup', summary='What is left to set up')
def clinic_setup(user=Depends(allow('reports'))):
    return clinic.setup(clinic.org_or_404(org_id(user)))


@router.get('/clinic/activity')
def clinic_activity(user=Depends(allow('clinic'))):
    """Administrative changes, and who opened which patient's information."""
    oid = org_id(user)
    views = list(db.db().access_log.find({'org_id': oid}).sort('at', -1).limit(SHOWN))
    names = {
        u['_id']: u['name']
        for u in db.db().users.find({'_id': {'$in': list({v['patient_id'] for v in views})}}, {'name': 1})
    }
    return {
        'changes': db.serialize(list(db.db().org_audit.find({'org_id': oid}).sort('at', -1).limit(SHOWN))),
        'views': [
            {**db.serialize(v), 'patient_name': names.get(v['patient_id'], 'Closed account')} for v in views
        ],
    }


@router.get('/reports')
def reports(days: int = Query(30, ge=1, le=365), user=Depends(allow('reports'))):
    """Visits, waiting times and money for the last few days."""
    return clinic_reports.summary(org_id(user), days)
