"""Notifications and the live event stream (Server-Sent Events over Redis pub/sub)."""
from __future__ import annotations

import asyncio
import json

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from ...core import cache, db, events
from ..deps import current_user

router = APIRouter(tags=['notifications'])

HEARTBEAT_SECONDS = 20


class ReadIn(BaseModel):
    ids: list[str] | None = Field(default=None, max_length=200)


@router.get('/notifications')
def list_notifications(limit: int = 30, user=Depends(current_user)):
    rows = list(db.db().notifications.find({'user_id': user['id']}).sort('created_at', -1).limit(max(1, min(limit, 100))))
    unread = db.db().notifications.count_documents({'user_id': user['id'], 'read_at': None})
    return {'items': db.serialize(rows), 'unread': unread}


@router.post('/notifications/read')
def mark_read(body: ReadIn, user=Depends(current_user)):
    query: dict = {'user_id': user['id'], 'read_at': None}
    if body.ids:
        query['_id'] = {'$in': body.ids}
    result = db.db().notifications.update_many(query, {'$set': {'read_at': db.now()}})
    return {'updated': result.modified_count}


@router.get('/events')
async def stream(request: Request, user=Depends(current_user)):
    """One long-lived connection per tab. Events: notification, patient.changed, message.created, typing, upload.progress."""
    user_id = user['id']

    async def generate():
        pubsub = cache.ar().pubsub()
        await pubsub.subscribe(events.channel(user_id))
        presence = events.presence_key(user_id)
        try:
            yield f'event: ready\ndata: {json.dumps({"user_id": user_id})}\n\n'
            await cache.ar().set(presence, '1', ex=HEARTBEAT_SECONDS * 2)
            waited = 0.0
            while True:
                if await request.is_disconnected():
                    break
                message = await pubsub.get_message(ignore_subscribe_messages=True, timeout=1.0)
                if message and message.get('type') == 'message':
                    payload = json.loads(message['data'])
                    yield f"event: {payload['event']}\ndata: {json.dumps(payload['data'])}\n\n"
                    continue
                waited += 1.0
                if waited >= HEARTBEAT_SECONDS:
                    waited = 0.0
                    await cache.ar().set(presence, '1', ex=HEARTBEAT_SECONDS * 2)
                    yield ': keep-alive\n\n'
        except asyncio.CancelledError:
            pass
        finally:
            try:
                await pubsub.unsubscribe()
                await pubsub.aclose()
            except Exception:
                pass

    return StreamingResponse(generate(), media_type='text/event-stream',
                             headers={'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no', 'Connection': 'keep-alive'})
