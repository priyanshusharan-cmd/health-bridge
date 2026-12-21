"""Clinician availability, open slots and patient bookings."""
from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator, model_validator
from pymongo.errors import DuplicateKeyError

from ...core import audit, cache, db, events
from ...core.errors import AppError, conflict, forbidden, invalid, not_found
from ...services.scheduling import DEFAULT_TZ, availability_for, free_slots, generate_slots, zone
from ..deps import clinician, current_user, ensure_access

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
    timezone: str = DEFAULT_TZ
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
            raise ValueError('Choose a valid time zone.')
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


def view(row: dict, names: dict[str, dict] | None = None) -> dict:
    out = db.serialize(row)
    if names is not None:
        out['patient'] = names.get(row['patient_id'])
        out['clinician'] = names.get(row['clinician_id'])
    return out


def _names(ids) -> dict[str, dict]:
    return {u['_id']: {'id': u['_id'], 'name': u['name'], 'initials': u.get('initials', ''), 'specialty': u.get('specialty', '')}
            for u in db.db().users.find({'_id': {'$in': list(ids)}}, {'name': 1, 'initials': 1, 'specialty': 1})}


@router.get('/me/availability')
def my_availability(user=Depends(clinician)):
    return db.serialize(availability_for(user['id']))


@router.put('/me/availability')
def set_availability(body: AvailabilityIn, user=Depends(clinician)):
    if not body.video and not body.in_person:
        raise invalid('Offer at least one kind of visit.')
    doc = {**body.model_dump(), 'windows': [w.model_dump() for w in body.windows], 'updated_at': db.now()}
    db.db().availability.update_one({'_id': user['id']}, {'$set': doc}, upsert=True)
    return db.serialize(availability_for(user['id']))


@router.get('/clinicians/{clinician_id}/slots')
def open_slots(clinician_id: str, days: int = 14, user=Depends(current_user)):
    if user['role'] == 'patient':
        if not db.db().care_team.find_one({'clinician_id': clinician_id, 'patient_id': user['id']}):
            raise forbidden('You can book with clinicians on your care team.')
    elif user['id'] != clinician_id:
        raise forbidden('You can only view your own slots.')
    avail = availability_for(clinician_id)
    free = free_slots(clinician_id, max(1, min(days, 42)))
    return {'timezone': avail.get('timezone'), 'slot_minutes': avail.get('slot_minutes'), 'location': avail.get('location', ''),
            'modes': [m for m, on in (('in_person', avail.get('in_person', True)), ('video', avail.get('video', True))) if on],
            'slots': [db.serialize(s) for s in free]}


@router.get('/patients/{patient_id}/appointments')
def patient_appointments(patient_id: str, user=Depends(current_user)):
    ensure_access(user, patient_id)
    rows = list(db.db().appointments.find({'patient_id': patient_id}).sort('starts_at', -1).limit(100))
    names = _names({r['patient_id'] for r in rows} | {r['clinician_id'] for r in rows})
    care_team = [{**n, 'id': cid} for cid, n in _names(events.care_team(patient_id)).items()]
    return {'appointments': [view(r, names) for r in rows], 'care_team': care_team}


