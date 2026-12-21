"""MongoDB access: one client per process, transactions when the server supports them, indexes."""
from __future__ import annotations

import logging
import secrets
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Iterator

import gridfs
from pymongo import ASCENDING, DESCENDING, IndexModel, MongoClient
from pymongo.client_session import ClientSession
from pymongo.database import Database

from .config import get_settings

log = logging.getLogger('healthbridge.db')

_client: MongoClient | None = None
_supports_transactions: bool | None = None


def now() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return secrets.token_hex(12)


def client() -> MongoClient:
    global _client
    if _client is None:
        settings = get_settings()
        _client = MongoClient(
            settings.mongodb_uri,
            tz_aware=True,
            serverSelectionTimeoutMS=8000,
            connectTimeoutMS=8000,
            socketTimeoutMS=30000,
            retryWrites=True,
            appname='healthbridge-api',
        )
    return _client


def db() -> Database:
    return client()[get_settings().mongodb_database]


def files() -> gridfs.GridFSBucket:
    return gridfs.GridFSBucket(db(), bucket_name='uploads')


def supports_transactions() -> bool:
    """Replica sets and Atlas clusters support multi-document transactions; a standalone server does not."""
    global _supports_transactions
    if _supports_transactions is None:
        hello = client().admin.command('hello')
        _supports_transactions = bool(hello.get('setName') or hello.get('msg') == 'isdbgrid')
    return _supports_transactions


@contextmanager
def transaction() -> Iterator[ClientSession | None]:
    """Yield a session inside a transaction, or None on a standalone server (writes stay single-document atomic)."""
    if not supports_transactions():
        yield None
        return
    with client().start_session() as session:
        with session.start_transaction():
            yield session


def reset_client() -> None:
    global _client, _supports_transactions
    if _client is not None:
        _client.close()
    _client = None
    _supports_transactions = None


def serialize(value: Any) -> Any:
    """Convert Mongo documents to JSON-ready values: _id becomes id, datetimes become ISO 8601 UTC."""
    if isinstance(value, dict):
        out = {}
        for key, item in value.items():
            if key == '_id':
                out['id'] = str(item)
            else:
                out[key] = serialize(item)
        return out
    if isinstance(value, list):
        return [serialize(item) for item in value]
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc).isoformat().replace('+00:00', 'Z')
    return value


INDEXES: dict[str, list[IndexModel]] = {
    'users': [IndexModel('email', unique=True), IndexModel('organization_id'), IndexModel([('name', ASCENDING)])],
    'organizations': [IndexModel('owner_id')],
    'sessions': [IndexModel('user_id'), IndexModel('expires_at', expireAfterSeconds=0)],
    'care_team': [IndexModel([('clinician_id', ASCENDING), ('patient_id', ASCENDING)], unique=True), IndexModel('patient_id')],
    'invitations': [IndexModel('token_hash', unique=True), IndexModel([('clinician_id', ASCENDING), ('created_at', DESCENDING)]), IndexModel('email')],
    'intakes': [IndexModel([('patient_id', ASCENDING), ('created_at', DESCENDING)])],
    'records': [
        IndexModel([('patient_id', ASCENDING), ('created_at', DESCENDING)]),
        IndexModel([('patient_id', ASCENDING), ('sha256', ASCENDING)]),
        IndexModel([('title', 'text'), ('text', 'text'), ('provider', 'text')], name='records_text', default_language='none'),
    ],
    'record_versions': [IndexModel([('record_id', ASCENDING), ('version', DESCENDING)])],
    'upload_jobs': [IndexModel([('patient_id', ASCENDING), ('created_at', DESCENDING)]), IndexModel([('patient_id', ASCENDING), ('idempotency_key', ASCENDING)], unique=True, partialFilterExpression={'idempotency_key': {'$type': 'string'}})],
    'briefs': [IndexModel([('patient_id', ASCENDING), ('created_at', DESCENDING)]), IndexModel('status')],
    'conversations': [IndexModel([('patient_id', ASCENDING), ('last_message_at', DESCENDING)]), IndexModel('status')],
    'messages': [IndexModel([('conversation_id', ASCENDING), ('created_at', ASCENDING)]), IndexModel([('text', 'text')], name='messages_text', default_language='none')],
    'instructions': [IndexModel([('patient_id', ASCENDING), ('created_at', DESCENDING)])],
    'care_tasks': [IndexModel([('patient_id', ASCENDING), ('status', ASCENDING), ('due_date', ASCENDING)])],
    'medications': [IndexModel([('patient_id', ASCENDING), ('status', ASCENDING)])],
    'allergies': [IndexModel([('patient_id', ASCENDING)])],
    'vitals': [IndexModel([('patient_id', ASCENDING), ('type', ASCENDING), ('measured_at', DESCENDING)])],
    'availability': [],
    'appointments': [
        IndexModel([('patient_id', ASCENDING), ('starts_at', ASCENDING)]),
        IndexModel([('clinician_id', ASCENDING), ('starts_at', ASCENDING)]),
        IndexModel([('clinician_id', ASCENDING), ('starts_at', ASCENDING)], unique=True, name='one_booking_per_slot', partialFilterExpression={'status': 'booked'}),
    ],
    'notifications': [IndexModel([('user_id', ASCENDING), ('created_at', DESCENDING)]), IndexModel('created_at', expireAfterSeconds=60 * 60 * 24 * 120)],
    'audit': [IndexModel([('patient_id', ASCENDING), ('created_at', DESCENDING)])],
}


def ensure_indexes() -> None:
    database = db()
    existing = set(database.list_collection_names())
    for name, indexes in INDEXES.items():
        if name not in existing:
            database.create_collection(name)
        if indexes:
            database[name].create_indexes(indexes)
    log.info('indexes ready', extra={'collections': len(INDEXES)})


def ping() -> float:
    start = datetime.now()
    client().admin.command('ping')
    return (datetime.now() - start).total_seconds() * 1000
