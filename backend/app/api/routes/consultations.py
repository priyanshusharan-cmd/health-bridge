"""The doctor's side of a visit: notes, prescriptions, tests and signing."""

from __future__ import annotations

from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, model_validator

from ...core import audit, db, visibility
from ...core.errors import conflict, forbidden, not_found
from ...core.people import author
from ...services import clinic, directory, lab, prescribing, visits
from ..access import ensure_access, log_view
from ..deps import clinician, current_user, org_id

router = APIRouter(tags=['consultations'])


class RxItem(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    dose: str = Field(default='', max_length=60)
    schedule: list[int] = Field(default_factory=lambda: [1, 0, 0], min_length=3, max_length=3)
    timing: Literal['before_food', 'after_food', 'with_food', 'any'] = 'after_food'
    as_needed: bool = False
    days: int | None = Field(default=None, ge=1, le=365)
    notes: str = Field(default='', max_length=200)

    @model_validator(mode='after')
    def taken(self):
        self.name = ' '.join(self.name.split())
        if any(v < 0 or v > 6 for v in self.schedule):
            raise ValueError('Use counts from 0 to 6.')
        if not self.as_needed and not any(self.schedule):
            raise ValueError(f'Say when to take {self.name}.')
        return self


class Diagnosis(BaseModel):
    text: str = Field(min_length=2, max_length=160)
    code: str = Field(default='', max_length=12)
    provisional: bool = False


class NoteIn(BaseModel):
    rev: int
    complaint: str = Field(default='', max_length=2000)
    history: str = Field(default='', max_length=6000)
    examination: str = Field(default='', max_length=6000)
    assessment: str = Field(default='', max_length=6000)
    plan: str = Field(default='', max_length=6000)
    advice: str = Field(default='', max_length=6000)
    diagnoses: list[Diagnosis] = Field(default_factory=list, max_length=12)
    prescription: list[RxItem] = Field(default_factory=list, max_length=25)
    follow_up_on: date | None = None


class SignIn(BaseModel):
    rev: int
    allergy_reason: str = Field(default='', max_length=400)


class OrderIn(BaseModel):
    service_ids: list[str] = Field(min_length=1, max_length=20)
    note: str = Field(default='', max_length=300)
    urgent: bool = False


class AddendumIn(BaseModel):
    text: str = Field(min_length=3, max_length=3000)


def full_view(row: dict, user: dict) -> dict:
    orders = db.db().lab_orders.find({'encounter_id': row['_id']}, {'analytes': 0}).sort('ordered_at', 1)
    vitals = db.db().vitals.find({'encounter_id': row['_id']}).sort('type', 1)
    out = db.serialize({k: v for k, v in visibility.encounter(row, user).items() if k != 'open'})
    return {
        **out,
        'patient': directory.identities(row['org_id'], [row['patient_id']]).get(row['patient_id']),
        'orders': db.serialize(list(orders)),
        'vitals': db.serialize(list(vitals)),
        'clinic': clinic.letterhead(row['org_id']),
        'allergy_matches': prescribing.allergy_matches(row['patient_id'], row['note']['prescription'])
        if user['role'] == 'clinician' and row['status'] == 'in_consult'
        else [],
    }


@router.get('/encounters/{encounter_id}', summary='One visit: note, prescription and tests')
def read_encounter(encounter_id: str, user=Depends(current_user)):
    row = db.db().encounters.find_one({'_id': encounter_id})
    if not row:
        raise not_found('That visit')
    ensure_access(user, row['patient_id'])
    if user['role'] == 'patient' and row['status'] != 'completed':
        raise forbidden('Your visit summary appears once the doctor has signed it.')
    log_view(user, row['patient_id'], 'visit note')
    return full_view(row, user)


@router.get('/patients/{patient_id}/encounters', summary='A patient’s visits')
def patient_encounters(patient_id: str, user=Depends(current_user)):
    ensure_access(user, patient_id)
    query: dict = {'patient_id': patient_id}
    if user['role'] == 'patient':
        query['status'] = 'completed'
    rows = db.db().encounters.find(query).sort('arrived_at', -1).limit(60)
    return [
        db.serialize(
            {
                '_id': r['_id'],
                'day': r['day'],
                'status': r['status'],
                'clinician': r['clinician'],
                'complaint': r['complaint'],
                'diagnoses': r['note']['diagnoses'],
                'medicines': [m['name'] for m in r['note']['prescription']],
                'follow_up_on': r['note'].get('follow_up_on'),
                'signed_at': r['signed_at'],
            }
        )
        for r in rows
    ]


@router.post('/encounters/{encounter_id}/start', summary='Start the consultation')
def start(encounter_id: str, user=Depends(clinician)):
    return full_view(visits.start(visits.find(encounter_id, org_id(user)), user), user)


@router.post('/encounters/{encounter_id}/pause', summary='Put the patient back in the queue')
def pause(encounter_id: str, user=Depends(clinician)):
    visits.pause(visits.find(encounter_id, org_id(user)), user)
    return {'ok': True}


@router.put('/encounters/{encounter_id}/note', summary='Save the note while writing')
def save_note(encounter_id: str, body: NoteIn, user=Depends(clinician)):
    note = body.model_dump(exclude={'rev'}, mode='json')
    row = visits.save_note(visits.find(encounter_id, org_id(user)), user, note, body.rev)
    return {
        'rev': row['note_rev'],
        'allergy_matches': prescribing.allergy_matches(row['patient_id'], note['prescription']),
    }


@router.post('/encounters/{encounter_id}/sign', summary='Sign and finish the visit')
def sign(encounter_id: str, body: SignIn, user=Depends(clinician)):
    return full_view(
        visits.sign(visits.find(encounter_id, org_id(user)), user, body.rev, body.allergy_reason), user
    )


@router.post('/encounters/{encounter_id}/orders', status_code=201)
def order_tests(encounter_id: str, body: OrderIn, user=Depends(clinician)):
    row = visits.find(encounter_id, org_id(user))
    if row['clinician_id'] != user['id'] or row['status'] not in ('in_consult', 'completed'):
        raise conflict('Start the consultation before ordering tests.')
    return db.serialize(lab.order_tests(row, user, body.service_ids, body.note, body.urgent))


@router.post('/encounters/{encounter_id}/addenda', summary='Add to a signed note', status_code=201)
def addendum(encounter_id: str, body: AddendumIn, user=Depends(clinician)):
    row = visits.find(encounter_id, org_id(user))
    ensure_access(user, row['patient_id'])
    if row['status'] != 'completed':
        raise conflict('Add to the note itself while the visit is open.')
    db.db().encounters.update_one(
        {'_id': encounter_id},
        {'$push': {'addenda': {'text': body.text.strip(), 'by': author(user), 'at': db.now()}}},
    )
    audit.record(
        row['patient_id'], user, 'Note addendum', body.text.strip()[:120], ref={'encounter_id': encounter_id}
    )
    return full_view(db.db().encounters.find_one({'_id': encounter_id}), user)
