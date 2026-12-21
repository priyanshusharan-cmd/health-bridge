"""Patient ↔ care team conversations."""

from __future__ import annotations

from ..core import audit, db, events


def _author(user: dict) -> dict:
    return {'id': user['id'], 'name': user['name'], 'role': user['role']}


def start(
    patient_id: str,
    user: dict,
    subject: str,
    text: str,
    *,
    brief_id: str | None = None,
    instruction_id: str | None = None,
    session=None,
) -> str:
    now = db.now()
    cid = db.new_id()
    author = _author(user)
    db.db().conversations.insert_one(
        {
            '_id': cid,
            'patient_id': patient_id,
            'subject': subject.strip()[:140],
            'status': 'open',
            'brief_id': brief_id,
            'instruction_id': instruction_id,
            'created_by': author,
            'created_at': now,
            'last_message_at': now,
            'last_message': {'text': text[:200], 'author': author},
            'reads': {user['id']: now},
            'resolution': None,
        },
        session=session,
    )
    db.db().messages.insert_one(
        {
            '_id': db.new_id(),
            'conversation_id': cid,
            'patient_id': patient_id,
            'author': author,
            'text': text,
            'created_at': now,
        },
        session=session,
    )
    audit.record(
        patient_id, user, 'Conversation started', subject[:140], session=session, ref={'conversation_id': cid}
    )
    recipients = events.care_team(patient_id) if user['role'] == 'patient' else [patient_id]
    events.notify(
        recipients,
        'message',
        f'{user["name"]}: {subject[:80]}',
        text[:160],
        patient_id=patient_id,
        link=f'/messages/{cid}',
        actor_id=user['id'],
        session=session,
    )
    return cid


def post(conversation: dict, user: dict, text: str) -> dict:
    now = db.now()
    author = _author(user)
    message = {
        '_id': db.new_id(),
        'conversation_id': conversation['_id'],
        'patient_id': conversation['patient_id'],
        'author': author,
        'text': text,
        'created_at': now,
    }
    with db.transaction() as session:
        db.db().messages.insert_one(message, session=session)
        update = {
            'last_message_at': now,
            'last_message': {'text': text[:200], 'author': author},
            f'reads.{user["id"]}': now,
        }
        if conversation['status'] == 'resolved':
            update.update({'status': 'open', 'resolution': None})
        db.db().conversations.update_one({'_id': conversation['_id']}, {'$set': update}, session=session)
        recipients = (
            events.care_team(conversation['patient_id'])
            if user['role'] == 'patient'
            else [conversation['patient_id']]
        )
        events.notify(
            recipients,
            'message',
            f'{user["name"]} replied',
            text[:160],
            patient_id=conversation['patient_id'],
            link=f'/messages/{conversation["_id"]}',
            actor_id=user['id'],
            session=session,
        )
    events.publish(
        events.audience(conversation['patient_id']),
        'message.created',
        {'conversation_id': conversation['_id'], 'message': db.serialize(message)},
    )
    return message


def unread_count(conversation: dict, user_id: str) -> int:
    seen = (conversation.get('reads') or {}).get(user_id)
    query = {'conversation_id': conversation['_id'], 'author.id': {'$ne': user_id}}
    if seen:
        query['created_at'] = {'$gt': seen}
    return db.db().messages.count_documents(query)


def unread_counts(conversations: list[dict], user_id: str) -> dict[str, int]:
    if not conversations:
        return {}
    clauses = []
    for c in conversations:
        seen = (c.get('reads') or {}).get(user_id)
        clauses.append({'conversation_id': c['_id'], **({'created_at': {'$gt': seen}} if seen else {})})
    rows = db.db().messages.aggregate(
        [
            {'$match': {'$or': clauses, 'author.id': {'$ne': user_id}}},
            {'$group': {'_id': '$conversation_id', 'n': {'$sum': 1}}},
        ]
    )
    return {r['_id']: r['n'] for r in rows}


def summary(conversation: dict, user_id: str, unread: int | None = None) -> dict:
    out = db.serialize({k: v for k, v in conversation.items() if k != 'reads'})
    out['unread'] = unread_count(conversation, user_id) if unread is None else unread
    last = conversation.get('last_message') or {}
    out['awaiting'] = (
        'none'
        if conversation['status'] == 'resolved'
        else ('clinician' if (last.get('author') or {}).get('role') == 'patient' else 'patient')
    )
    return out
