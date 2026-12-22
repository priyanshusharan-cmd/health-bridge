"""Care lists, the clinician's Today queue, patient overview, activity, export and search."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends

from ...core import audit, care_team, db, events, visibility
from ...core.errors import AppError, conflict, not_found
from ...services import clinical, directory, triage
from ..access import ensure_access, log_view, patient_or_404
from ..deps import clinician, current_user, patient

router = APIRouter(tags=['patients'])


@router.get('/today', summary='The doctor’s day: queue, patients who need something, bookings')
def today(user=Depends(clinician)):
    return triage.today(user)


@router.get('/patients', summary='Patients on the doctor’s care list')
def care_list(user=Depends(clinician)):
    patients = list(db.db().users.find({'_id': {'$in': care_team.patients(user)}}).sort('name', 1))
    return triage.cards(patients, user['id'])


@router.get('/patients/{patient_id}/overview', summary='A patient’s summary and visit progress')
def overview(patient_id: str, user=Depends(current_user)):
    ensure_access(user, patient_id)
    patient = patient_or_404(patient_id)
    database = db.db()
    card = triage.cards([patient], user['id'] if user['role'] == 'clinician' else None)[0]
    team_ids = care_team.doctors(patient_id)
    online = events.online(team_ids + [patient_id])
    team = [
        {
            'id': u['_id'],
            'name': u['name'],
            'initials': u.get('initials', ''),
            'specialty': u.get('specialty', ''),
            'online': online.get(u['_id'], False),
        }
        for u in database.users.find({'_id': {'$in': team_ids}})
    ]
    tasks = list(
        database.care_tasks.find({'patient_id': patient_id, 'status': 'open'})
        .sort([('due_date', 1), ('created_at', -1)])
        .limit(5)
    )
    vitals = {}
    for v in database.vitals.find({'patient_id': patient_id}).sort('measured_at', -1).limit(200):
        vitals.setdefault(v['type'], v)
    unread = 0
    for c in database.conversations.find({'patient_id': patient_id, 'status': 'open'}, {'reads': 1}):
        seen = (c.get('reads') or {}).get(user['id'])
        q = {'conversation_id': c['_id'], 'author.id': {'$ne': user['id']}}
        if seen:
            q['created_at'] = {'$gt': seen}
        unread += database.messages.count_documents(q)
    return {
        'patient': {
            **db.serialize(
                {
                    k: patient.get(k)
                    for k in ('_id', 'name', 'initials', 'date_of_birth', 'sex', 'phone', 'language')
                }
            ),
            'email': directory.address(patient),
            'age': clinical.age(patient.get('date_of_birth')),
            'online': online.get(patient_id, False),
        },
        'card': card,
        'care_team': team,
        'open_tasks': db.serialize(tasks),
        'open_task_count': database.care_tasks.count_documents({'patient_id': patient_id, 'status': 'open'}),
        'latest_vitals': db.serialize(list(vitals.values())),
        'counts': {
            'records': database.records.count_documents({'patient_id': patient_id, 'status': 'active'}),
            'medications': database.medications.count_documents(
                {'patient_id': patient_id, 'status': 'active'}
            ),
            'allergies': database.allergies.count_documents({'patient_id': patient_id}),
            'unread_messages': unread,
        },
    }


@router.get('/patients/{patient_id}/activity', summary='What happened on this record')
def activity(patient_id: str, limit: int = 60, before: datetime | None = None, user=Depends(current_user)):
    ensure_access(user, patient_id)
    query: dict = {'patient_id': patient_id}
    if before:
        query['created_at'] = {'$lt': before}
    rows = list(db.db().audit.find(query).sort('created_at', -1).limit(max(1, min(limit, 200))))
    return db.serialize(rows)


@router.get('/patients/{patient_id}/access-log')
def access_log(patient_id: str, user=Depends(current_user)):
    """Who at the clinic opened this patient's information. Patients can see this for themselves."""
    ensure_access(user, patient_id)
    return db.serialize(list(db.db().access_log.find({'patient_id': patient_id}).sort('at', -1).limit(100)))


@router.delete('/patients/{patient_id}/care-team/{clinician_id}')
def remove_doctor(patient_id: str, clinician_id: str, user=Depends(patient)):
    """A patient ends a doctor's access to their record. Notes the doctor has signed stay with the clinic."""
    ensure_access(user, patient_id)
    if user['is_demo']:
        raise AppError(403, 'Demo accounts are shared, so the care team cannot be changed.', 'demo_locked')
    doctor = db.db().users.find_one({'_id': clinician_id}, {'name': 1})
    if not doctor or not care_team.has(clinician_id, patient_id):
        raise not_found('That doctor')
    between = {'patient_id': patient_id, 'clinician_id': clinician_id}
    if db.db().encounters.find_one({**between, 'open': True}, {'_id': 1}):
        raise conflict(f'Your visit with {doctor["name"]} is not finished yet.')
    if db.db().appointments.find_one(
        {**between, 'status': 'booked', 'ends_at': {'$gt': db.now()}}, {'_id': 1}
    ):
        raise conflict(f'Cancel your booked visit with {doctor["name"]} first.')
    events.changed(patient_id, 'overview', actor_id=user['id'])  # while the doctor still hears it
    care_team.leave(clinician_id, patient_id)
    audit.record(patient_id, user, 'Doctor removed from care team', doctor['name'])
    return {'ok': True}


