"""Real-time events and notifications.

Every change that another person should see is published on a per-user Redis channel. The
browser listens through Server-Sent Events (see api/routes/events.py) and refreshes the parts
of the screen the event names. Notifications are also stored in MongoDB so they survive reloads.
"""

from __future__ import annotations

import json
import logging
from collections.abc import Iterable

from . import cache, db

log = logging.getLogger('healthbridge.events')


def channel(user_id: str) -> str:
    return cache.key('events', user_id)


def publish(user_ids: Iterable[str], event: str, data: dict | None = None) -> None:
    payload = json.dumps({'event': event, 'data': data or {}}, default=str)
    try:
        pipe = cache.r().pipeline()
        for uid in set(user_ids):
            pipe.publish(channel(uid), payload)
        pipe.execute()
    except Exception:  # a missed live update must never fail the request that caused it
        log.warning('publish failed', exc_info=True)


def care_team(patient_id: str) -> list[str]:
    return [
        row['clinician_id'] for row in db.db().care_team.find({'patient_id': patient_id}, {'clinician_id': 1})
    ]


def audience(patient_id: str) -> list[str]:
    """The patient and every clinician on their care team."""
    return [patient_id, *care_team(patient_id)]


def changed(patient_id: str, *areas: str, actor_id: str | None = None) -> None:
    """Tell everyone looking at this patient which areas changed, so their screens refetch."""
    publish(
        audience(patient_id),
        'patient.changed',
        {'patient_id': patient_id, 'areas': list(areas), 'actor_id': actor_id},
    )


def notify(
    user_ids: Iterable[str],
    kind: str,
    title: str,
    body: str = '',
    *,
    patient_id: str | None = None,
    link: str | None = None,
    actor_id: str | None = None,
    session=None,
) -> None:
    """Store a notification for each recipient (except the actor) and push it live."""
    recipients = [uid for uid in set(user_ids) if uid and uid != actor_id]
    if not recipients:
        return
    created = db.now()
    docs = [
        {
            '_id': db.new_id(),
            'user_id': uid,
            'kind': kind,
            'title': title,
            'body': body[:280],
            'patient_id': patient_id,
            'link': link,
            'read_at': None,
            'created_at': created,
        }
        for uid in recipients
    ]
    db.db().notifications.insert_many(docs, session=session)
    for doc in docs:
        publish([doc['user_id']], 'notification', db.serialize(doc))


def presence_key(user_id: str) -> str:
    return cache.key('presence', user_id)


def online(user_ids: Iterable[str]) -> dict[str, bool]:
    ids = list(user_ids)
    if not ids:
        return {}
    try:
        values = cache.r().mget([presence_key(uid) for uid in ids])
    except Exception:
        return dict.fromkeys(ids, False)
    return {uid: bool(v) for uid, v in zip(ids, values, strict=True)}
