"""Today's queue as each person needs to see it: the staff, the patient, and the waiting-room screen."""

from __future__ import annotations

from datetime import date, datetime
from zoneinfo import ZoneInfo

from ..core import clock, db
from ..core.errors import not_found
from . import clinic, directory, visits

# Notes and diagnoses stay out of the queue
ON_CARD = (
    '_id',
    'token',
    'status',
    'kind',
    'urgent',
    'complaint',
    'arrived_at',
    'ready_at',
    'started_at',
    'completed_at',
    'clinician',
    'triage',
    'left',
    'day',
)
WITH_THE_DOCTOR, WAITING, SEEN, GONE = range(4)
PLACE = {
    'in_consult': WITH_THE_DOCTOR,
    'ready': WAITING,
    'waiting': WAITING,
    'completed': SEEN,
    'left': GONE,
}


def card(encounter: dict, people: dict[str, dict] | None = None) -> dict:
    patient_id = encounter['patient_id']
    if people is None:
        people = directory.identities(encounter['org_id'], [patient_id])
    return {
        **db.serialize({key: encounter.get(key) for key in ON_CARD}),
        'patient': people.get(patient_id),
    }


def _position(encounter: dict) -> tuple:
    """With the doctor first, then waiting (urgent before the rest), then those seen."""
    place = PLACE[encounter['status']]
    return place, place == WAITING and not encounter['urgent'], encounter['token']


def day_view(organization_id: str, day: date | None, *, doctor_id: str | None, with_bills: bool) -> dict:
    """Everyone who came or is expected on this day, for one doctor or the whole clinic."""
    org = clinic.org_or_404(organization_id)
    zone = clinic.clinic_zone(org)
    day = day or datetime.now(zone).date()
    names = {
        u['_id']: u['name']
        for u in db.db().users.find({'organization_id': org['_id'], 'role': 'clinician'}, {'name': 1})
    }
    # A consultation left open yesterday still has to be signed, so it stays on the list
    here = list(
        db.db().encounters.find(
            {
                'org_id': org['_id'],
                '$or': [{'day': day.isoformat()}, {'status': 'in_consult'}],
                **({'clinician_id': doctor_id} if doctor_id else {}),
            }
        )
    )
    expected = _expected([doctor_id] if doctor_id else list(names), day, zone)
    ids = {row['patient_id'] for row in (*here, *expected)}
    people = directory.identities(org['_id'], list(ids))
    bills = _bills([e['_id'] for e in here]) if with_bills else {}
    return {
        'day': day.isoformat(),
        'timezone': str(zone),
        'encounters': [
            {**card(e, people), 'invoice': bills.get(e['_id'])} for e in sorted(here, key=_position)
        ],
        'expected': [
            {
                **db.serialize({k: b.get(k) for k in ('_id', 'starts_at', 'mode', 'reason', 'clinician_id')}),
                'clinician_name': names.get(b['clinician_id']),
                'patient': people.get(b['patient_id']),
            }
            for b in expected
        ],
        'board_url': f'/board/{org["board_key"]}' if org.get('board_key') else None,
    }


def _expected(doctor_ids: list[str], day: date, zone: ZoneInfo) -> list[dict]:
    """Booked for this day and not checked in yet."""
    begin, end = clock.day_span(day, zone)
    return list(
        db.db()
        .appointments.find(
            {
                'clinician_id': {'$in': doctor_ids},
                'status': 'booked',
                'encounter_id': None,
                'starts_at': {'$gte': begin, '$lt': end},
            }
        )
        .sort('starts_at', 1)
    )


def _bills(encounter_ids: list[str]) -> dict[str, dict]:
    rows = db.db().invoices.find({'encounter_id': {'$in': encounter_ids}, 'status': {'$ne': 'void'}})
    return {r['encounter_id']: {'id': r['_id'], 'status': r['status'], 'balance': r['balance']} for r in rows}


def place_of(patient_id: str) -> dict | None:
    """Where a patient stands in line, for their own phone."""
    row = db.db().encounters.find_one({'patient_id': patient_id, 'open': True}, sort=[('arrived_at', -1)])
    if not row:
        return None
    serving = db.db().encounters.find_one(
        {'org_id': row['org_id'], 'clinician_id': row['clinician_id'], 'status': 'in_consult'}, {'token': 1}
    )
    shown = ('_id', 'token', 'status', 'arrived_at', 'clinician', 'urgent')
    return {
        **db.serialize({key: row[key] for key in shown}),
        'ahead': 0 if row['status'] == 'in_consult' else visits.ahead_of(row),
        'now_serving': serving['token'] if serving else None,
        'clinic': clinic.org_or_404(row['org_id'])['name'],
    }


def board(board_key: str) -> dict:
    """The waiting-room screen. Token numbers only: no names and nothing clinical."""
    org = db.db().organizations.find_one({'board_key': board_key})
    if not org:
        raise not_found('That board')
    day = clinic.local_day(org)
    waiting = (
        db.db()
        .encounters.find(
            {'org_id': org['_id'], 'day': day, 'open': True},
            {'token': 1, 'status': 1, 'clinician': 1, 'clinician_id': 1},
        )
        .sort([('urgent', -1), ('token', 1)])
    )
    rooms: dict[str, dict] = {}
    for row in waiting:
        name = row['clinician']['name']
        room = rooms.setdefault(row['clinician_id'], {'doctor': name, 'now': None, 'next': []})
        if row['status'] == 'in_consult':
            room['now'] = row['token']
        else:
            room['next'].append(row['token'])
    return {'clinic': org['name'], 'day': day, 'rooms': sorted(rooms.values(), key=lambda r: r['doctor'])}
