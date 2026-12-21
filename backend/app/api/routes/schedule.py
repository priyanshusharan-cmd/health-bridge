"""Clinician availability, open slots and patient bookings."""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator, model_validator
from pymongo.errors import DuplicateKeyError

from ...core import audit, cache, db, events
from ...core.config import get_settings
from ...core.errors import conflict, forbidden, invalid, not_found
from ...core.people import author
from ...services import clinic
from ...services.scheduling import availability_for, free_slots, generate_slots, zone
from ..deps import allow, clinician, current_user, ensure_access, org_id, registered

router = APIRouter(tags=['schedule'])


class Window(BaseModel):
    weekday: int = Field(ge=0, le=6, description='0 = Monday')
    start: str = Field(pattern=r'^\d{2}:\d{2}$')
    end: str = Field(pattern=r'^\d{2}:\d{2}$')

    @model_validator(mode='after')
    def ordered(self):
        if self.start >= self.end:
            raise ValueError('Each window must end after it starts.')
        return self


class AvailabilityIn(BaseModel):
    timezone: str = Field(default_factory=lambda: get_settings().default_timezone)
    slot_minutes: Literal[10, 15, 20, 30, 45, 60] = 20
    location: str = Field(default='', max_length=160)
    video: bool = True
    in_person: bool = True
    windows: list[Window] = Field(default_factory=list, max_length=28)

    @field_validator('timezone')
    @classmethod
    def known(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError('Choose a valid time zone.') from None
        return value


class BookingIn(BaseModel):
    clinician_id: str
    starts_at: datetime
    mode: Literal['in_person', 'video'] = 'in_person'
    reason: str = Field(default='', max_length=300)


class CancelIn(BaseModel):
    reason: str = Field(default='', max_length=300)


class OutcomeIn(BaseModel):
    status: Literal['completed', 'no_show']


def may_book(clinician_id: str, patient_id: str) -> str | None:
    """A patient can see any doctor at a clinic where they are registered, or anyone already on their care team."""
    doctor = db.db().users.find_one(
        {'_id': clinician_id, 'role': 'clinician', 'status': {'$nin': ['deactivated', 'closed']}},
        {'organization_id': 1},
    )
    if doctor and (
        registered(doctor['organization_id'], patient_id)
        or db.db().care_team.find_one({'clinician_id': clinician_id, 'patient_id': patient_id})
    ):
        return doctor['organization_id']
    raise forbidden('That doctor is not available to book. Ask the clinic to register you first.')


def view(row: dict, names: dict[str, dict] | None = None) -> dict:
    out = db.serialize(row)
    if names is not None:
        out['patient'] = names.get(row['patient_id'])
        out['clinician'] = names.get(row['clinician_id'])
    return out


def _names(ids) -> dict[str, dict]:
    return {
        u['_id']: {
            'id': u['_id'],
            'name': u['name'],
            'initials': u.get('initials', ''),
            'specialty': u.get('specialty', ''),
        }
        for u in db.db().users.find({'_id': {'$in': list(ids)}}, {'name': 1, 'initials': 1, 'specialty': 1})
    }


@router.get('/me/availability')
def my_availability(user=Depends(clinician)):
    return db.serialize(availability_for(user['id']))


@router.put('/me/availability')
def set_availability(body: AvailabilityIn, user=Depends(clinician)):
    if not body.video and not body.in_person:
        raise invalid('Choose at least one type of visit.')
    doc = {**body.model_dump(), 'windows': [w.model_dump() for w in body.windows], 'updated_at': db.now()}
    db.db().availability.update_one({'_id': user['id']}, {'$set': doc}, upsert=True)
    return db.serialize(availability_for(user['id']))


@router.get('/clinicians/{clinician_id}/slots')
def open_slots(clinician_id: str, days: int = 14, user=Depends(current_user)):
    if user['role'] == 'patient':
        may_book(clinician_id, user['id'])
    elif user['id'] != clinician_id:
        if 'schedule' not in user['permissions']:
            raise forbidden('You can only view your own slots.')
        clinic.doctor_or_404(org_id(user), clinician_id)
    avail = availability_for(clinician_id)
    free = free_slots(clinician_id, max(1, min(days, 42)))
    return {
        'timezone': avail.get('timezone'),
        'slot_minutes': avail.get('slot_minutes'),
        'location': avail.get('location', ''),
        'modes': [
            m
            for m, on in (('in_person', avail.get('in_person', True)), ('video', avail.get('video', True)))
            if on
        ],
        'slots': [db.serialize(s) for s in free],
    }


@router.get('/patients/{patient_id}/appointments')
def patient_appointments(patient_id: str, user=Depends(current_user)):
    ensure_access(user, patient_id, 'schedule')
    rows = list(db.db().appointments.find({'patient_id': patient_id}).sort('starts_at', -1).limit(100))
    names = _names({r['patient_id'] for r in rows} | {r['clinician_id'] for r in rows})
    care_team = [{**n, 'id': cid} for cid, n in _names(events.care_team(patient_id)).items()]
    return {'appointments': [view(r, names) for r in rows], 'care_team': care_team}


@router.post('/patients/{patient_id}/appointments', status_code=201)
def book(patient_id: str, body: BookingIn, user=Depends(current_user)):
    ensure_access(user, patient_id, 'schedule')
    organization_id = may_book(body.clinician_id, patient_id)
    if user['role'] == 'clinician' and user['id'] != body.clinician_id and not user['is_admin']:
        raise forbidden('Book into your own schedule.')
    starts = body.starts_at if body.starts_at.tzinfo else body.starts_at.replace(tzinfo=UTC)
    starts = starts.astimezone(UTC)
    avail = availability_for(body.clinician_id)
    tz = zone(avail)
    valid = set(generate_slots(avail, starts.astimezone(tz).date(), 1))
    if starts not in valid or starts <= db.now():
        raise invalid('That time is not available. Choose another time.')
    if (
        body.mode == 'video'
        and not avail.get('video', True)
        or body.mode == 'in_person'
        and not avail.get('in_person', True)
    ):
        raise invalid('This type of visit is not available.')
    lock = cache.key('lock', 'slot', body.clinician_id, int(starts.timestamp()))
    if not cache.r().set(lock, user['id'], nx=True, px=8000):
        raise conflict(
            'That time is being booked by someone else. Choose another time.', 'slot_taken'
        ) from None
    try:
        row = {
            '_id': db.new_id(),
            'patient_id': patient_id,
            'clinician_id': body.clinician_id,
            'starts_at': starts,
            'ends_at': starts + timedelta(minutes=avail.get('slot_minutes', 20)),
            'mode': body.mode,
            'location': avail.get('location', '') if body.mode == 'in_person' else 'Video call',
            'reason': body.reason.strip(),
            'status': 'booked',
            'booked_by': author(user),
            'created_at': db.now(),
            'cancelled': None,
        }
        try:
            db.db().appointments.insert_one(row)
            clinic.join_care_team(organization_id, body.clinician_id, patient_id)
        except DuplicateKeyError:
            raise conflict('That time has just been booked. Choose another time.', 'slot_taken') from None
    finally:
        cache.delete(lock)
    patient_name = db.db().users.find_one({'_id': patient_id}, {'name': 1})['name']
    when = starts.astimezone(tz).strftime('%a %d %b, %I:%M %p').replace(' 0', ' ')
    audit.record(patient_id, user, 'Visit booked', when)
    recipients = [body.clinician_id, patient_id]
    events.notify(
        recipients,
        'appointment',
        f'Visit booked: {patient_name}',
        when + (f' · {body.reason.strip()}' if body.reason.strip() else ''),
        patient_id=patient_id,
        link='/',
        actor_id=user['id'],
    )
    events.changed(patient_id, 'appointments', actor_id=user['id'])
    events.publish(
        clinic.staff_ids(organization_id) if organization_id else [body.clinician_id], 'schedule.changed', {}
    )
    return view(row)


@router.post('/appointments/{appointment_id}/cancel')
def cancel(appointment_id: str, body: CancelIn, user=Depends(current_user)):
    row = db.db().appointments.find_one({'_id': appointment_id})
    if not row:
        raise not_found('That visit')
    ensure_access(user, row['patient_id'], 'schedule')
    if row['status'] != 'booked' or row.get('encounter_id'):
        raise conflict('This visit has started or is not booked any more.')
    db.db().appointments.update_one(
        {'_id': appointment_id},
        {
            '$set': {
                'status': 'cancelled',
                'cancelled': {
                    'by': author(user),
                    'reason': body.reason.strip(),
                    'at': db.now(),
                },
            }
        },
    )
    audit.record(row['patient_id'], user, 'Visit cancelled', body.reason.strip())
    events.notify(
        [row['clinician_id'], row['patient_id']],
        'appointment',
        f'{user["name"]} cancelled a visit',
        body.reason.strip() or 'No reason given.',
        patient_id=row['patient_id'],
        link='/',
        actor_id=user['id'],
    )
    events.changed(row['patient_id'], 'appointments', actor_id=user['id'])
    events.publish([row['clinician_id']], 'schedule.changed', {})
    return {'ok': True}


@router.post('/appointments/{appointment_id}/outcome')
def outcome(appointment_id: str, body: OutcomeIn, user=Depends(clinician)):
    row = db.db().appointments.find_one({'_id': appointment_id, 'clinician_id': user['id']})
    if not row:
        raise not_found('That visit')
    if row['starts_at'] > db.now():
        raise invalid('You can record the outcome once the visit has started.')
    db.db().appointments.update_one({'_id': appointment_id}, {'$set': {'status': body.status}})
    audit.record(
        row['patient_id'], user, 'Visit completed' if body.status == 'completed' else 'Marked as no-show', ''
    )
    events.changed(row['patient_id'], 'appointments', actor_id=user['id'])
    return {'ok': True}


@router.get('/desk/day')
def desk_day(day: date | None = None, user=Depends(allow('schedule'))):
    """Every doctor's bookings and free slots for one day, for the front desk."""
    out = []
    for d in (
        db.db()
        .users.find(
            {
                'organization_id': org_id(user),
                'role': 'clinician',
                'status': {'$nin': ['deactivated', 'closed']},
            }
        )
        .sort('name', 1)
    ):
        avail = availability_for(d['_id'])
        tz = zone(avail)
        chosen = day or datetime.now(tz).date()
        begin = datetime.combine(chosen, time.min, tz).astimezone(UTC)
        rows = list(
            db.db()
            .appointments.find(
                {
                    'clinician_id': d['_id'],
                    'status': {'$ne': 'cancelled'},
                    'starts_at': {'$gte': begin, '$lt': begin + timedelta(days=1)},
                }
            )
            .sort('starts_at', 1)
        )
        taken, names = {r['starts_at'] for r in rows}, _names({r['patient_id'] for r in rows})
        out.append(
            {
                'doctor': {'id': d['_id'], 'name': d['name'], 'specialty': d.get('specialty', '')},
                'appointments': [view(r, names) for r in rows],
                'free': [
                    db.serialize(s)
                    for s in generate_slots(avail, chosen, 1)
                    if s > db.now() and s not in taken
                ],
            }
        )
    return out


@router.get('/schedule')
def my_schedule(start: date | None = None, days: int = 7, user=Depends(clinician)):
    avail = availability_for(user['id'])
    tz = zone(avail)
    first = start or datetime.now(tz).date()
    begin = datetime.combine(first, time.min, tz).astimezone(UTC)
    end = begin + timedelta(days=max(1, min(days, 31)))
    rows = list(
        db.db()
        .appointments.find(
            {
                'clinician_id': user['id'],
                'starts_at': {'$gte': begin, '$lt': end},
                'status': {'$ne': 'cancelled'},
            }
        )
        .sort('starts_at', 1)
    )
    names = _names({r['patient_id'] for r in rows})
    slots = list(generate_slots(avail, first, max(1, min(days, 31))))
    return {
        'timezone': avail.get('timezone'),
        'appointments': [view(r, names) for r in rows],
        'slots': [db.serialize(s) for s in slots],
        'availability': db.serialize(avail),
    }
