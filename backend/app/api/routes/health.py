"""Visit details (intake), medications, allergies and readings."""

from __future__ import annotations

import re
from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator, model_validator

from ...core import audit, db, events
from ...core.errors import forbidden, invalid, not_found
from ...core.languages import CODES
from ...services import clinical
from ..deps import current_user, ensure_access

router = APIRouter(tags=['health'])


# ---------- Visit details ----------


class IntakeIn(BaseModel):
    reason: str = Field(min_length=5, max_length=3000)
    duration: str = Field(default='', max_length=200)
    questions: str = Field(default='', max_length=3000)
    language: str = 'en'
    new_visit: bool = False

    @field_validator('reason')
    @classmethod
    def meaningful(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 5:
            raise ValueError('Tell your clinician a little more about why you are coming in.')
        return value

    @field_validator('language')
    @classmethod
    def supported(cls, value: str) -> str:
        if value not in CODES:
            raise ValueError('Choose a supported language.')
        return value


@router.get('/patients/{patient_id}/intake')
def get_intake(patient_id: str, user=Depends(current_user)):
    ensure_access(user, patient_id, 'care')
    rows = list(db.db().intakes.find({'patient_id': patient_id}).sort('created_at', -1).limit(20))
    return {'current': db.serialize(rows[0]) if rows else None, 'history': db.serialize(rows[1:])}


@router.put('/patients/{patient_id}/intake')
def save_intake(patient_id: str, body: IntakeIn, user=Depends(current_user)):
    ensure_access(user, patient_id, 'care')
    current = db.db().intakes.find_one({'patient_id': patient_id}, sort=[('created_at', -1)])
    values = {
        'reason': body.reason,
        'duration': body.duration.strip(),
        'questions': body.questions.strip(),
        'language': body.language,
        'updated_at': db.now(),
        'updated_by': {'id': user['id'], 'name': user['name'], 'role': user['role']},
    }
    with db.transaction() as session:
        if current and not body.new_visit:
            db.db().intakes.update_one({'_id': current['_id']}, {'$set': values}, session=session)
            intake_id = current['_id']
        else:
            intake_id = db.new_id()
            db.db().intakes.insert_one(
                {'_id': intake_id, 'patient_id': patient_id, 'created_at': db.now(), **values},
                session=session,
            )
        clinical.mark_outdated(patient_id, 'Visit details changed', session=session)
        audit.record(patient_id, user, 'Visit details saved', body.reason[:120], session=session)
        if user['role'] == 'patient':
            events.notify(
                events.care_team(patient_id),
                'intake.updated',
                f'{user["name"]} updated their visit details',
                body.reason[:140],
                patient_id=patient_id,
                link=f'/patients/{patient_id}',
                session=session,
            )
    events.changed(patient_id, 'intake', 'brief', actor_id=user['id'])
    return {'id': intake_id}


# ---------- Medications ----------


class MedicationIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    dose: str = Field(default='', max_length=60)
    schedule: list[int] = Field(
        default_factory=lambda: [0, 0, 0], description='Morning-noon-night counts, the 1-0-1 notation'
    )
    timing: Literal['before_food', 'after_food', 'with_food', 'any'] = 'any'
    as_needed: bool = False
    started_on: str | None = Field(default=None, max_length=10)
    notes: str = Field(default='', max_length=400)

    @field_validator('schedule')
    @classmethod
    def three_slots(cls, value: list[int]) -> list[int]:
        if len(value) != 3 or any(v < 0 or v > 6 for v in value):
            raise ValueError('Use three numbers for morning, noon and night, like 1-0-1.')
        return value

    @model_validator(mode='after')
    def taken_sometime(self):
        if not self.as_needed and not any(self.schedule):
            raise ValueError('Pick when it is taken, or mark it as needed.')
        return self


class MedicationUpdate(BaseModel):
    dose: str | None = Field(default=None, max_length=60)
    schedule: list[int] | None = None
    timing: Literal['before_food', 'after_food', 'with_food', 'any'] | None = None
    as_needed: bool | None = None
    notes: str | None = Field(default=None, max_length=400)
    status: Literal['active', 'stopped'] | None = None

    @field_validator('schedule')
    @classmethod
    def three_slots(cls, value):
        if value is not None and (len(value) != 3 or any(v < 0 or v > 6 for v in value)):
            raise ValueError('Use three numbers for morning, noon and night, like 1-0-1.')
        return value


def _owned(collection: str, item_id: str, user: dict, label: str) -> dict:
    row = db.db()[collection].find_one({'_id': item_id})
    if not row:
        raise not_found(label)
    ensure_access(user, row['patient_id'], 'care')
    return row


def _author(user: dict) -> dict:
    return {'id': user['id'], 'name': user['name'], 'role': user['role']}


@router.get('/patients/{patient_id}/medications')
def list_medications(patient_id: str, user=Depends(current_user)):
    ensure_access(user, patient_id, 'care')
    rows = db.db().medications.find({'patient_id': patient_id}).sort([('status', 1), ('name', 1)])
    return db.serialize(list(rows))


@router.post('/patients/{patient_id}/medications', status_code=201)
def add_medication(patient_id: str, body: MedicationIn, user=Depends(current_user)):
    ensure_access(user, patient_id, 'care')
    doc = {
        '_id': db.new_id(),
        'patient_id': patient_id,
        **body.model_dump(),
        'name': ' '.join(body.name.split()),
        'status': 'active',
        'source': 'clinician_verified' if user['role'] == 'clinician' else 'patient_reported',
        'verified_by': _author(user) if user['role'] == 'clinician' else None,
        'created_by': _author(user),
        'created_at': db.now(),
        'updated_at': db.now(),
    }
    with db.transaction() as session:
        db.db().medications.insert_one(doc, session=session)
        clinical.mark_outdated(patient_id, 'Medication list changed', session=session)
        audit.record(
            patient_id, user, 'Medication added', f'{doc["name"]} {doc["dose"]}'.strip(), session=session
        )
    events.changed(patient_id, 'medications', 'brief', actor_id=user['id'])
    return db.serialize(doc)


@router.patch('/medications/{item_id}')
def update_medication(item_id: str, body: MedicationUpdate, user=Depends(current_user)):
    row = _owned('medications', item_id, user, 'That medication')
    changes = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    if not changes:
        return db.serialize(row)
    if (
        user['role'] == 'patient'
        and row.get('source') == 'clinician_verified'
        and set(changes) - {'status', 'notes'}
    ):
        changes['source'] = 'patient_reported'
        changes['verified_by'] = None
    changes['updated_at'] = db.now()
    with db.transaction() as session:
        db.db().medications.update_one({'_id': item_id}, {'$set': changes}, session=session)
        clinical.mark_outdated(row['patient_id'], 'Medication list changed', session=session)
        audit.record(
            row['patient_id'],
            user,
            'Medication stopped' if changes.get('status') == 'stopped' else 'Medication updated',
            row['name'],
            session=session,
        )
    events.changed(row['patient_id'], 'medications', 'brief', actor_id=user['id'])
    return db.serialize(db.db().medications.find_one({'_id': item_id}))


@router.post('/medications/{item_id}/verify')
def verify_medication(item_id: str, user=Depends(current_user)):
    if user['role'] != 'clinician':
        raise forbidden('Only clinicians can confirm medications.')
    row = _owned('medications', item_id, user, 'That medication')
    db.db().medications.update_one(
        {'_id': item_id},
        {'$set': {'source': 'clinician_verified', 'verified_by': _author(user), 'verified_at': db.now()}},
    )
    audit.record(row['patient_id'], user, 'Medication confirmed', row['name'])
    events.changed(row['patient_id'], 'medications', actor_id=user['id'])
    return {'ok': True}


@router.delete('/medications/{item_id}')
def delete_medication(item_id: str, user=Depends(current_user)):
    row = _owned('medications', item_id, user, 'That medication')
    with db.transaction() as session:
        db.db().medications.delete_one({'_id': item_id}, session=session)
        clinical.mark_outdated(row['patient_id'], 'Medication list changed', session=session)
        audit.record(row['patient_id'], user, 'Medication removed', row['name'], session=session)
    events.changed(row['patient_id'], 'medications', 'brief', actor_id=user['id'])
    return {'ok': True}


# ---------- Allergies ----------


class AllergyIn(BaseModel):
    substance: str = Field(min_length=2, max_length=120)
    reaction: str = Field(default='', max_length=200)
    severity: Literal['mild', 'moderate', 'severe', 'unknown'] = 'unknown'


@router.get('/patients/{patient_id}/allergies')
def list_allergies(patient_id: str, user=Depends(current_user)):
    ensure_access(user, patient_id, 'care')
    return db.serialize(list(db.db().allergies.find({'patient_id': patient_id}).sort('substance', 1)))


@router.post('/patients/{patient_id}/allergies', status_code=201)
def add_allergy(patient_id: str, body: AllergyIn, user=Depends(current_user)):
    ensure_access(user, patient_id, 'care')
    substance = ' '.join(body.substance.split())
    if db.db().allergies.find_one(
        {'patient_id': patient_id, 'substance': {'$regex': f'^{re.escape(substance)}$', '$options': 'i'}}
    ):
        raise invalid(f'{substance} is already on the allergy list.')
    doc = {
        '_id': db.new_id(),
        'patient_id': patient_id,
        'substance': substance,
        'reaction': body.reaction.strip(),
        'severity': body.severity,
        'source': 'clinician_verified' if user['role'] == 'clinician' else 'patient_reported',
        'verified_by': _author(user) if user['role'] == 'clinician' else None,
        'created_by': _author(user),
        'created_at': db.now(),
    }
    with db.transaction() as session:
        db.db().allergies.insert_one(doc, session=session)
        clinical.mark_outdated(patient_id, 'Allergy list changed', session=session)
        audit.record(patient_id, user, 'Allergy added', substance, session=session)
    events.changed(patient_id, 'allergies', 'brief', actor_id=user['id'])
    return db.serialize(doc)


@router.post('/allergies/{item_id}/verify')
def verify_allergy(item_id: str, user=Depends(current_user)):
    if user['role'] != 'clinician':
        raise forbidden('Only clinicians can confirm allergies.')
    row = _owned('allergies', item_id, user, 'That allergy')
    db.db().allergies.update_one(
        {'_id': item_id},
        {'$set': {'source': 'clinician_verified', 'verified_by': _author(user), 'verified_at': db.now()}},
    )
    audit.record(row['patient_id'], user, 'Allergy confirmed', row['substance'])
    events.changed(row['patient_id'], 'allergies', actor_id=user['id'])
    return {'ok': True}


@router.delete('/allergies/{item_id}')
def delete_allergy(item_id: str, user=Depends(current_user)):
    row = _owned('allergies', item_id, user, 'That allergy')
    with db.transaction() as session:
        db.db().allergies.delete_one({'_id': item_id}, session=session)
        clinical.mark_outdated(row['patient_id'], 'Allergy list changed', session=session)
        audit.record(row['patient_id'], user, 'Allergy removed', row['substance'], session=session)
    events.changed(row['patient_id'], 'allergies', 'brief', actor_id=user['id'])
    return {'ok': True}


# ---------- Readings ----------

VITALS = {
    'blood_pressure': ('mmHg', None),
    'heart_rate': ('bpm', (20, 250)),
    'weight': ('kg', (1, 400)),
    'glucose': ('mg/dL', (20, 700)),
    'temperature': ('°C', (30, 45)),
    'spo2': ('%', (50, 100)),
}


class VitalIn(BaseModel):
    type: Literal['blood_pressure', 'heart_rate', 'weight', 'glucose', 'temperature', 'spo2']
    value: float | None = None
    systolic: int | None = None
    diastolic: int | None = None
    context: Literal['fasting', 'after_meal', 'random', 'resting', 'after_activity', ''] = ''
    measured_at: datetime | None = None
    note: str = Field(default='', max_length=200)

    @model_validator(mode='after')
    def plausible(self):
        if self.type == 'blood_pressure':
            if self.systolic is None or self.diastolic is None:
                raise ValueError('Enter both numbers, like 120/80.')
            if not (
                50 <= self.systolic <= 260 and 30 <= self.diastolic <= 160 and self.diastolic < self.systolic
            ):
                raise ValueError(
                    'Those numbers do not look like a blood pressure reading. Check and try again.'
                )
        else:
            low, high = VITALS[self.type][1]
            if self.value is None or not (low <= self.value <= high):
                raise ValueError(f'Enter a value between {low:g} and {high:g}.')
        if self.measured_at:
            if self.measured_at.tzinfo is None:
                self.measured_at = self.measured_at.replace(tzinfo=UTC)
            if self.measured_at > datetime.now(UTC) + timedelta(minutes=5):
                raise ValueError('The reading time is in the future.')
        return self


@router.get('/patients/{patient_id}/vitals')
def list_vitals(patient_id: str, days: int = 90, user=Depends(current_user)):
    ensure_access(user, patient_id, 'care')
    since = db.now() - timedelta(days=max(1, min(days, 730)))
    rows = list(
        db.db()
        .vitals.find({'patient_id': patient_id, 'measured_at': {'$gte': since}})
        .sort('measured_at', -1)
        .limit(2000)
    )
    return {'readings': db.serialize(rows), 'units': {k: v[0] for k, v in VITALS.items()}}


@router.post('/patients/{patient_id}/vitals', status_code=201)
def add_vital(patient_id: str, body: VitalIn, user=Depends(current_user)):
    ensure_access(user, patient_id, 'care')
    doc = {
        '_id': db.new_id(),
        'patient_id': patient_id,
        'type': body.type,
        'unit': VITALS[body.type][0],
        'value': body.value if body.type != 'blood_pressure' else None,
        'systolic': body.systolic,
        'diastolic': body.diastolic,
        'context': body.context,
        'note': body.note.strip(),
        'measured_at': body.measured_at or db.now(),
        'recorded_by': _author(user),
        'created_at': db.now(),
    }
    db.db().vitals.insert_one(doc)
    events.changed(patient_id, 'vitals', actor_id=user['id'])
    return db.serialize(doc)


@router.delete('/vitals/{item_id}')
def delete_vital(item_id: str, user=Depends(current_user)):
    row = _owned('vitals', item_id, user, 'That reading')
    if row['recorded_by']['id'] != user['id']:
        raise forbidden('Only the person who logged a reading can delete it.')
    db.db().vitals.delete_one({'_id': item_id})
    events.changed(row['patient_id'], 'vitals', actor_id=user['id'])
    return {'ok': True}
