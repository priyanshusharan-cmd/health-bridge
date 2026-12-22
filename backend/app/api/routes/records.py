"""Records: upload, list, read, download, correct, remove."""

from __future__ import annotations

import re
from datetime import date as Date
from datetime import timedelta
from urllib.parse import quote

from fastapi import APIRouter, Depends, Form, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from ...core import audit, db, events
from ...core.config import get_settings
from ...core.errors import conflict, forbidden, invalid, not_found
from ...core.people import author
from ...core.ratelimit import hit
from ...services import clinical, uploads
from ..access import ensure_access
from ..deps import current_user

router = APIRouter(tags=['records'])

KINDS = [
    'Visit note',
    'Lab report',
    'Imaging',
    'Prescription',
    'Discharge summary',
    'Referral',
    'Vaccination',
    'Other',
]
LIST_FIELDS = {
    'title': 1,
    'kind': 1,
    'date': 1,
    'provider': 1,
    'media_type': 1,
    'size': 1,
    'method': 1,
    'created_at': 1,
    'uploaded_by': 1,
    'version': 1,
    'patient_id': 1,
}


class RecordUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=120)
    kind: str | None = None
    date: Date | None = None
    provider: str | None = Field(default=None, max_length=160)
    reason: str = Field(default='', max_length=300)


class TextCorrection(BaseModel):
    text: str = Field(min_length=10, max_length=120_000)
    reason: str = Field(min_length=3, max_length=300)
    expected_version: int


class RecordRemove(BaseModel):
    reason: str = Field(default='', max_length=300)


def disposition(name: str, download: bool) -> str:
    """Headers are ASCII, titles are not: send a plain fallback and the real name in UTF-8."""
    plain = re.sub(r'[^A-Za-z0-9._ -]', '', name).strip()[:100] or 'record'
    return f'{"attachment" if download else "inline"}; filename="{plain}"; filename*=UTF-8\'\'{quote(name, safe="")}'


def record_or_404(record_id: str, user: dict) -> dict:
    row = db.db().records.find_one({'_id': record_id, 'status': 'active'})
    if not row:
        raise not_found('That record')
    ensure_access(user, row['patient_id'])
    return row


@router.get('/patients/{patient_id}/records')
def list_records(patient_id: str, q: str = '', kind: str = '', user=Depends(current_user)):
    ensure_access(user, patient_id)
    query: dict = {'patient_id': patient_id, 'status': 'active'}
    if kind:
        query['kind'] = kind
    if q.strip():
        term = db.containing(q.strip()[:80])
        query['$or'] = [{'title': term}, {'provider': term}, {'text': term}]
    rows = list(db.db().records.find(query, LIST_FIELDS).sort([('date', -1), ('created_at', -1)]).limit(500))
    rows.sort(key=lambda r: r.get('date') or db.serialize(r['created_at'])[:10], reverse=True)
    active_jobs = (
        db.db()
        .upload_jobs.find(
            {
                'patient_id': patient_id,
                '$or': [
                    {'state': {'$in': ['queued', 'processing']}},
                    {
                        'state': 'failed',
                        'updated_at': {'$gt': db.now() - timedelta(days=1)},
                        'dismissed': {'$ne': True},
                    },
                ],
            }
        )
        .sort('created_at', -1)
    )
    return {
        'records': db.serialize(rows),
        'uploads': [uploads.public_job(j) for j in active_jobs],
        'kinds': KINDS,
    }


@router.post('/patients/{patient_id}/records', status_code=202)
async def upload_record(
    patient_id: str,
    file: UploadFile,
    title: str = Form(''),
    # The phone app sends the name here, because it can only send an encoded one with the file itself.
    filename: str = Form('', max_length=300),
    idempotency_key: str | None = Form(None),
    ocr_lang: str | None = Form(None),
    user=Depends(current_user),
):
    ensure_access(user, patient_id)
    hit('upload', user['id'])
    limit = get_settings().upload_max_bytes
    data = await file.read(limit + 1)
    return await run_in_threadpool(
        uploads.create_job,
        patient_id,
        user,
        filename or file.filename or 'document',
        data,
        title=title,
        idempotency_key=idempotency_key,
        ocr_lang=ocr_lang,
    )


@router.get('/upload-jobs/{job_id}', summary='Progress of reading an uploaded file')
def upload_status(job_id: str, user=Depends(current_user)):
    job = db.db().upload_jobs.find_one({'_id': job_id})
    if not job:
        raise not_found('That upload')
    ensure_access(user, job['patient_id'])
    return uploads.public_job(job)


@router.post('/upload-jobs/{job_id}/dismiss', summary='Clear a failed upload')
def dismiss_upload(job_id: str, user=Depends(current_user)):
    job = db.db().upload_jobs.find_one({'_id': job_id})
    if not job:
        raise not_found('That upload')
    ensure_access(user, job['patient_id'])
    db.db().upload_jobs.update_one({'_id': job_id}, {'$set': {'dismissed': True}})
    return {'ok': True}


