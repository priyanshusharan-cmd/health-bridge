"""Availability windows and the slots they produce."""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from ..core import audit, clock, db, events
from ..core.config import get_settings
from ..core.people import author, person


def availability_for(clinician_id: str) -> dict:
    row = db.db().availability.find_one({'_id': clinician_id})
    return row or {
        '_id': clinician_id,
        'timezone': get_settings().default_timezone,
        'slot_minutes': 20,
        'location': '',
        'video': True,
        'in_person': True,
        'windows': [],
    }


def zone(avail: dict) -> ZoneInfo:
    return clock.zone(avail.get('timezone'))


def generate_slots(avail: dict, start_day: date, days: int) -> list[datetime]:
    tz = zone(avail)
    step = timedelta(minutes=avail.get('slot_minutes', 20))
    out: set[datetime] = set()
    for offset in range(days):
        day = start_day + timedelta(days=offset)
        for w in avail.get('windows', []):
            if w['weekday'] != day.weekday():
                continue
            cursor = datetime.combine(day, time.fromisoformat(w['start']), tz)
            end = datetime.combine(day, time.fromisoformat(w['end']), tz)
            while cursor + step <= end:
                out.add(cursor.astimezone(UTC))
                cursor += step
    return sorted(out)


def free_slots(clinician_id: str, days: int = 14, lead_minutes: int = 30) -> list[datetime]:
    avail = availability_for(clinician_id)
    today = datetime.now(zone(avail)).date()
    earliest = db.now() + timedelta(minutes=lead_minutes)
    taken = {
        row['starts_at']
        for row in db.db().appointments.find(
            {'clinician_id': clinician_id, 'status': 'booked', 'starts_at': {'$gte': db.now()}},
            {'starts_at': 1},
        )
    }
    return [s for s in generate_slots(avail, today, days) if s > earliest and s not in taken]


def bookings(clinician_id: str, avail: dict, first: date, days: int) -> list[dict]:
    """What is on this doctor's list on these days, cancelled bookings left out."""
    begin, end = clock.day_span(first, zone(avail), days)
    return list(
        db.db()
        .appointments.find(
            {
                'clinician_id': clinician_id,
                'status': {'$ne': 'cancelled'},
                'starts_at': {'$gte': begin, '$lt': end},
            }
        )
        .sort('starts_at', 1)
    )


def waiting_booking(appointment_id: str, patient_id: str, clinician_id: str) -> dict | None:
    """This booking, if it is still ahead of its check-in."""
    return db.db().appointments.find_one(
        {
            '_id': appointment_id,
            'patient_id': patient_id,
            'clinician_id': clinician_id,
            'status': 'booked',
            'encounter_id': None,
        }
    )


def cancel(booking: dict, by: dict, reason: str) -> bool:
    """Cancel one booked visit and tell the other people in it. False when it had already started or ended."""
    done = db.db().appointments.update_one(
        {'_id': booking['_id'], 'status': 'booked', 'encounter_id': None},
        {
            '$set': {
                'status': 'cancelled',
                'cancelled': {'by': author(by), 'reason': reason, 'at': db.now()},
            }
        },
    )
    if not done.modified_count:
        return False
    patient_id = booking['patient_id']
    audit.record(patient_id, by, 'Visit cancelled', reason)
    events.notify(
        [booking['clinician_id'], patient_id],
        'appointment',
        f'{by["name"]} cancelled a visit',
        reason or 'No reason given.',
        patient_id=patient_id,
        link='/',
        actor_id=by['id'],
    )
    events.changed(patient_id, 'appointments', actor_id=by['id'])
    events.publish([booking['clinician_id']], 'schedule.changed', {})
    return True


def stop_seeing_patients(doctor: dict, by: dict) -> int:
    """Cancel what is still ahead for a doctor who is leaving, so nobody travels to a visit that will not happen."""
    ahead = db.db().appointments.find(
        {'clinician_id': person(doctor)['id'], 'status': 'booked', 'starts_at': {'$gt': db.now()}}
    )
    reason = f'{doctor["name"]} is no longer available. Please book with another doctor.'
    return sum(cancel(booking, by, reason) for booking in list(ahead))