@router.post('/patients/{patient_id}/appointments', status_code=201)
def book(patient_id: str, body: BookingIn, user=Depends(current_user)):
    ensure_access(user, patient_id)
    if not db.db().care_team.find_one({'clinician_id': body.clinician_id, 'patient_id': patient_id}):
        raise forbidden('That clinician is not on this care team.')
    if user['role'] == 'clinician' and user['id'] != body.clinician_id:
        raise forbidden('Book into your own schedule.')
    starts = body.starts_at if body.starts_at.tzinfo else body.starts_at.replace(tzinfo=timezone.utc)
    starts = starts.astimezone(timezone.utc)
    avail = availability_for(body.clinician_id)
    tz = zone(avail)
    valid = set(generate_slots(avail, starts.astimezone(tz).date(), 1))
    if starts not in valid or starts <= db.now():
        raise invalid('That time is not an open slot. Pick another.')
    if body.mode == 'video' and not avail.get('video', True) or body.mode == 'in_person' and not avail.get('in_person', True):
        raise invalid('That kind of visit is not offered.')
    lock = cache.key('lock', 'slot', body.clinician_id, int(starts.timestamp()))
    if not cache.r().set(lock, user['id'], nx=True, px=8000):
        raise conflict('Someone is booking this slot right now. Pick another time.', 'slot_taken')
    try:
        row = {'_id': db.new_id(), 'patient_id': patient_id, 'clinician_id': body.clinician_id, 'starts_at': starts,
               'ends_at': starts + timedelta(minutes=avail.get('slot_minutes', 20)), 'mode': body.mode,
               'location': avail.get('location', '') if body.mode == 'in_person' else 'Video call',
               'reason': body.reason.strip(), 'status': 'booked', 'booked_by': {'id': user['id'], 'name': user['name'], 'role': user['role']},
               'created_at': db.now(), 'cancelled': None}
        try:
            db.db().appointments.insert_one(row)
        except DuplicateKeyError:
            raise conflict('That slot was just taken. Pick another time.', 'slot_taken')
    finally:
        cache.delete(lock)
    patient_name = db.db().users.find_one({'_id': patient_id}, {'name': 1})['name']
    when = starts.astimezone(tz).strftime('%a %d %b, %I:%M %p').replace(' 0', ' ')
    audit.record(patient_id, user, 'Visit booked', when)
    recipients = [body.clinician_id] if user['role'] == 'patient' else [patient_id]
    events.notify(recipients, 'appointment', f'{patient_name} booked a visit' if user['role'] == 'patient' else f"{user['name']} booked a visit for you",
                  when + (f' · {body.reason.strip()}' if body.reason.strip() else ''), patient_id=patient_id,
                  link='/schedule' if user['role'] == 'patient' else '/visits', actor_id=user['id'])
    events.changed(patient_id, 'appointments', actor_id=user['id'])
    events.publish([body.clinician_id], 'schedule.changed', {})
    return view(row)


@router.post('/appointments/{appointment_id}/cancel')
def cancel(appointment_id: str, body: CancelIn, user=Depends(current_user)):
    row = db.db().appointments.find_one({'_id': appointment_id})
    if not row:
        raise not_found('That visit')
    ensure_access(user, row['patient_id'])
    if row['status'] != 'booked':
        raise conflict('This visit is not booked any more.')
    db.db().appointments.update_one({'_id': appointment_id}, {'$set': {'status': 'cancelled', 'cancelled': {
        'by': {'id': user['id'], 'name': user['name'], 'role': user['role']}, 'reason': body.reason.strip(), 'at': db.now()}}})
    audit.record(row['patient_id'], user, 'Visit cancelled', body.reason.strip())
    other = row['clinician_id'] if user['role'] == 'patient' else row['patient_id']
    events.notify([other], 'appointment', f"{user['name']} cancelled a visit", body.reason.strip() or 'No reason given.', patient_id=row['patient_id'],
                  link='/schedule' if other == row['clinician_id'] else '/visits', actor_id=user['id'])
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
    audit.record(row['patient_id'], user, 'Visit completed' if body.status == 'completed' else 'Marked as no-show', '')
    events.changed(row['patient_id'], 'appointments', actor_id=user['id'])
    return {'ok': True}


@router.get('/schedule')
def my_schedule(start: date | None = None, days: int = 7, user=Depends(clinician)):
    avail = availability_for(user['id'])
    tz = zone(avail)
    first = start or datetime.now(tz).date()
    begin = datetime.combine(first, time.min, tz).astimezone(timezone.utc)
    end = begin + timedelta(days=max(1, min(days, 31)))
    rows = list(db.db().appointments.find({'clinician_id': user['id'], 'starts_at': {'$gte': begin, '$lt': end}, 'status': {'$ne': 'cancelled'}}).sort('starts_at', 1))
    names = _names({r['patient_id'] for r in rows})
    slots = [s for s in generate_slots(avail, first, max(1, min(days, 31)))]
    return {'timezone': avail.get('timezone'), 'appointments': [view(r, names) for r in rows], 'slots': [db.serialize(s) for s in slots],
            'availability': db.serialize(avail)}
