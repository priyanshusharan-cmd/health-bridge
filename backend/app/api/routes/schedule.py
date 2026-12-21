"""Clinician availability, open slots and patient bookings."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field, field_validator, model_validator
from pymongo.errors import DuplicateKeyError

from ...core import audit, cache, db, events
from ...core.config import get_settings
from ...core.errors import conflict, forbidden, invalid, not_found
from ...core.people import author
from ...services import clinic, directory
from ...services.scheduling import availability_for, bookings, free_slots, generate_slots, zone
from ..access import ensure_access
from ..deps import allow, clinician, current_user, org_id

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
        directory.is_registered(doctor['organization_id'], patient_id)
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


@router.get('/doctors')
def doctors(user=Depends(current_user)):
    """Doctors a person can be booked with: the clinic's own, or for a patient, those at clinics they are registered with."""
    if user['role'] == 'patient':
        orgs = [r['org_id'] for r in db.db().org_patients.find({'patient_id': user['id']}, {'org_id': 1})]
    else:
        orgs = [org_id(user)] if user.get('organization') else []
    names = {o['_id']: o['name'] for o in db.db().organizations.find({'_id': {'$in': orgs}}, {'name': 1})}
    out = [
        {
            'id': u['_id'],
            'name': u['name'],
            'initials': u.get('initials', ''),
            'specialty': u.get('specialty', ''),
            'department': u.get('department', ''),
            'clinic': names.get(u['organization_id']),
        }
        for u in clinic.doctors(orgs)
    ]
    if user['role'] == 'patient':  # their own doctors first
        own = set(events.care_team(user['id']))
        out.sort(key=lambda d: d['id'] not in own)
    return out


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
    query, team = {'patient_id': patient_id}, events.care_team(patient_id)
    if user['role'] != 'patient' and user['id'] not in team:  # the desk sees its own clinic's bookings only
        query['org_id'] = org_id(user)
        team = [d['_id'] for d in clinic.doctors([org_id(user)]) if d['_id'] in team]
    rows = list(db.db().appointments.find(query).sort('starts_at', -1).limit(100))
    names = _names({r['patient_id'] for r in rows} | {r['clinician_id'] for r in rows})
    return {'appointments': [view(r, names) for r in rows], 'care_team': list(_names(team).values())}


@router.post('/patients/{patient_id}/appointments', status_code=201)
def book(patient_id: str, body: BookingIn, user=Depends(current_user)):
    ensure_access(user, patient_id, 'schedule')
    organization_id = may_book(body.clinician_id, patient_id)
    if user['role'] != 'patient' and organization_id != org_id(user):
        raise forbidden('You can only book visits at your own clinic.')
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
            'org_id': organization_id,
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
    if user['role'] != 'patient' and row['org_id'] != org_id(user):
        raise not_found('That visit')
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
    return [_doctor_day(doctor, day) for doctor in clinic.doctors([org_id(user)])]


def _doctor_day(doctor: dict, day: date | None) -> dict:
    avail = availability_for(doctor['_id'])
    day = day or datetime.now(zone(avail)).date()
    rows = bookings(doctor['_id'], avail, day, 1)
    names, taken = _names({r['patient_id'] for r in rows}), {r['starts_at'] for r in rows}
    free = [s for s in generate_slots(avail, day, 1) if s > db.now() and s not in taken]
    return {
        'doctor': {'id': doctor['_id'], 'name': doctor['name'], 'specialty': doctor.get('specialty', '')},
        'appointments': [view(r, names) for r in rows],
        'free': [db.serialize(s) for s in free],
    }


@router.get('/schedule')
def my_schedule(start: date | None = None, days: int = Query(7, ge=1, le=31), user=Depends(clinician)):
    avail = availability_for(user['id'])
    first = start or datetime.now(zone(avail)).date()
    rows = bookings(user['id'], avail, first, days)
    names = _names({r['patient_id'] for r in rows})
    return {
        'timezone': avail.get('timezone'),
        'appointments': [view(r, names) for r in rows],
        'slots': [db.serialize(s) for s in generate_slots(avail, first, days)],
        'availability': db.serialize(avail),
    }
