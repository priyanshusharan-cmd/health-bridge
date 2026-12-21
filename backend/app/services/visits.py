"""A clinic visit from arrival to signature.

    waiting ──nurse──▶ ready ──doctor──▶ in_consult ──sign──▶ completed
       └───────────────doctor──────────────▲   │
       └──── left (before being seen)          └── back to ready

Every step is one conditional update on the current status, so two people acting at once cannot
both win. A signed note is never edited: later remarks are added as addenda.
"""

from __future__ import annotations

import re
from datetime import timedelta

from pymongo.errors import DuplicateKeyError

from ..core import audit, db, events
from ..core.errors import AppError, conflict, forbidden, invalid
from . import billing, clinic, clinical

OPEN = ('waiting', 'ready', 'in_consult')
EMPTY_NOTE = {
    'complaint': '',
    'history': '',
    'examination': '',
    'assessment': '',
    'plan': '',
    'advice': '',
    'diagnoses': [],
    'prescription': [],
    'follow_up_on': None,
}

# Name families for the prescribing check. A prompt to look again, not a drug-interaction service.
ALLERGY_FAMILIES = [
    {
        'penicillin',
        'amoxicillin',
        'amoxycillin',
        'ampicillin',
        'piperacillin',
        'cloxacillin',
        'flucloxacillin',
        'augmentin',
        'co-amoxiclav',
    },
    {
        'sulfa',
        'sulpha',
        'sulfonamide',
        'sulfamethoxazole',
        'cotrimoxazole',
        'co-trimoxazole',
        'sulfasalazine',
        'sulfadiazine',
    },
    {'aspirin', 'nsaid', 'nsaids', 'ibuprofen', 'diclofenac', 'naproxen', 'aceclofenac', 'ketorolac'},
]


def person(user: dict) -> dict:
    return {'id': user.get('id') or user['_id'], 'name': user['name'], 'role': user['role']}


def changed(encounter: dict, actor_id: str | None = None) -> None:
    """Refresh every staff screen showing the queue, and the patient's own place in it."""
    events.publish(
        [*clinic.staff_ids(encounter['org_id']), encounter['patient_id']],
        'queue.changed',
        {'encounter_id': encounter['_id']},
    )
    events.changed(encounter['patient_id'], 'visits', actor_id=actor_id)


def check_in(
    org: dict,
    patient: dict,
    doctor: dict,
    by: dict,
    *,
    appointment: dict | None = None,
    complaint: str = '',
    urgent: bool = False,
) -> dict:
    day = clinic.local_day(org)
    current = db.db().encounters.find_one({'org_id': org['_id'], 'patient_id': patient['_id'], 'open': True})
    if current and current['day'] == day:
        raise conflict(f'{patient["name"]} is already checked in.', 'already_checked_in')
    if current and current['status'] == 'in_consult':
        raise conflict(
            f'{current["clinician"]["name"]} has not signed the visit from {current["day"]}. It has to be signed first.',
            'unsigned_visit',
        )
    if current:
        leave(current, by, 'Still waiting when the clinic closed')
    token = clinic.next_number(f'token:{org["_id"]}:{doctor["_id"]}:{day}')
    now = db.now()
    row = {
        '_id': db.new_id(),
        'org_id': org['_id'],
        'patient_id': patient['_id'],
        'clinician_id': doctor['_id'],
        'clinician': person(doctor),
        'appointment_id': appointment['_id'] if appointment else None,
        'kind': 'booked' if appointment else 'walk_in',
        'day': day,
        'token': token,
        'status': 'waiting',
        'open': True,
        'urgent': urgent,
        'complaint': complaint.strip(),
        'arrived_at': now,
        'checked_in_by': person(by),
        'ready_at': None,
        'triage': None,
        'started_at': None,
        'completed_at': None,
        'note': dict(EMPTY_NOTE),
        'note_rev': 0,
        'signed_by': None,
        'signed_at': None,
        'addenda': [],
        'left': None,
    }
    fee = clinic.consultation_service(org['_id'], doctor['_id'])
    try:
        with db.transaction() as session:
            db.db().encounters.insert_one(row, session=session)
            clinic.join_care_team(org['_id'], doctor['_id'], patient['_id'], session)
            if appointment:
                db.db().appointments.update_one(
                    {'_id': appointment['_id']},
                    {'$set': {'encounter_id': row['_id'], 'arrived_at': now}},
                    session=session,
                )
            if fee:
                billing.create(org['_id'], patient['_id'], by, [billing.line(fee)], row['_id'], session)
            audit.record(
                patient['_id'], by, 'Checked in', f'Token {token} for {doctor["name"]}', session=session
            )
    except DuplicateKeyError:
        raise conflict(f'{patient["name"]} is already checked in.', 'already_checked_in')
    events.notify(
        [patient['_id']],
        'queue',
        f'You are checked in. Token {token}',
        f'{doctor["name"]} · {org["name"]}',
        patient_id=patient['_id'],
        link='/',
        actor_id=by['id'],
    )
    changed(row, by['id'])
    return row


