"""Record uploads: store the original in GridFS, extract text in a background job, create the record."""

from __future__ import annotations

import hashlib
import json
import logging
import os
import subprocess
import sys
from datetime import timedelta
from pathlib import Path

from ..core import audit, care_team, db, events
from ..core.config import get_settings
from ..core.errors import AppError, conflict, invalid
from . import clinical, jobs
from .extraction import metadata

log = logging.getLogger('healthbridge.uploads')

MEDIA = {
    'pdf': 'application/pdf',
    'png': 'image/png',
    'jpg': 'image/jpeg',
    'jpeg': 'image/jpeg',
    'txt': 'text/plain',
}
MAX_TEXT = 120_000
STALE_MINUTES = 5  # a worker that has held a document this long has died


def sniff(data: bytes, filename: str) -> str:
    suffix = filename.lower().rsplit('.', 1)[-1] if '.' in filename else ''
    if suffix not in MEDIA:
        raise invalid('Upload a PDF, a photo (PNG or JPG) or a text file.')
    signatures = {
        'pdf': data.startswith(b'%PDF'),
        'png': data.startswith(b'\x89PNG'),
        'jpg': data.startswith(b'\xff\xd8'),
        'jpeg': data.startswith(b'\xff\xd8'),
        'txt': True,
    }
    if not signatures[suffix]:
        raise invalid('The file’s contents do not match its type. Export it again and retry.')
    return MEDIA[suffix]


def read_isolated(data: bytes, filename: str, lang: str | None) -> tuple[str, str, dict]:
    """Extract text in a separate, limited process. Raises ValueError with a message for the person uploading."""
    env = {
        k: os.environ[k]
        for k in ('PATH', 'LANG', 'LC_ALL', 'HOME', 'TMPDIR', 'TESSDATA_PREFIX')
        if k in os.environ
    }
    head = json.dumps({'filename': filename, 'lang': lang}).encode() + b'\n'
    try:
        done = subprocess.run(
            [sys.executable, '-m', 'app.services.extract_worker'],
            input=head + data,
            capture_output=True,
            timeout=160,
            cwd=Path(__file__).resolve().parents[2],
            env=env,
            check=False,
        )
        out = json.loads(done.stdout) if done.returncode == 0 else {}
    except (subprocess.TimeoutExpired, json.JSONDecodeError):
        out = {}
    if 'refused' in out:
        raise ValueError(out['refused'])
    if not out:
        log.warning('extraction process failed')
        raise ValueError('We could not read this file. Try a clearer scan or a PDF export.')
    return out['text'], out['media'], out['meta']


def public_job(job: dict) -> dict:
    keys = (
        '_id',
        'patient_id',
        'filename',
        'size',
        'state',
        'progress',
        'error',
        'record_id',
        'created_at',
        'updated_at',
    )
    return db.serialize({k: job.get(k) for k in keys})


def create_job(
    patient_id: str,
    user: dict,
    filename: str,
    data: bytes,
    *,
    title: str = '',
    idempotency_key: str | None = None,
    ocr_lang: str | None = None,
) -> dict:
    settings = get_settings()
    if not data:
        raise invalid('That file is empty.')
    if len(data) > settings.upload_max_bytes:
        raise AppError(
            413, f'Files can be up to {settings.upload_max_bytes // (1024 * 1024)} MB.', 'too_large'
        )
    filename = Path(filename or 'document').name[:160]
    media_type = sniff(data, filename)
    if idempotency_key:
        existing = db.db().upload_jobs.find_one(
            {'patient_id': patient_id, 'idempotency_key': idempotency_key}
        )
        if existing:
            return public_job(existing)
    digest = hashlib.sha256(data).hexdigest()
    duplicate = db.db().records.find_one(
        {'patient_id': patient_id, 'sha256': digest, 'status': 'active'}, {'title': 1}
    )
    if duplicate:
        raise conflict(f'This file is already in the records as “{duplicate["title"]}”.', 'duplicate_record')
    file_id = db.files().upload_from_stream(
        filename, data, metadata={'patient_id': patient_id, 'sha256': digest, 'content_type': media_type}
    )
    job = {
        '_id': db.new_id(),
        'patient_id': patient_id,
        'user_id': user['id'],
        'user_name': user['name'],
        'user_role': user['role'],
        'filename': filename,
        'title': title.strip()[:120],
        'size': len(data),
        'sha256': digest,
        'media_type': media_type,
        'file_id': file_id,
        'ocr_lang': ocr_lang,
        'idempotency_key': idempotency_key,
        'state': 'queued',
        'progress': 5,
        'error': None,
        'record_id': None,
        'created_at': db.now(),
        'updated_at': db.now(),
    }
    db.db().upload_jobs.insert_one(job)
    events.changed(patient_id, 'uploads', actor_id=user['id'])
    jobs.enqueue('extract_upload', {'job_id': job['_id']})
    return public_job(db.db().upload_jobs.find_one({'_id': job['_id']}))


