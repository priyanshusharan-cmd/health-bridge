"""Instructions from the clinician (versioned, acknowledged) and care tasks."""

from __future__ import annotations

from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator

from ...core import audit, care_team, db, events, visibility
from ...core.errors import AppError, conflict, forbidden, invalid, not_found
from ...core.languages import CODES
from ...core.people import author
from ...services import clinical
from ...services import conversations as convo
from ..access import ensure_access
from ..deps import clinician, current_user

router = APIRouter(tags=['care'])


class TaskIn(BaseModel):
    title: str = Field(min_length=3, max_length=140)
    detail: str = Field(default='', max_length=600)
    due_date: date | None = None


class InstructionIn(BaseModel):
    original: str = Field(min_length=10, max_length=8000)
    plain: str = Field(min_length=10, max_length=8000)
    language: str = 'en'
    translated: str = Field(default='', max_length=8000)
    status: Literal['draft', 'published'] = 'published'
    override_reason: str = Field(default='', max_length=600)
    tasks: list[TaskIn] = Field(default_factory=list, max_length=12)

    @field_validator('language')
    @classmethod
    def supported(cls, value: str) -> str:
        if value not in CODES:
            raise ValueError('Choose a supported language.')
        return value


class WithdrawIn(BaseModel):
    reason: str = Field(min_length=3, max_length=600)


class PublishIn(BaseModel):
    override_reason: str = Field(default='', max_length=600)


class AcknowledgeIn(BaseModel):
    status: Literal['understood', 'question']
    question: str = Field(default='', max_length=2000)


class TaskUpdate(BaseModel):
    done: bool | None = None
    title: str | None = Field(default=None, min_length=3, max_length=140)
    detail: str | None = Field(default=None, max_length=600)
    due_date: date | None = None


def _publish_gate(patient_id: str, override_reason: str) -> tuple[str | None, int]:
    revision = clinical.revision(patient_id)
    brief = db.db().briefs.find_one({'patient_id': patient_id}, sort=[('created_at', -1)])
    ok = brief and brief['status'] == 'approved' and brief['source_revision'] == revision
    if not ok and len(override_reason.strip()) < 10:
        raise AppError(
            422,
            'Approve a current visit brief first, or explain why you are sending instructions without one.',
            'brief_not_approved',
            {'override_reason': 'Add a reason of at least 10 characters.'},
        )
    return (brief['_id'] if brief else None), revision


def instruction_view(row: dict, revision: int) -> dict:
    out = db.serialize(row)
    out['reassess'] = (
        row['status'] == 'published'
        and row.get('source_revision') is not None
        and row['source_revision'] != revision
    )
    return out


@router.get('/patients/{patient_id}/instructions')
def list_instructions(patient_id: str, user=Depends(current_user)):
    ensure_access(user, patient_id)
    query: dict = {'patient_id': patient_id}
    if user['role'] == 'patient':
        query['status'] = {'$ne': 'draft'}
    revision = clinical.revision(patient_id)
    return [
        visibility.instruction(instruction_view(r, revision), user)
        for r in db.db().instructions.find(query).sort('created_at', -1).limit(50)
    ]


def _create_tasks(
    patient_id: str, user: dict, tasks: list[TaskIn], instruction_id: str | None, session=None
) -> int:
    docs = [
        {
            '_id': db.new_id(),
            'patient_id': patient_id,
            'title': t.title.strip(),
            'detail': t.detail.strip(),
            'due_date': t.due_date.isoformat() if t.due_date else None,
            'status': 'open',
            'instruction_id': instruction_id,
            'created_by': author(user),
            'created_at': db.now(),
            'completed_at': None,
        }
        for t in tasks
    ]
    if docs:
        db.db().care_tasks.insert_many(docs, session=session)
    return len(docs)


def _do_publish(
    row: dict, user: dict, brief_id: str | None, revision: int, override_reason: str, session
) -> None:
    db.db().instructions.update_many(
        {'patient_id': row['patient_id'], 'status': 'published', '_id': {'$ne': row['_id']}},
        {'$set': {'status': 'superseded', 'superseded_at': db.now()}},
        session=session,
    )
    db.db().instructions.update_one(
        {'_id': row['_id']},
        {
            '$set': {
                'status': 'published',
                'published_at': db.now(),
                'brief_id': brief_id,
                'source_revision': revision,
                'override_reason': override_reason.strip() or None,
            }
        },
        session=session,
    )
    audit.record(
        row['patient_id'],
        user,
        'Instructions sent',
        f'Version {row["version"]}',
        session=session,
        ref={'instruction_id': row['_id']},
    )
    events.notify(
        [row['patient_id']],
        'instructions',
        f'New instructions from {user["name"]}',
        row['plain'][:160],
        patient_id=row['patient_id'],
        link='/care-plan',
        actor_id=user['id'],
        session=session,
    )