def move(
    encounter: dict,
    allowed: tuple[str, ...],
    values: dict,
    refused: str,
    *,
    extra: dict | None = None,
    session=None,
) -> dict:
    row = db.db().encounters.find_one_and_update(
        {'_id': encounter['_id'], 'status': {'$in': list(allowed)}, **(extra or {})},
        {'$set': values},
        return_document=True,
        session=session,
    )
    if not row:
        raise conflict(refused, 'visit_moved_on')
    return row


def triage(encounter: dict, by: dict, readings: list[dict], note: str, urgent: bool) -> dict:
    now = db.now()
    docs = [
        {
            '_id': db.new_id(),
            'patient_id': encounter['patient_id'],
            'encounter_id': encounter['_id'],
            'context': 'resting',
            'note': '',
            'value': None,
            'systolic': None,
            'diastolic': None,
            **r,
            'measured_at': now,
            'recorded_by': person(by),
            'created_at': now,
        }
        for r in readings
    ]
    with db.transaction() as session:
        # Someone already with the doctor stays there; measurements are still added to the visit.
        status = 'ready' if encounter['status'] == 'waiting' else encounter['status']
        row = move(
            encounter,
            (encounter['status'],),
            {
                'status': status,
                'urgent': urgent,
                'ready_at': encounter.get('ready_at') or now,
                'triage': {'note': note.strip(), 'by': person(by), 'at': now},
            },
            'This visit changed while you were typing. Refresh the queue.',
            session=session,
        )
        if docs:
            db.db().vitals.insert_many(docs, session=session)
        audit.record(
            encounter['patient_id'],
            by,
            'Measurements taken',
            ', '.join(r['type'].replace('_', ' ') for r in readings),
            session=session,
        )
    events.changed(encounter['patient_id'], 'vitals', actor_id=by['id'])
    changed(row, by['id'])
    return row


def start(encounter: dict, doctor: dict) -> dict:
    if encounter['clinician_id'] != doctor['id']:
        raise forbidden(f'This patient is waiting for {encounter["clinician"]["name"]}.')
    busy = db.db().encounters.find_one(
        {'clinician_id': doctor['id'], 'status': 'in_consult', '_id': {'$ne': encounter['_id']}}, {'token': 1}
    )
    if busy:
        raise conflict(f'Finish or pause token {busy["token"]} first.', 'already_consulting')
    if encounter['status'] == 'in_consult':
        return encounter
    try:
        row = move(
            encounter,
            ('waiting', 'ready'),
            {'status': 'in_consult', 'started_at': encounter.get('started_at') or db.now()},
            'This visit is no longer waiting.',
        )
    except DuplicateKeyError:
        raise conflict('You already have a consultation open.', 'already_consulting')
    events.notify(
        [encounter['patient_id']],
        'queue',
        f'{doctor["name"]} is ready for you',
        f'Token {encounter["token"]}',
        patient_id=encounter['patient_id'],
        link='/',
        actor_id=doctor['id'],
    )
    changed(row, doctor['id'])
    return row


