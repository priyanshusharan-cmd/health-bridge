"""Availability windows and the slots they produce."""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from ..core import clock, db
from ..core.config import get_settings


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
