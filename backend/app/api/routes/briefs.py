"""Visit briefs: prepare, read, review."""

from __future__ import annotations

from typing import Literal

import httpx
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from ...core import audit, db, events, visibility
from ...core.config import get_settings
from ...core.errors import AppError, conflict, forbidden, invalid, not_found
from ...core.ratelimit import hit
from ...services import briefs as builder
from ...services import clinical
from ...services.evidence import organize
from ..deps import current_user, ensure_access, patient_or_404

router = APIRouter(tags=['briefs'])


class Prepare(BaseModel):
    record_ids: list[str] | None = Field(default=None, max_length=50)


class ReviewIn(BaseModel):
    outcome: Literal['approved', 'flagged']
    note: str = Field(default='', max_length=4000)
    source_revision: int
    confirmed_flags: list[str] = Field(default_factory=list, max_length=100)
    ask_patient: str = Field(default='', max_length=2000)


def brief_summary(row: dict) -> dict:
    return db.serialize(
        {
            k: row.get(k)
            for k in (
                '_id',
                'status',
                'created_at',
                'created_by',
                'source_revision',
                'outdated_reason',
                'reviewed_at',
                'reviewed_by',
                'version',
            )
        }
    )


@router.get('/patients/{patient_id}/brief')
def latest_brief(patient_id: str, user=Depends(current_user)):
    ensure_access(user, patient_id)
    rows = list(db.db().briefs.find({'patient_id': patient_id}).sort('created_at', -1).limit(15))
    current = rows[0] if rows else None
    return {
        'brief': db.serialize(visibility.brief(current, user)) if current else None,
        'history': [brief_summary(r) for r in rows[1:]],
        'source_revision': clinical.revision(patient_id),
    }


@router.get('/briefs/{brief_id}')
def get_brief(brief_id: str, user=Depends(current_user)):
    row = db.db().briefs.find_one({'_id': brief_id})
    if not row:
        raise not_found('That brief')
    ensure_access(user, row['patient_id'])
    return db.serialize(visibility.brief(row, user))


@router.post('/patients/{patient_id}/brief', status_code=201)
async def prepare_brief(patient_id: str, body: Prepare | None = None, user=Depends(current_user)):
    ensure_access(user, patient_id)
    hit('brief', user['id'], 30, 3600)
    from starlette.concurrency import run_in_threadpool

    def gather():
        patient = patient_or_404(patient_id)
        intake = db.db().intakes.find_one({'patient_id': patient_id}, sort=[('created_at', -1)])
        records = list(
            db.db()
            .records.find({'patient_id': patient_id, 'status': 'active'})
            .sort([('date', -1), ('created_at', -1)])
        )
        meds = list(db.db().medications.find({'patient_id': patient_id, 'status': 'active'}).sort('name', 1))
        allergies = list(db.db().allergies.find({'patient_id': patient_id}).sort('substance', 1))
        vitals = list(db.db().vitals.find({'patient_id': patient_id}).sort('measured_at', -1).limit(60))
        return patient, intake, records, meds, allergies, vitals, clinical.revision(patient_id)

    patient, intake, records, meds, allergies, vitals, revision = await run_in_threadpool(gather)
    if not intake and not records and not meds:
        raise invalid('Add visit details or a record first, so there is something to prepare.')
    selected = None
    if body and body.record_ids is not None:
        valid = {r['_id'] for r in records}
        selected = [rid for rid in body.record_ids if rid in valid]

    settings = get_settings()
    engine = {'mode': 'extractive', 'model': None, 'latency_ms': 0}
    model_evidence = None
    if settings.ai_backend != 'extractive':
        chosen = [r for r in records if selected is None or r['_id'] in selected][: builder.RECORD_LIMIT]
        try:
            model_evidence, _, latency = await organize(
                [{'id': r['_id'], 'title': r['title'], 'text': r['text']} for r in chosen]
            )
        except (ValueError, httpx.HTTPError) as exc:
            raise AppError(
                503,
                'The evidence model is not responding or returned text that is not in the records. Nothing was saved. Try again.',
                'model_unavailable',
            ) from exc
        engine = {'mode': settings.ai_backend, 'model': settings.ai_model, 'latency_ms': latency}

    content = builder.build(
        patient,
        intake,
        records,
        meds,
        allergies,
        vitals,
        revision,
        selected=selected,
        model_evidence=model_evidence,
        engine=engine,
    )

    def save():
        with db.transaction() as session:
            if clinical.revision(patient_id, session=session) != revision:
                raise conflict(
                    'The record changed while the brief was being prepared. Prepare it again.',
                    'stale_revision',
                )
            db.db().briefs.update_many(
                {'patient_id': patient_id, 'status': {'$in': ['pending', 'approved', 'flagged']}},
                {
                    '$set': {
                        'status': 'outdated',
                        'outdated_reason': 'Replaced by a newer brief',
                        'outdated_at': db.now(),
                    }
                },
                session=session,
            )
            version = db.db().briefs.count_documents({'patient_id': patient_id}, session=session) + 1
            doc = {
                '_id': db.new_id(),
                'patient_id': patient_id,
                'version': version,
                'status': 'pending',
                **content,
                'created_by': {'id': user['id'], 'name': user['name'], 'role': user['role']},
                'created_at': db.now(),
                'reviews': [],
            }
            db.db().briefs.insert_one(doc, session=session)
            audit.record(
                patient_id,
                user,
                'Brief prepared',
                f'{len(content["sources"])} sources · {len(content["flags"])} to check',
                session=session,
                ref={'brief_id': doc['_id']},
            )
            if user['role'] == 'patient':
                events.notify(
                    events.care_team(patient_id),
                    'brief.ready',
                    f"{patient['name']}'s brief is ready to review",
                    f'{len(content["flags"])} item{"s" if len(content["flags"]) != 1 else ""} to check',
                    patient_id=patient_id,
                    link=f'/patients/{patient_id}/brief',
                    session=session,
                )
            return doc

    doc = await run_in_threadpool(save)
    events.changed(patient_id, 'brief', actor_id=user['id'])
    return db.serialize(doc)