def pause(encounter: dict, doctor: dict) -> dict:
    row = move(
        encounter,
        ('in_consult',),
        {'status': 'ready'},
        'This visit is not in consultation.',
        extra={'clinician_id': doctor['id']},
    )
    changed(row, doctor['id'])
    return row


def leave(encounter: dict, by: dict, reason: str) -> dict:
    row = move(
        encounter,
        ('waiting', 'ready'),
        {
            'status': 'left',
            'open': False,
            'completed_at': db.now(),
            'left': {'reason': reason.strip(), 'by': person(by), 'at': db.now()},
        },
        'Only patients still waiting can be marked as left.',
    )
    if encounter.get('appointment_id'):
        db.db().appointments.update_one({'_id': encounter['appointment_id']}, {'$set': {'status': 'no_show'}})
    audit.record(encounter['patient_id'], by, 'Left before being seen', reason.strip())
    changed(row, by['id'])
    return row


def save_note(encounter: dict, doctor: dict, note: dict, rev: int) -> dict:
    row = db.db().encounters.find_one_and_update(
        {'_id': encounter['_id'], 'clinician_id': doctor['id'], 'status': 'in_consult', 'note_rev': rev},
        {'$set': {'note': note}, '$inc': {'note_rev': 1}},
        return_document=True,
    )
    if row:
        return row
    current = db.db().encounters.find_one({'_id': encounter['_id']})
    if current['clinician_id'] != doctor['id']:
        raise forbidden('Only the treating doctor can write this note.')
    if current['status'] != 'in_consult':
        raise conflict(
            'This visit is signed or not in consultation, so the note cannot be changed.', 'note_closed'
        )
    raise conflict('This note was changed in another window. Reload to see the latest version.', 'stale_note')


GENERIC = {
    'acid',
    'drug',
    'drugs',
    'tablet',
    'tab',
    'capsule',
    'cap',
    'syrup',
    'sodium',
    'medicine',
    'medicines',
    'allergy',
    'and',
}


def _words(text: str) -> set[str]:
    return set(re.findall(r'[a-z][a-z-]{2,}', text.lower())) - GENERIC


def allergy_matches(patient_id: str, prescription: list[dict]) -> list[dict]:
    """Prescribed names that match a listed allergy, directly or through a well-known name family."""
    out = []
    for allergy in db.db().allergies.find({'patient_id': patient_id}):
        listed = _words(allergy['substance'])
        related = listed | {w for family in ALLERGY_FAMILIES if family & listed for w in family}
        for item in prescription:
            if _words(item['name']) & related:
                out.append(
                    {
                        'medicine': item['name'],
                        'allergy': allergy['substance'],
                        'reaction': allergy.get('reaction', ''),
                        'severity': allergy.get('severity', 'unknown'),
                    }
                )
    return out