def _progress(job: dict, **values) -> None:
    db.db().upload_jobs.update_one({'_id': job['_id']}, {'$set': {**values, 'updated_at': db.now()}})
    events.publish(
        [job['user_id']],
        'upload.progress',
        {
            'job_id': job['_id'],
            'patient_id': job['patient_id'],
            **{k: v for k, v in values.items() if k in ('state', 'progress', 'error', 'record_id')},
        },
    )


@jobs.handler('extract_upload')
def extract(payload: dict) -> None:
    stale = db.now() - timedelta(minutes=STALE_MINUTES)
    job = db.db().upload_jobs.find_one_and_update(
        {
            '_id': payload['job_id'],
            '$or': [{'state': 'queued'}, {'state': 'processing', 'claimed_at': {'$lt': stale}}],
        },
        {'$set': {'state': 'processing', 'claimed_at': db.now()}},
    )
    if not job:
        return  # finished, failed, or another worker holds it
    _progress(job, state='processing', progress=20)
    data = db.files().open_download_stream(job['file_id']).read()
    try:
        text, media_type, meta = read_isolated(data, job['filename'], job.get('ocr_lang'))
    except ValueError as exc:
        _progress(job, state='failed', progress=100, error=str(exc))
        events.changed(job['patient_id'], 'uploads')
        return
    except Exception:
        log.exception('extraction crashed', extra={'job': job['_id']})
        _progress(
            job,
            state='failed',
            progress=100,
            error='We could not read this file. Try a clearer scan or a PDF export.',
        )
        events.changed(job['patient_id'], 'uploads')
        return
    if len(text.strip()) < 10:
        _progress(
            job,
            state='failed',
            progress=100,
            error='No readable text was found. Try a sharper photo or the original PDF.',
        )
        events.changed(job['patient_id'], 'uploads')
        return
    _progress(job, progress=80)
    fields = metadata(text)
    record_id = db.new_id()
    record = {
        '_id': record_id,
        'patient_id': job['patient_id'],
        'title': job.get('title')
        or Path(job['filename']).stem.replace('_', ' ').replace('-', ' ').strip()[:120]
        or 'Document',
        'kind': fields['kind'],
        'date': fields['date'],
        'provider': fields['provider'],
        'text': text[:MAX_TEXT],
        'truncated': len(text) > MAX_TEXT,
        'file_id': job['file_id'],
        'filename': job['filename'],
        'media_type': media_type,
        'size': job['size'],
        'sha256': job['sha256'],
        'method': meta.get('method'),
        'ocr_lang': meta.get('ocr_lang'),
        'pages': meta.get('pages', []),
        'warnings': meta.get('warnings', []),
        'version': 1,
        'status': 'active',
        'uploaded_by': {'id': job['user_id'], 'name': job['user_name'], 'role': job['user_role']},
        'created_at': db.now(),
        'updated_at': db.now(),
    }
    actor = {'id': job['user_id'], 'name': job['user_name'], 'role': job['user_role']}
    with db.transaction() as session:
        db.db().records.insert_one(record, session=session)
        db.db().upload_jobs.update_one(
            {'_id': job['_id']},
            {'$set': {'state': 'done', 'progress': 100, 'record_id': record_id, 'updated_at': db.now()}},
            session=session,
        )
        clinical.mark_outdated(job['patient_id'], f'New record: {record["title"]}', session=session)
        audit.record(
            job['patient_id'],
            actor,
            'Record added',
            record['title'],
            session=session,
            ref={'record_id': record_id},
        )
        if job['user_role'] == 'patient':
            events.notify(
                care_team.doctors(job['patient_id']),
                'record.added',
                f'{job["user_name"]} added a record',
                record['title'],
                patient_id=job['patient_id'],
                link=f'/patients/{job["patient_id"]}/records/{record_id}',
                session=session,
            )
        else:
            events.notify(
                [job['patient_id']],
                'record.added',
                f'{job["user_name"]} added a record to your file',
                record['title'],
                patient_id=job['patient_id'],
                link=f'/records/{record_id}',
                session=session,
            )
    events.publish(
        [job['user_id']],
        'upload.progress',
        {
            'job_id': job['_id'],
            'patient_id': job['patient_id'],
            'state': 'done',
            'progress': 100,
            'record_id': record_id,
        },
    )
    events.changed(job['patient_id'], 'records', 'uploads', 'brief', actor_id=job['user_id'])


@jobs.handler('extract_upload:failed')
def extract_failed(payload: dict) -> None:
    job = db.db().upload_jobs.find_one({'_id': payload['job_id']})
    if job and job['state'] not in ('done', 'failed'):
        _progress(
            job,
            state='failed',
            progress=100,
            error='Processing failed repeatedly. Try uploading the file again.',
        )
        events.changed(job['patient_id'], 'uploads')


def recover_stale() -> int:
    """Re-queue jobs left queued or processing by a previous process (the stream may have been trimmed)."""
    count = 0
    for job in db.db().upload_jobs.find({'state': {'$in': ['queued', 'processing']}}, {'_id': 1}):
        jobs.enqueue('extract_upload', {'job_id': job['_id']})
        count += 1
    return count