@router.post(
    '/patients/{patient_id}/instructions',
    summary='Write instructions, as a draft or published',
    status_code=201,
)
def create_instruction(patient_id: str, body: InstructionIn, user=Depends(clinician)):
    ensure_access(user, patient_id)
    if body.language != 'en' and len(body.translated.strip()) < 10:
        raise invalid(
            'Add the reviewed translation, or choose English.', {'translated': 'Required for this language.'}
        )
    brief_id, revision = (None, clinical.revision(patient_id))
    if body.status == 'published':
        brief_id, revision = _publish_gate(patient_id, body.override_reason)
    with db.transaction() as session:
        version = db.db().instructions.count_documents({'patient_id': patient_id}, session=session) + 1
        row = {
            '_id': db.new_id(),
            'patient_id': patient_id,
            'version': version,
            'status': 'draft',
            'original': body.original.strip(),
            'plain': body.plain.strip(),
            'language': body.language,
            'translated': body.translated.strip() if body.language != 'en' else '',
            'author': author(user),
            'created_at': db.now(),
            'acknowledgement': None,
            'withdrawn': None,
        }
        db.db().instructions.insert_one(row, session=session)
        count = _create_tasks(patient_id, user, body.tasks, row['_id'], session=session)
        if body.status == 'published':
            _do_publish(row, user, brief_id, revision, body.override_reason, session)
        else:
            audit.record(patient_id, user, 'Instructions drafted', f'Version {version}', session=session)
    events.changed(patient_id, 'instructions', 'tasks', actor_id=user['id'])
    return {'id': row['_id'], 'version': version, 'tasks_created': count}


@router.post('/instructions/{instruction_id}/publish', summary='Send a draft to the patient')
def publish_draft(instruction_id: str, body: PublishIn, user=Depends(clinician)):
    row = db.db().instructions.find_one({'_id': instruction_id})
    if not row:
        raise not_found('Those instructions')
    ensure_access(user, row['patient_id'])
    if row['status'] != 'draft':
        raise conflict('Only drafts can be sent.')
    brief_id, revision = _publish_gate(row['patient_id'], body.override_reason)
    with db.transaction() as session:
        _do_publish(row, user, brief_id, revision, body.override_reason, session)
    events.changed(row['patient_id'], 'instructions', actor_id=user['id'])
    return {'ok': True}


@router.post('/instructions/{instruction_id}/withdraw', summary='Withdraw instructions, with a reason')
def withdraw(instruction_id: str, body: WithdrawIn, user=Depends(clinician)):
    row = db.db().instructions.find_one({'_id': instruction_id})
    if not row:
        raise not_found('Those instructions')
    ensure_access(user, row['patient_id'])
    if row['status'] not in ('published', 'draft'):
        raise conflict('These instructions are no longer current.')
    db.db().instructions.update_one(
        {'_id': instruction_id},
        {
            '$set': {
                'status': 'withdrawn',
                'withdrawn': {'by': author(user), 'reason': body.reason.strip(), 'at': db.now()},
            }
        },
    )
    audit.record(row['patient_id'], user, 'Instructions withdrawn', body.reason.strip())
    if row['status'] == 'published':
        events.notify(
            [row['patient_id']],
            'instructions',
            f'{user["name"]} withdrew earlier instructions',
            body.reason.strip(),
            patient_id=row['patient_id'],
            link='/care-plan',
            actor_id=user['id'],
        )
    events.changed(row['patient_id'], 'instructions', actor_id=user['id'])
    return {'ok': True}