@router.get('/patients/{patient_id}/export', summary='Download the whole record')
def export(patient_id: str, user=Depends(current_user)):
    ensure_access(user, patient_id)
    log_view(user, patient_id, 'export')
    patient = patient_or_404(patient_id)
    database = db.db()
    shown = dict.fromkeys(
        (
            'name',
            'email',
            'contact_email',
            'phone',
            'date_of_birth',
            'sex',
            'language',
            'address',
            'emergency_contact',
            'created_at',
        ),
        1,
    )  # listed, so a new private field never leaks
    instructions_q = (
        {'patient_id': patient_id}
        if user['role'] == 'clinician'
        else {'patient_id': patient_id, 'status': {'$ne': 'draft'}}
    )
    conversations = list(database.conversations.find({'patient_id': patient_id}, {'reads': 0}))
    for c in conversations:
        c['messages'] = list(
            database.messages.find(
                {'conversation_id': c['_id']}, {'conversation_id': 0, 'patient_id': 0}
            ).sort('created_at', 1)
        )
    return db.serialize(
        {
            'exported_at': db.now(),
            'notice': 'Exported from HealthBridge. Patient-reported items, document text and clinician-authored instructions are labelled with their source.',
            'patient': database.users.find_one({'_id': patient_id}, shown),
            'visit_details': list(database.intakes.find({'patient_id': patient_id}).sort('created_at', -1)),
            'medications': list(database.medications.find({'patient_id': patient_id})),
            'allergies': list(database.allergies.find({'patient_id': patient_id})),
            'readings': list(database.vitals.find({'patient_id': patient_id}).sort('measured_at', -1)),
            'records': list(
                database.records.find(
                    {'patient_id': patient_id, 'status': 'active'}, {'file_id': 0, 'sha256': 0}
                )
            ),
            'briefs': [
                visibility.brief(b, user)
                for b in database.briefs.find({'patient_id': patient_id}).sort('created_at', -1).limit(5)
            ],
            'instructions': [
                visibility.instruction(i, user)
                for i in database.instructions.find(instructions_q).sort('created_at', -1)
            ],
            'visits': [
                visibility.encounter(e, user)
                for e in database.encounters.find(
                    {'patient_id': patient_id, 'status': 'completed'}, {'open': 0}
                ).sort('arrived_at', -1)
            ],
            'invoices': list(
                database.invoices.find({'patient_id': patient_id}, {'payments.key': 0}).sort('created_at', -1)
            ),
            'care_tasks': list(database.care_tasks.find({'patient_id': patient_id})),
            'appointments': list(
                database.appointments.find({'patient_id': patient_id}).sort('starts_at', -1)
            ),
            'conversations': conversations,
            'name': patient['name'],
        }
    )


@router.get('/search', summary='Search patients, records and messages')
def search(q: str, user=Depends(current_user)):
    term = q.strip()[:80]
    if len(term) < 2:
        return {'patients': [], 'records': [], 'messages': []}
    pattern = db.containing(term)
    database = db.db()
    patient_ids = [user['id']] if user['role'] == 'patient' else care_team.patients(user)
    names = {u['_id']: u['name'] for u in database.users.find({'_id': {'$in': patient_ids}}, {'name': 1})}
    patients = []
    if user['role'] == 'clinician':
        patients = [
            {
                'id': u['_id'],
                'name': u['name'],
                'initials': u.get('initials', ''),
                'email': directory.address(u),
            }
            for u in database.users.find(
                {
                    '_id': {'$in': patient_ids},
                    '$or': [{'name': pattern}, {'email': pattern}, {'contact_email': pattern}],
                }
            ).limit(8)
        ]
    records = []
    for r in database.records.find(
        {
            'patient_id': {'$in': patient_ids},
            'status': 'active',
            '$or': [{'title': pattern}, {'provider': pattern}, {'kind': pattern}, {'text': pattern}],
        },
        {'title': 1, 'kind': 1, 'date': 1, 'patient_id': 1, 'text': 1},
    ).limit(10):
        text = r.get('text') or ''
        at = text.lower().find(term.lower())
        snippet = text[max(0, at - 60) : at + 100].replace('\n', ' ').strip() if at >= 0 else ''
        records.append(
            {
                'id': r['_id'],
                'title': r['title'],
                'kind': r.get('kind'),
                'date': r.get('date'),
                'patient_id': r['patient_id'],
                'patient_name': names.get(r['patient_id']),
                'snippet': snippet,
            }
        )
    messages = []
    for m in (
        database.messages.find({'patient_id': {'$in': patient_ids}, 'text': pattern})
        .sort('created_at', -1)
        .limit(8)
    ):
        messages.append(
            {
                'id': m['_id'],
                'conversation_id': m['conversation_id'],
                'text': m['text'][:160],
                'author': m['author']['name'],
                'patient_id': m['patient_id'],
                'patient_name': names.get(m['patient_id']),
                'created_at': db.serialize(m['created_at']),
            }
        )
    return {'patients': patients, 'records': records, 'messages': messages}