@router.post('/briefs/{brief_id}/review')
def review_brief(brief_id: str, body: ReviewIn, user=Depends(current_user)):
    if user['role'] != 'clinician':
        raise forbidden('Only clinicians can review a brief.')
    row = db.db().briefs.find_one({'_id': brief_id})
    if not row:
        raise not_found('That brief')
    ensure_access(user, row['patient_id'])
    if row['status'] == 'outdated':
        raise conflict(
            'This brief is out of date. Prepare a new one to review the latest information.', 'brief_outdated'
        )
    if (
        body.source_revision != row['source_revision']
        or clinical.revision(row['patient_id']) != row['source_revision']
    ):
        raise conflict(
            'The record changed after this brief was prepared. Prepare a new one.', 'stale_revision'
        )
    if body.outcome == 'approved':
        open_conflicts = [
            f['id']
            for f in row.get('flags', [])
            if f['kind'] == 'conflict' and f['id'] not in body.confirmed_flags
        ]
        if open_conflicts:
            raise AppError(
                422,
                'Confirm each conflicting item before approving, or flag the brief instead.',
                'unconfirmed_conflicts',
                {'confirmed_flags': ', '.join(open_conflicts)},
            )
    if body.outcome == 'flagged' and len(body.note.strip()) < 3 and len(body.ask_patient.strip()) < 3:
        raise invalid(
            'Say what needs attention, or ask the patient a question.', {'note': 'Add a short note.'}
        )
    reviewer = {'id': user['id'], 'name': user['name'], 'role': user['role']}
    review = {
        'outcome': body.outcome,
        'note': body.note.strip(),
        'confirmed_flags': body.confirmed_flags,
        'reviewer': reviewer,
        'at': db.now(),
    }
    patient_id = row['patient_id']
    with db.transaction() as session:
        db.db().briefs.update_one(
            {'_id': brief_id},
            {
                '$set': {'status': body.outcome, 'reviewed_by': reviewer, 'reviewed_at': db.now()},
                '$push': {'reviews': review},
            },
            session=session,
        )
        audit.record(
            patient_id,
            user,
            'Brief approved' if body.outcome == 'approved' else 'Brief flagged',
            f'Version {row.get("version", 1)}',
            session=session,
            ref={'brief_id': brief_id},
        )  # the note stays out of the log, which patients can read
        conversation_id = None
        if body.ask_patient.strip():
            from ...services.conversations import start

            conversation_id = start(
                patient_id,
                user,
                'Question about your visit',
                body.ask_patient.strip(),
                brief_id=brief_id,
                session=session,
            )
    events.changed(patient_id, 'brief', 'conversations', actor_id=user['id'])
    return {'ok': True, 'status': body.outcome, 'conversation_id': conversation_id}