def sign(encounter: dict, doctor: dict, rev: int, allergy_reason: str) -> dict:
    if encounter['clinician_id'] != doctor['id']:
        raise forbidden('Only the treating doctor can sign this visit.')
    note = encounter['note']
    if not note['assessment'].strip() and not note['diagnoses']:
        raise invalid(
            'Write an assessment or add a diagnosis before signing.', {'assessment': 'Needed before signing.'}
        )
    matches = allergy_matches(encounter['patient_id'], note['prescription'])
    if matches and len(allergy_reason.strip()) < 5:
        names = ', '.join(f'{m["medicine"]} (allergy: {m["allergy"]})' for m in matches)
        raise AppError(
            422,
            f'Possible allergy match: {names}. Change the prescription, or give a reason to continue.',
            'allergy_match',
            {'allergy_reason': names},
        )
    now, pid = db.now(), encounter['patient_id']
    author = person(doctor)
    with db.transaction() as session:
        row = move(
            encounter,
            ('in_consult',),
            {
                'status': 'completed',
                'open': False,
                'completed_at': now,
                'signed_by': author,
                'signed_at': now,
                'allergy_override': {'reason': allergy_reason.strip(), 'matches': matches}
                if matches
                else None,
            },
            'The note changed or was already signed. Reload it.',
            extra={'note_rev': rev},
            session=session,
        )
        for item in note['prescription']:
            values = {
                'dose': item['dose'],
                'schedule': item['schedule'],
                'timing': item['timing'],
                'as_needed': item['as_needed'],
                'status': 'active',
                'notes': ' · '.join(
                    x
                    for x in [f'{item["days"]} days' if item.get('days') else '', item.get('notes', '')]
                    if x
                ),
                'source': 'clinician_verified',
                'verified_by': author,
                'verified_at': now,
                'updated_at': now,
                'encounter_id': encounter['_id'],
                'started_on': clinic.local_day(clinic.org_or_404(encounter['org_id'])),
                'ends_on': (now + timedelta(days=item['days'])).date().isoformat()
                if item.get('days')
                else None,
            }
            db.db().medications.update_one(
                {'patient_id': pid, 'name': {'$regex': f'^{re.escape(item["name"])}$', '$options': 'i'}},
                {
                    '$set': values,
                    '$setOnInsert': {
                        '_id': db.new_id(),
                        'patient_id': pid,
                        'name': item['name'],
                        'created_by': author,
                        'created_at': now,
                    },
                },
                upsert=True,
                session=session,
            )
        if note['advice'].strip():
            version = db.db().instructions.count_documents({'patient_id': pid}, session=session) + 1
            db.db().instructions.update_many(
                {'patient_id': pid, 'status': 'published'},
                {'$set': {'status': 'superseded', 'superseded_at': now}},
                session=session,
            )
            db.db().instructions.insert_one(
                {
                    '_id': db.new_id(),
                    'patient_id': pid,
                    'version': version,
                    'status': 'published',
                    'original': note['plan'].strip() or note['advice'].strip(),
                    'plain': note['advice'].strip(),
                    'language': 'en',
                    'translated': '',
                    'author': author,
                    'created_at': now,
                    'published_at': now,
                    'acknowledgement': None,
                    'withdrawn': None,
                    'brief_id': None,
                    'encounter_id': encounter['_id'],
                    'override_reason': 'Written during the visit.',
                    'source_revision': clinical.revision(pid, session=session)
                    + (1 if note['prescription'] else 0),
                },
                session=session,
            )
        if note['prescription']:
            clinical.mark_outdated(pid, 'New prescription', session=session)
        if encounter.get('appointment_id'):
            db.db().appointments.update_one(
                {'_id': encounter['appointment_id']}, {'$set': {'status': 'completed'}}, session=session
            )
        audit.record(
            pid,
            doctor,
            'Visit signed',
            ', '.join(d['text'] for d in note['diagnoses'])[:200],
            session=session,
            ref={'encounter_id': encounter['_id']},
        )
        events.notify(
            [pid],
            'visit',
            f'Your visit summary from {doctor["name"]} is ready',
            'See the advice, prescription and tests from today.',
            patient_id=pid,
            link=f'/visits/{encounter["_id"]}',
            actor_id=doctor['id'],
            session=session,
        )
    events.changed(pid, 'medications', 'instructions', 'brief', 'appointments', actor_id=doctor['id'])
    changed(row, doctor['id'])
    return row


def ahead_of(encounter: dict) -> int:
    """How many people the doctor sees before this one: urgent first, then by token."""
    base = {
        'org_id': encounter['org_id'],
        'clinician_id': encounter['clinician_id'],
        'day': encounter['day'],
        '_id': {'$ne': encounter['_id']},
    }
    earlier = {'token': {'$lt': encounter['token']}}
    before = [{'urgent': True, **earlier}] if encounter['urgent'] else [{'urgent': True}, earlier]
    return db.db().encounters.count_documents(
        {**base, '$or': [{'status': 'in_consult'}, {'status': {'$in': ['waiting', 'ready']}, '$or': before}]}
    )
