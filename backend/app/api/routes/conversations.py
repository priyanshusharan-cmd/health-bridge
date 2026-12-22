"""Messages between a patient and their care team."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator

from ...core import audit, cache, care_team, db, events
from ...core.errors import forbidden, not_found
from ...core.people import person
from ...core.ratelimit import hit
from ...services import conversations as convo
from ..access import ensure_access
from ..deps import current_user

router = APIRouter(tags=['messages'])


class ConversationIn(BaseModel):
    subject: str = Field(min_length=3, max_length=140)
    text: str = Field(min_length=1, max_length=4000)

    @field_validator('subject', 'text')
    @classmethod
    def not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError('This is required.')
        return value.strip()


class MessageIn(BaseModel):
    text: str = Field(min_length=1, max_length=4000)

    @field_validator('text')
    @classmethod
    def not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError('Write a message first.')
        return value.strip()


class ResolveIn(BaseModel):
    note: str = Field(default='', max_length=1000)


def conversation_or_404(conversation_id: str, user: dict) -> dict:
    row = db.db().conversations.find_one({'_id': conversation_id})
    if not row:
        raise not_found('That conversation')
    ensure_access(user, row['patient_id'])
    return row


def _patient_names(ids: list[str]) -> dict[str, dict]:
    return {
        u['_id']: {'name': u['name'], 'initials': u.get('initials', '')}
        for u in db.db().users.find({'_id': {'$in': ids}}, {'name': 1, 'initials': 1})
    }


@router.get('/conversations', summary='Conversations of the signed-in person')
def inbox(status: Literal['open', 'resolved', 'all'] = 'open', user=Depends(current_user)):
    patient_ids = [user['id']] if user['role'] == 'patient' else care_team.patients(user)
    query: dict = {'patient_id': {'$in': patient_ids}}
    if status != 'all':
        query['status'] = status
    rows = list(db.db().conversations.find(query).sort('last_message_at', -1).limit(200))
    names = _patient_names(list({r['patient_id'] for r in rows}))
    unread = convo.unread_counts(rows, user['id'])
    return [
        {**convo.summary(r, user['id'], unread.get(r['_id'], 0)), 'patient': names.get(r['patient_id'])}
        for r in rows
    ]


@router.get('/patients/{patient_id}/conversations', summary='Conversations with one patient')
def patient_conversations(patient_id: str, user=Depends(current_user)):
    ensure_access(user, patient_id)
    rows = db.db().conversations.find({'patient_id': patient_id}).sort('last_message_at', -1).limit(100)
    return [convo.summary(r, user['id']) for r in rows]


@router.post('/patients/{patient_id}/conversations', status_code=201)
def start_conversation(patient_id: str, body: ConversationIn, user=Depends(current_user)):
    ensure_access(user, patient_id)
    hit('conversation', user['id'])
    with db.transaction() as session:
        cid = convo.start(patient_id, user, body.subject, body.text, session=session)
    events.changed(patient_id, 'conversations', actor_id=user['id'])
    return {'id': cid}


@router.get('/conversations/{conversation_id}')
def read_conversation(conversation_id: str, user=Depends(current_user)):
    row = conversation_or_404(conversation_id, user)
    messages = list(
        db.db().messages.find({'conversation_id': conversation_id}).sort('created_at', 1).limit(500)
    )
    db.db().conversations.update_one({'_id': conversation_id}, {'$set': {f'reads.{user["id"]}': db.now()}})
    participants = [row['patient_id'], *care_team.doctors(row['patient_id'])]
    people = {
        u['_id']: {
            'id': u['_id'],
            'name': u['name'],
            'role': u['role'],
            'initials': u.get('initials', ''),
            'specialty': u.get('specialty', ''),
        }
        for u in db.db().users.find({'_id': {'$in': participants}})
    }
    online = events.online(participants)
    for pid, participant in people.items():
        participant['online'] = online.get(pid, False)
    return {
        **convo.summary(row, user['id']),
        'unread': 0,
        'messages': db.serialize(messages),
        'participants': list(people.values()),
    }


@router.post('/conversations/{conversation_id}/messages', status_code=201)
def send_message(conversation_id: str, body: MessageIn, user=Depends(current_user)):
    row = conversation_or_404(conversation_id, user)
    hit('message', user['id'])
    message = convo.post(row, user, body.text)
    events.changed(row['patient_id'], 'conversations', actor_id=user['id'])
    return db.serialize(message)


@router.post('/conversations/{conversation_id}/typing', summary='Show that someone is writing')
def typing(conversation_id: str, user=Depends(current_user)):
    row = conversation_or_404(conversation_id, user)
    if cache.r().set(cache.key('typing', conversation_id, user['id']), '1', ex=3, nx=True):
        others = [uid for uid in events.audience(row['patient_id']) if uid != user['id']]
        events.publish(
            others,
            'typing',
            {'conversation_id': conversation_id, 'user': person(user)},
        )
    return {'ok': True}


@router.post('/conversations/{conversation_id}/resolve', summary='Close a conversation')
def resolve(conversation_id: str, body: ResolveIn, user=Depends(current_user)):
    if user['role'] != 'clinician':
        raise forbidden('Only your care team can close a conversation.')
    row = conversation_or_404(conversation_id, user)
    db.db().conversations.update_one(
        {'_id': conversation_id},
        {
            '$set': {
                'status': 'resolved',
                'resolution': {
                    'by': person(user),
                    'note': body.note.strip(),
                    'at': db.now(),
                },
            }
        },
    )
    audit.record(row['patient_id'], user, 'Conversation closed', row['subject'])
    events.changed(row['patient_id'], 'conversations', actor_id=user['id'])
    return {'ok': True}


@router.post('/conversations/{conversation_id}/reopen', summary='Reopen a conversation')
def reopen(conversation_id: str, user=Depends(current_user)):
    row = conversation_or_404(conversation_id, user)
    db.db().conversations.update_one(
        {'_id': conversation_id}, {'$set': {'status': 'open', 'resolution': None}}
    )
    events.changed(row['patient_id'], 'conversations', actor_id=user['id'])
    return {'ok': True}
