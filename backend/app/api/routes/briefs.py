"""Visit briefs: prepare, read, review."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from ...core import db, visibility
from ...core.errors import forbidden, not_found
from ...core.ratelimit import hit
from ...services import briefs, clinical
from ..access import ensure_access, patient_or_404
from ..deps import current_user

router = APIRouter(tags=['briefs'])


class Prepare(BaseModel):
    record_ids: list[str] | None = Field(default=None, max_length=50)


class ReviewIn(BaseModel):
    outcome: Literal['approved', 'flagged']
    note: str = Field(default='', max_length=4000)
    source_revision: int
    confirmed_flags: list[str] = Field(default_factory=list, max_length=100)
    ask_patient: str = Field(default='', max_length=2000)


SUMMARY = (
    '_id',
    'version',
    'status',
    'created_at',
    'created_by',
    'reviewed_at',
    'reviewed_by',
    'source_revision',
    'outdated_reason',
)


def brief_summary(row: dict) -> dict:
    return db.serialize({key: row.get(key) for key in SUMMARY})


@router.get('/patients/{patient_id}/brief', summary='The latest brief')
def latest_brief(patient_id: str, user=Depends(current_user)):
    ensure_access(user, patient_id)
    rows = list(db.db().briefs.find({'patient_id': patient_id}).sort('created_at', -1).limit(15))
    current = rows[0] if rows else None
    return {
        'brief': db.serialize(visibility.brief(current, user)) if current else None,
        'history': [brief_summary(r) for r in rows[1:]],
        'source_revision': clinical.revision(patient_id),
    }


@router.get('/briefs/{brief_id}', summary='One brief, with its sources')
def get_brief(brief_id: str, user=Depends(current_user)):
    row = db.db().briefs.find_one({'_id': brief_id})
    if not row:
        raise not_found('That brief')
    ensure_access(user, row['patient_id'])
    return db.serialize(visibility.brief(row, user))


@router.post('/patients/{patient_id}/brief', summary='Prepare a new brief', status_code=201)
async def prepare_brief(patient_id: str, body: Prepare | None = None, user=Depends(current_user)):
    patient = await run_in_threadpool(_allowed_to_prepare, patient_id, user)
    return db.serialize(await briefs.prepare(patient, body.record_ids if body else None, user))


def _allowed_to_prepare(patient_id: str, user: dict) -> dict:
    ensure_access(user, patient_id)
    hit('brief', user['id'])
    return patient_or_404(patient_id)


@router.post('/briefs/{brief_id}/review', summary='Approve or flag a brief')
def review_brief(brief_id: str, body: ReviewIn, user=Depends(current_user)):
    if user['role'] != 'clinician':
        raise forbidden('Only clinicians can review a brief.')
    row = db.db().briefs.find_one({'_id': brief_id})
    if not row:
        raise not_found('That brief')
    ensure_access(user, row['patient_id'])
    conversation_id = briefs.review(
        row,
        user,
        outcome=body.outcome,
        note=body.note.strip(),
        question=body.ask_patient.strip(),
        confirmed=body.confirmed_flags,
        revision=body.source_revision,
    )
    return {'ok': True, 'status': body.outcome, 'conversation_id': conversation_id}