@router.post('/instructions/{instruction_id}/acknowledge', summary='Mark instructions as understood')
def acknowledge(instruction_id: str, body: AcknowledgeIn, user=Depends(current_user)):
    row = db.db().instructions.find_one({'_id': instruction_id})
    if not row:
        raise not_found('Those instructions')
    if user['id'] != row['patient_id']:
        raise forbidden('Only the patient can acknowledge their instructions.')
    if row['status'] != 'published':
        raise conflict('These instructions have been replaced. Read the latest version.')
    if body.status == 'question' and len(body.question.strip()) < 3:
        raise invalid('Write your question.', {'question': 'Required.'})
    conversation_id = None
    with db.transaction() as session:
        db.db().instructions.update_one(
            {'_id': instruction_id},
            {
                '$set': {
                    'acknowledgement': {
                        'status': body.status,
                        'at': db.now(),
                        'question': body.question.strip() or None,
                    }
                }
            },
            session=session,
        )
        audit.record(
            row['patient_id'],
            user,
            'Instructions acknowledged' if body.status == 'understood' else 'Question about instructions',
            body.question.strip()[:140],
            session=session,
        )
        if body.status == 'question':
            conversation_id = convo.start(
                row['patient_id'],
                user,
                f'About instructions v{row["version"]}',
                body.question.strip(),
                instruction_id=instruction_id,
                session=session,
            )
        else:
            events.notify(
                care_team.doctors(row['patient_id']),
                'instructions.ack',
                f'{user["name"]} read your instructions',
                f'Version {row["version"]} marked as understood.',
                patient_id=row['patient_id'],
                link=f'/patients/{row["patient_id"]}/care-plan',
                session=session,
            )
    events.changed(row['patient_id'], 'instructions', 'conversations', actor_id=user['id'])
    return {'ok': True, 'conversation_id': conversation_id}


# ---------- Care tasks ----------


@router.get('/patients/{patient_id}/tasks')
def list_tasks(patient_id: str, user=Depends(current_user)):
    ensure_access(user, patient_id)
    rows = (
        db.db()
        .care_tasks.find({'patient_id': patient_id})
        .sort([('status', 1), ('due_date', 1), ('created_at', -1)])
        .limit(200)
    )
    return db.serialize(list(rows))


@router.post('/patients/{patient_id}/tasks', status_code=201)
def add_task(patient_id: str, body: TaskIn, user=Depends(clinician)):
    ensure_access(user, patient_id)
    _create_tasks(patient_id, user, [body], None)
    audit.record(patient_id, user, 'Task added', body.title)
    events.notify(
        [patient_id],
        'task',
        f'{user["name"]} added a task for you',
        body.title,
        patient_id=patient_id,
        link='/care-plan',
        actor_id=user['id'],
    )
    events.changed(patient_id, 'tasks', actor_id=user['id'])
    return {'ok': True}


@router.patch('/tasks/{task_id}', summary='Mark a task as done or open')
def update_task(task_id: str, body: TaskUpdate, user=Depends(current_user)):
    row = db.db().care_tasks.find_one({'_id': task_id})
    if not row:
        raise not_found('That task')
    ensure_access(user, row['patient_id'])
    changes: dict = {}
    if body.done is not None:
        changes.update(
            {
                'status': 'done' if body.done else 'open',
                'completed_at': db.now() if body.done else None,
                'completed_by': author(user) if body.done else None,
            }
        )
    edits = body.model_dump(exclude_unset=True, exclude={'done'})
    if edits:
        if user['role'] != 'clinician':
            raise forbidden('Only your clinician can change a task.')
        if 'due_date' in edits:
            edits['due_date'] = edits['due_date'].isoformat() if edits['due_date'] else None
        changes.update(edits)
    if changes:
        db.db().care_tasks.update_one({'_id': task_id}, {'$set': changes})
        if body.done:
            audit.record(row['patient_id'], user, 'Task completed', row['title'])
            if user['role'] == 'patient':
                events.notify(
                    care_team.doctors(row['patient_id']),
                    'task.done',
                    f'{user["name"]} completed a task',
                    row['title'],
                    patient_id=row['patient_id'],
                    link=f'/patients/{row["patient_id"]}/care-plan',
                )
        events.changed(row['patient_id'], 'tasks', actor_id=user['id'])
    return db.serialize(db.db().care_tasks.find_one({'_id': task_id}))


@router.delete('/tasks/{task_id}')
def delete_task(task_id: str, user=Depends(clinician)):
    row = db.db().care_tasks.find_one({'_id': task_id})
    if not row:
        raise not_found('That task')
    ensure_access(user, row['patient_id'])
    db.db().care_tasks.delete_one({'_id': task_id})
    audit.record(row['patient_id'], user, 'Task removed', row['title'])
    events.changed(row['patient_id'], 'tasks', actor_id=user['id'])
    return {'ok': True}
