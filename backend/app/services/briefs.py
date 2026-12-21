"""Preparing a visit brief from what is on record, and the clinician's review of it."""

from __future__ import annotations

import httpx
from starlette.concurrency import run_in_threadpool

from ..core import audit, care_team, db, events
from ..core.config import get_settings
from ..core.errors import AppError, conflict, invalid
from ..core.people import author
from . import brief_builder, clinical, conversations, evidence

CURRENT = ('pending', 'approved', 'flagged')
VITALS_SHOWN = 60


def gather(patient_id: str) -> dict:
    """Everything a brief is built from, with the revision it was read at."""
    database, mine = db.db(), {'patient_id': patient_id}
    active = {**mine, 'status': 'active'}
    return {
        'intake': database.intakes.find_one(mine, sort=[('created_at', -1)]),
        'records': list(database.records.find(active).sort([('date', -1), ('created_at', -1)])),
        'medications': list(database.medications.find(active).sort('name', 1)),
        'allergies': list(database.allergies.find(mine).sort('substance', 1)),
        'vitals': list(database.vitals.find(mine).sort('measured_at', -1).limit(VITALS_SHOWN)),
        'revision': clinical.revision(patient_id),
    }


async def _model_evidence(records: list[dict]) -> dict:
    """Extra arguments for the builder when a model is configured; nothing otherwise."""
    settings = get_settings()
    if settings.ai_backend == 'extractive':
        return {}
    sources = [{'id': r['_id'], 'title': r['title'], 'text': r['text']} for r in records]
    try:
        quotes, latency = await evidence.organize(sources[: brief_builder.RECORD_LIMIT])
    except (ValueError, httpx.HTTPError) as exc:
        raise AppError(
            503,
            'The brief could not be prepared, because the evidence service is not responding correctly. Nothing was saved. Try again.',
            'model_unavailable',
        ) from exc
    engine = {'mode': settings.ai_backend, 'model': settings.ai_model, 'latency_ms': latency}
    return {'model_evidence': quotes, 'engine': engine}


def _save(patient: dict, content: dict, user: dict) -> dict:
    patient_id = patient['_id']
    found = len(content['flags'])
    with db.transaction() as session:
        if clinical.revision(patient_id, session=session) != content['source_revision']:
            raise conflict(
                'The record changed while the brief was being prepared. Prepare it again.', 'stale_revision'
            )
        db.db().briefs.update_many(
            {'patient_id': patient_id, 'status': {'$in': CURRENT}},
            {
                '$set': {
                    'status': 'outdated',
                    'outdated_reason': 'Replaced by a newer brief',
                    'outdated_at': db.now(),
                }
            },
            session=session,
        )
        doc = {
            '_id': db.new_id(),
            'patient_id': patient_id,
            'version': db.db().briefs.count_documents({'patient_id': patient_id}, session=session) + 1,
            'status': 'pending',
            **content,
            'created_by': author(user),
            'created_at': db.now(),
            'reviews': [],
        }
        db.db().briefs.insert_one(doc, session=session)
        audit.record(
            patient_id,
            user,
            'Brief prepared',
            f'{len(content["sources"])} sources · {found} to check',
            session=session,
            ref={'brief_id': doc['_id']},
        )
        if user['role'] == 'patient':
            events.notify(
                care_team.doctors(patient_id),
                'brief.ready',
                f"{patient['name']}'s brief is ready to review",
                f'{found} {"item" if found == 1 else "items"} to check',
                patient_id=patient_id,
                link=f'/patients/{patient_id}/brief',
                session=session,
            )
    return doc


async def prepare(patient: dict, record_ids: list[str] | None, user: dict) -> dict:
    found = await run_in_threadpool(gather, patient['_id'])
    if not (found['intake'] or found['records'] or found['medications']):
        raise invalid('Add visit details or a record first, so there is something to prepare.')
    selected = None
    if record_ids is not None:
        selected = [r['_id'] for r in found['records'] if r['_id'] in set(record_ids)]
    chosen = [r for r in found['records'] if selected is None or r['_id'] in selected]
    content = brief_builder.build(**found, selected=selected, **await _model_evidence(chosen))
    doc = await run_in_threadpool(_save, patient, content, user)
    events.changed(patient['_id'], 'brief', actor_id=user['id'])
    return doc


def _check_review(brief: dict, outcome: str, note: str, question: str, confirmed: list[str]) -> None:
    if outcome == 'flagged' and max(len(note), len(question)) < 3:
        raise invalid(
            'Describe what needs attention, or ask the patient a question.', {'note': 'Add a short note.'}
        )
    if outcome == 'approved':
        conflicts = [f['id'] for f in brief.get('flags', []) if f['kind'] == 'conflict']
        unconfirmed = [c for c in conflicts if c not in confirmed]
        if unconfirmed:
            raise AppError(
                422,
                'Confirm each conflicting item before approving, or flag the brief instead.',
                'unconfirmed_conflicts',
                {'confirmed_flags': ', '.join(unconfirmed)},
            )


def review(
    brief: dict, user: dict, *, outcome: str, note: str, question: str, confirmed: list[str], revision: int
) -> str | None:
    """Record the clinician's decision. Returns the conversation started by a question to the patient."""
    patient_id = brief['patient_id']
    if brief['status'] == 'outdated':
        raise conflict(
            'This brief is out of date. Prepare a new one to review the latest information.', 'brief_outdated'
        )
    _check_review(brief, outcome, note, question, confirmed)
    entry = {
        'outcome': outcome,
        'note': note,
        'confirmed_flags': confirmed,
        'reviewer': author(user),
        'at': db.now(),
    }
    conversation_id = None
    with db.transaction() as session:
        # Any change to the record retires its briefs, so the status alone says whether this one still holds.
        saved = db.db().briefs.update_one(
            {'_id': brief['_id'], 'status': {'$in': CURRENT}, 'source_revision': revision},
            {
                '$set': {'status': outcome, 'reviewed_by': entry['reviewer'], 'reviewed_at': entry['at']},
                '$push': {'reviews': entry},
            },
            session=session,
        )
        if not saved.matched_count or clinical.revision(patient_id, session=session) != revision:
            raise conflict(
                'The record changed after this brief was prepared. Prepare a new one.', 'stale_revision'
            )
        audit.record(  # without the note: patients can read this log
            patient_id,
            user,
            'Brief approved' if outcome == 'approved' else 'Brief flagged',
            f'Version {brief.get("version", 1)}',
            session=session,
            ref={'brief_id': brief['_id']},
        )
        if question:
            conversation_id = conversations.start(
                patient_id,
                user,
                'Question about your visit',
                question,
                brief_id=brief['_id'],
                session=session,
            )
    events.changed(patient_id, 'brief', 'conversations', actor_id=user['id'])
    return conversation_id