@router.get('/records/{record_id}')
def read_record(record_id: str, user=Depends(current_user)):
    row = record_or_404(record_id, user)
    versions = list(db.db().record_versions.find({'record_id': record_id}).sort('version', -1))
    row.pop('sha256', None)
    return db.serialize({**row, 'file_id': None, 'has_file': bool(row.get('file_id')), 'versions': versions})


@router.get('/records/{record_id}/file', summary='The original file, or its text')
def download_record(record_id: str, download: bool = False, user=Depends(current_user)):
    row = record_or_404(record_id, user)
    if not row.get('file_id'):
        data = (row.get('text') or '').encode()
        return StreamingResponse(
            iter([data]),
            media_type='text/plain; charset=utf-8',
            headers={'Content-Disposition': disposition(f'{row["title"][:60]}.txt', download)},
        )
    stream = db.files().open_download_stream(row['file_id'])
    return StreamingResponse(
        stream,
        media_type=row.get('media_type') or 'application/octet-stream',
        headers={
            'Content-Disposition': disposition(row.get('filename') or 'record', download),
            'Content-Length': str(stream.length),
        },
    )


@router.patch('/records/{record_id}', summary='Correct a record’s details')
def update_record(record_id: str, body: RecordUpdate, user=Depends(current_user)):
    row = record_or_404(record_id, user)
    changes = body.model_dump(exclude_unset=True, exclude={'reason'})
    if 'kind' in changes and changes['kind'] not in KINDS:
        raise invalid('Choose one of the record types.', {'kind': 'Unknown type.'})
    if 'date' in changes:
        changes['date'] = changes['date'].isoformat() if changes['date'] else None
    changes = {k: v for k, v in changes.items() if row.get(k) != v}
    if not changes:
        return db.serialize({'_id': record_id, 'version': row['version']})
    if user['role'] == 'clinician' and len(body.reason.strip()) < 3:
        raise invalid('Enter a reason for this change.', {'reason': 'Add a short reason.'})
    version = row['version'] + 1
    with db.transaction() as session:
        db.db().record_versions.insert_one(
            {
                '_id': db.new_id(),
                'record_id': record_id,
                'version': version,
                'previous': {k: row.get(k) for k in changes},
                'changes': changes,
                'reason': body.reason.strip(),
                'author': author(user),
                'created_at': db.now(),
            },
            session=session,
        )
        db.db().records.update_one(
            {'_id': record_id},
            {'$set': {**changes, 'version': version, 'updated_at': db.now()}},
            session=session,
        )
        if {'date', 'kind'} & changes.keys():
            clinical.mark_outdated(
                row['patient_id'], f'Record details changed: {row["title"]}', session=session
            )
        audit.record(
            row['patient_id'],
            user,
            'Record details corrected',
            f'{row["title"]}: ' + ', '.join(changes),
            session=session,
            ref={'record_id': record_id},
        )
    events.changed(row['patient_id'], 'records', 'brief', actor_id=user['id'])
    return db.serialize({'_id': record_id, 'version': version})


@router.post('/records/{record_id}/text', summary='Correct the text that was read')
def correct_text(record_id: str, body: TextCorrection, user=Depends(current_user)):
    if user['role'] != 'clinician':
        raise forbidden('Only clinicians can correct extracted text.')
    row = record_or_404(record_id, user)
    if body.expected_version != row['version']:
        raise conflict(
            'This record was changed while you were editing. Reload to see the latest version.',
            'stale_version',
        )
    version = row['version'] + 1
    with db.transaction() as session:
        db.db().record_versions.insert_one(
            {
                '_id': db.new_id(),
                'record_id': record_id,
                'version': version,
                'previous': {'text': row['text']},
                'changes': {'text': '(text corrected)'},
                'reason': body.reason.strip(),
                'author': author(user),
                'created_at': db.now(),
            },
            session=session,
        )
        db.db().records.update_one(
            {'_id': record_id},
            {'$set': {'text': body.text, 'version': version, 'text_corrected': True, 'updated_at': db.now()}},
            session=session,
        )
        clinical.mark_outdated(row['patient_id'], f'Text corrected: {row["title"]}', session=session)
        audit.record(
            row['patient_id'],
            user,
            'Record text corrected',
            f'{row["title"]} — {body.reason.strip()}',
            session=session,
            ref={'record_id': record_id},
        )
    events.changed(row['patient_id'], 'records', 'brief', actor_id=user['id'])
    return {'id': record_id, 'version': version}


@router.post('/records/{record_id}/remove')
def remove_record(record_id: str, body: RecordRemove, user=Depends(current_user)):
    row = record_or_404(record_id, user)
    with db.transaction() as session:
        db.db().records.update_one(
            {'_id': record_id},
            {
                '$set': {
                    'status': 'removed',
                    'removed': {'by': user['id'], 'reason': body.reason.strip(), 'at': db.now()},
                }
            },
            session=session,
        )
        clinical.mark_outdated(row['patient_id'], f'Record removed: {row["title"]}', session=session)
        audit.record(
            row['patient_id'],
            user,
            'Record removed',
            row['title'] + (f' — {body.reason.strip()}' if body.reason.strip() else ''),
            session=session,
            ref={'record_id': record_id},
        )
    events.changed(row['patient_id'], 'records', 'brief', actor_id=user['id'])
    return {'ok': True}
