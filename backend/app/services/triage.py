"""Where each patient stands in the visit handoff, and what needs the clinician next."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from ..core import db
from . import clinical
from .scheduling import availability_for, zone

STEPS = ['intake', 'records', 'brief', 'review', 'instructions']


def _latest(
    collection: str, ids: list[str], sort: str, fields: list[str], match: dict | None = None
) -> dict[str, dict]:
    """The newest document per patient, in one query."""
    rows = db.db()[collection].aggregate(
        [
            {'$match': {'patient_id': {'$in': ids}, **(match or {})}},
            {'$sort': {'patient_id': 1, sort: -1}},
            {'$group': {'_id': '$patient_id', 'doc': {'$first': {f: f'${f}' for f in ['_id', *fields]}}}},
        ]
    )
    return {r['_id']: r['doc'] for r in rows}


def _count(collection: str, ids: list[str], match: dict) -> dict[str, int]:
    return {
        r['_id']: r['n']
        for r in db.db()[collection].aggregate(
            [
                {'$match': {'patient_id': {'$in': ids}, **match}},
                {'$group': {'_id': '$patient_id', 'n': {'$sum': 1}}},
            ]
        )
    }


def _progress(
    intake: dict | None, records: int, busy: int, brief: dict | None, instruction: dict | None
) -> dict:
    # Conflicts only need attention while the brief waits for review; approving requires confirming each one.
    conflicts = (
        [f for f in brief.get('flags') or [] if f['kind'] == 'conflict']
        if brief and brief['status'] == 'pending'
        else []
    )
    steps = {
        'intake': 'done' if intake else 'empty',
        'records': 'busy' if busy else ('done' if records else 'empty'),
        'brief': 'empty',
        'review': 'empty',
        'instructions': 'empty',
    }
    if brief:
        if brief['status'] == 'outdated':
            steps['brief'] = 'stale'
        else:
            steps['brief'] = 'done'
            steps['review'] = {
                'approved': 'done',
                'flagged': 'flag',
                'pending': 'flag' if conflicts else 'current',
            }[brief['status']]
    if instruction:
        after_brief = (
            not brief
            or brief['status'] == 'outdated'
            or (instruction.get('published_at') and instruction['published_at'] >= brief['created_at'])
        )
        steps['instructions'] = 'done' if after_brief else 'current' if steps['review'] == 'done' else 'empty'
    elif steps['review'] == 'done':
        steps['instructions'] = 'current'
    if steps['brief'] in ('empty', 'stale') and (intake or records):
        steps['brief'] = 'stale' if brief else 'current'
    return {
        'steps': [{'key': k, 'state': steps[k]} for k in STEPS],
        'brief_status': brief['status'] if brief else None,
        'brief_id': brief['_id'] if brief else None,
        'conflicts': len(conflicts),
        'records': records,
        'uploading': busy,
        'intake_reason': (intake or {}).get('reason'),
        'instruction': db.serialize(instruction) if instruction else None,
    }


def cards(patients: list[dict], clinician_id: str | None = None) -> list[dict]:
    """A card per patient. Always seven queries, however long the care list grows."""
    if not patients:
        return []
    ids, now = [p['_id'] for p in patients], db.now()
    intakes = _latest('intakes', ids, 'created_at', ['reason'])
    records = _count('records', ids, {'status': 'active'})
    uploading = _count('upload_jobs', ids, {'state': {'$in': ['queued', 'processing']}})
    briefs = _latest('briefs', ids, 'created_at', ['status', 'flags', 'created_at'])
    instructions = _latest(
        'instructions',
        ids,
        'published_at',
        ['published_at', 'acknowledgement', 'version'],
        {'status': 'published'},
    )
    booked: dict[str, dict] = {}
    for v in (
        db.db()
        .appointments.find(
            {
                'patient_id': {'$in': ids},
                'status': 'booked',
                'starts_at': {'$gte': now - timedelta(minutes=30)},
                **({'clinician_id': clinician_id} if clinician_id else {}),
            }
        )
        .sort('starts_at', 1)
    ):
        booked.setdefault(v['patient_id'], v)
    waiting: dict[str, list[dict]] = {}
    for c in (
        db.db()
        .conversations.find(
            {'patient_id': {'$in': ids}, 'status': 'open', 'last_message.author.role': 'patient'},
            {'patient_id': 1, 'last_message': 1},
        )
        .sort('last_message_at', -1)
    ):
        waiting.setdefault(c['patient_id'], []).append(c)
    return [
        _card(
            p,
            _progress(
                intakes.get(p['_id']),
                records.get(p['_id'], 0),
                uploading.get(p['_id'], 0),
                briefs.get(p['_id']),
                instructions.get(p['_id']),
            ),
            booked.get(p['_id']),
            waiting.get(p['_id'], [])[:3],
            now,
        )
        for p in patients
    ]


def _card(patient: dict, p: dict, next_visit: dict | None, waiting: list[dict], now: datetime) -> dict:
    pid = patient['_id']
    reasons: list[dict] = []
    score = 0
    if p['brief_status'] == 'pending':
        reasons.append(
            {
                'kind': 'review',
                'text': 'Brief ready to review'
                + (
                    f' · {p["conflicts"]} conflict{"s" if p["conflicts"] != 1 else ""}'
                    if p['conflicts']
                    else ''
                ),
            }
        )
        score += 50 + 20 * p['conflicts']
    if p['brief_status'] == 'flagged':
        reasons.append({'kind': 'flagged', 'text': 'Brief flagged, waiting on clarification'})
        score += 15
    for c in waiting:
        reasons.append(
            {
                'kind': 'message',
                'text': f'Asked: “{(c.get("last_message") or {}).get("text", "")[:90]}”',
                'conversation_id': c['_id'],
            }
        )
        score += 40
    if p['brief_status'] == 'outdated' or (p['brief_status'] is None and p['steps'][2]['state'] == 'current'):
        reasons.append(
            {
                'kind': 'prepare',
                'text': 'New information since the last brief'
                if p['brief_status']
                else 'No brief prepared yet',
            }
        )
        score += 20
    if p['uploading']:
        reasons.append(
            {
                'kind': 'uploading',
                'text': f'{p["uploading"]} record{"s" if p["uploading"] != 1 else ""} processing',
            }
        )
    if p['steps'][4]['state'] == 'current':
        reasons.append({'kind': 'instructions', 'text': 'Approved · instructions not sent yet'})
        score += 25
    if next_visit:
        hours = (next_visit['starts_at'] - now).total_seconds() / 3600
        if hours <= 24:
            score += 30 if p['brief_status'] != 'approved' else 5
    return {
        'patient': {
            'id': pid,
            'name': patient['name'],
            'initials': patient.get('initials', ''),
            'age': clinical.age(patient.get('date_of_birth')),
            'sex': patient.get('sex'),
        },
        'progress': p,
        'next_visit': db.serialize(
            {k: next_visit[k] for k in ('_id', 'starts_at', 'mode', 'location', 'reason')}
        )
        if next_visit
        else None,
        'reasons': reasons,
        'score': score,
    }


def today(clinician: dict) -> dict:
    patient_ids = [
        r['patient_id'] for r in db.db().care_team.find({'clinician_id': clinician['id']}, {'patient_id': 1})
    ]
    patients = list(db.db().users.find({'_id': {'$in': patient_ids}}))
    listed = cards(patients, clinician['id'])
    listed.sort(
        key=lambda c: (
            -c['score'],
            c['next_visit']['starts_at'] if c['next_visit'] else '9999',
            c['patient']['name'],
        )
    )
    tz = zone(availability_for(clinician['id']))
    local_now = datetime.now(tz)
    start = local_now.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(UTC)
    visits = list(
        db.db()
        .appointments.find(
            {
                'clinician_id': clinician['id'],
                'status': {'$in': ['booked', 'completed', 'no_show']},
                'starts_at': {'$gte': start, '$lt': start + timedelta(days=1)},
            }
        )
        .sort('starts_at', 1)
    )
    names = {p['_id']: p['name'] for p in patients}
    return {
        'timezone': str(tz),
        'needs_you': [c for c in listed if c['score'] > 0 and c['reasons']],
        'all_clear': [c for c in listed if not (c['score'] > 0 and c['reasons'])],
        'visits_today': [
            {
                **db.serialize(
                    {
                        k: v[k]
                        for k in (
                            '_id',
                            'starts_at',
                            'ends_at',
                            'mode',
                            'location',
                            'reason',
                            'status',
                            'patient_id',
                        )
                    }
                ),
                'patient_name': names.get(v['patient_id'], 'Patient'),
            }
            for v in visits
        ],
        'counts': {
            'patients': len(listed),
            'to_review': sum(1 for c in listed if c['progress']['brief_status'] == 'pending'),
            'messages': sum(1 for c in listed for r in c['reasons'] if r['kind'] == 'message'),
            'visits_today': len([v for v in visits if v['status'] == 'booked']),
        },
    }
