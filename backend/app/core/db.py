"""MongoDB access: one client per process, transactions when the server supports them, indexes."""

from __future__ import annotations

import logging
import re
import secrets
import time
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Any

import gridfs
from pymongo import ASCENDING, DESCENDING, IndexModel, MongoClient
from pymongo.client_session import ClientSession
from pymongo.database import Database
from pymongo.errors import CollectionInvalid, OperationFailure

from .config import get_settings

log = logging.getLogger('healthbridge.db')

_client: MongoClient | None = None
_supports_transactions: bool | None = None


def now() -> datetime:
    return datetime.now(UTC)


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
    with client().start_session() as session, session.start_transaction():
        yield session


def reset_client() -> None:
    global _client, _supports_transactions
    if _client is not None:
        _client.close()
    _client = None
    _supports_transactions = None


def containing(text: str) -> dict:
    """Matches a field that has this text anywhere in it, whatever the case. What people type is never a pattern."""
    return {'$regex': _literal(text), '$options': 'i'}


def exactly(text: str) -> dict:
    """Matches a field that is this text, whatever the case."""
    return {'$regex': f'^{_literal(text)}$', '$options': 'i'}


def _literal(text: str) -> str:
    return re.escape(text.replace('\x00', ''))  # MongoDB refuses a null character in a search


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
            value = value.replace(tzinfo=UTC)
        return value.astimezone(UTC).isoformat().replace('+00:00', 'Z')
    return value


# Everything kept about a patient, by `patient_id`. The first group is theirs and goes when their account closes;
# the second a clinic wrote in its own name and has to keep.
OF_PATIENT = (
    'intakes',
    'records',
    'upload_jobs',
    'briefs',
    'conversations',
    'messages',
    'instructions',
    'care_tasks',
    'medications',
    'allergies',
    'vitals',
    'appointments',
    'care_team',
    'audit',
)
OF_CLINIC = ('org_patients', 'encounters', 'lab_orders', 'invoices', 'access_log')

INDEXES: dict[str, list[IndexModel]] = {
    # Patients registered at the front desk may have no email, so only real addresses must be unique.
    'users': [
        IndexModel(
            'email', unique=True, name='email_unique', partialFilterExpression={'email': {'$type': 'string'}}
        ),
        IndexModel('organization_id'),
        IndexModel([('name', ASCENDING)]),
        IndexModel('phone_digits'),
        IndexModel('contact_email', sparse=True),
    ],
    'organizations': [
        IndexModel('owner_id'),
        IndexModel('board_key', unique=True, partialFilterExpression={'board_key': {'$type': 'string'}}),
    ],
    'org_patients': [
        IndexModel([('org_id', ASCENDING), ('patient_id', ASCENDING)], unique=True),
        IndexModel([('org_id', ASCENDING), ('mrn', ASCENDING)], unique=True),
        IndexModel('patient_id'),
    ],
    'services': [
        IndexModel([('org_id', ASCENDING), ('category', ASCENDING), ('name', ASCENDING)]),
        IndexModel([('org_id', ASCENDING), ('code', ASCENDING)], unique=True),
    ],
    'encounters': [
        IndexModel([('org_id', ASCENDING), ('day', DESCENDING), ('token', ASCENDING)]),
        IndexModel(
            [('org_id', ASCENDING), ('clinician_id', ASCENDING), ('day', ASCENDING), ('token', ASCENDING)],
            unique=True,
            name='one_token_per_day',
        ),
        IndexModel(
            [('org_id', ASCENDING), ('patient_id', ASCENDING)],
            unique=True,
            name='one_open_visit',
            partialFilterExpression={'open': True},
        ),
        IndexModel(
            'clinician_id',
            unique=True,
            name='one_consultation_at_a_time',
            partialFilterExpression={'status': 'in_consult'},
        ),
        IndexModel([('patient_id', ASCENDING), ('arrived_at', DESCENDING)]),
    ],
    'lab_orders': [
        IndexModel([('org_id', ASCENDING), ('status', ASCENDING), ('ordered_at', DESCENDING)]),
        IndexModel([('patient_id', ASCENDING), ('ordered_at', DESCENDING)]),
        IndexModel('encounter_id'),
        IndexModel([('org_id', ASCENDING), ('accession', ASCENDING)], unique=True),
    ],
    'invoices': [
        IndexModel([('org_id', ASCENDING), ('created_at', DESCENDING)]),
        IndexModel([('org_id', ASCENDING), ('number', ASCENDING)], unique=True),
        IndexModel([('patient_id', ASCENDING), ('created_at', DESCENDING)]),
        IndexModel('encounter_id'),
        IndexModel([('org_id', ASCENDING), ('payments.at', DESCENDING)]),
    ],
    'access_log': [
        IndexModel([('patient_id', ASCENDING), ('at', DESCENDING)]),
        IndexModel([('org_id', ASCENDING), ('at', DESCENDING)]),
    ],
    'org_audit': [IndexModel([('org_id', ASCENDING), ('at', DESCENDING)])],
    'counters': [],
    'sessions': [IndexModel('user_id'), IndexModel('expires_at', expireAfterSeconds=0)],
    'challenges': [IndexModel('expires_at', expireAfterSeconds=0)],
    'trusted_devices': [IndexModel('user_id'), IndexModel('expires_at', expireAfterSeconds=0)],
    'care_team': [
        IndexModel([('clinician_id', ASCENDING), ('patient_id', ASCENDING)], unique=True),
        IndexModel('patient_id'),
    ],
    'invitations': [
        IndexModel('token_hash', unique=True),
        IndexModel([('clinician_id', ASCENDING), ('created_at', DESCENDING)]),
        IndexModel('email'),
    ],
    'intakes': [IndexModel([('patient_id', ASCENDING), ('created_at', DESCENDING)])],
    'records': [
        IndexModel([('patient_id', ASCENDING), ('created_at', DESCENDING)]),
        IndexModel([('patient_id', ASCENDING), ('sha256', ASCENDING)]),
        IndexModel(
            [('title', 'text'), ('text', 'text'), ('provider', 'text')],
            name='records_text',
            default_language='none',
        ),
    ],
    'record_versions': [IndexModel([('record_id', ASCENDING), ('version', DESCENDING)])],
    'upload_jobs': [
        IndexModel([('patient_id', ASCENDING), ('created_at', DESCENDING)]),
        IndexModel(
            [('patient_id', ASCENDING), ('idempotency_key', ASCENDING)],
            unique=True,
            partialFilterExpression={'idempotency_key': {'$type': 'string'}},
        ),
    ],
    'briefs': [IndexModel([('patient_id', ASCENDING), ('created_at', DESCENDING)]), IndexModel('status')],
    'conversations': [
        IndexModel([('patient_id', ASCENDING), ('last_message_at', DESCENDING)]),
        IndexModel('status'),
    ],
    'messages': [
        IndexModel([('conversation_id', ASCENDING), ('created_at', ASCENDING)]),
        IndexModel([('text', 'text')], name='messages_text', default_language='none'),
    ],
    'instructions': [IndexModel([('patient_id', ASCENDING), ('created_at', DESCENDING)])],
    'care_tasks': [IndexModel([('patient_id', ASCENDING), ('status', ASCENDING), ('due_date', ASCENDING)])],
    'medications': [IndexModel([('patient_id', ASCENDING), ('status', ASCENDING)])],
    'allergies': [IndexModel([('patient_id', ASCENDING)])],
    'vitals': [IndexModel([('patient_id', ASCENDING), ('type', ASCENDING), ('measured_at', DESCENDING)])],
    'availability': [],
    'appointments': [
        IndexModel([('patient_id', ASCENDING), ('starts_at', ASCENDING)]),
        IndexModel([('clinician_id', ASCENDING), ('starts_at', ASCENDING)]),
        IndexModel([('org_id', ASCENDING), ('starts_at', DESCENDING)]),
        IndexModel(
            [('clinician_id', ASCENDING), ('starts_at', ASCENDING)],
            unique=True,
            name='one_booking_per_slot',
            partialFilterExpression={'status': 'booked'},
        ),
    ],
    'notifications': [
        IndexModel([('user_id', ASCENDING), ('created_at', DESCENDING)]),
        IndexModel('created_at', expireAfterSeconds=60 * 60 * 24 * 120),
    ],
    'audit': [IndexModel([('patient_id', ASCENDING), ('created_at', DESCENDING)])],
}


class LegacyDatabase(RuntimeError):
    pass


def check_compatible() -> None:
    """Refuse to run on a database written by the first prototype, whose documents have another shape."""
    if db().users.find_one({'password': {'$exists': True}, 'password_hash': {'$exists': False}}, {'_id': 1}):
        raise LegacyDatabase(
            f"The database '{get_settings().mongodb_database}' holds data from the old HealthBridge prototype. "
            'Nothing was changed. Set MONGODB_DATABASE to a new name, for example healthbridge_clinic, and start again.'
        )


NAMESPACE_EXISTS = 48


def create_collection(database: Database, name: str) -> None:
    """The API and the worker start together, so the other one may have created it a moment ago."""
    try:
        database.create_collection(name)
    except CollectionInvalid:
        pass
    except OperationFailure as error:
        if error.code != NAMESPACE_EXISTS:
            raise


def ensure_indexes() -> None:
    check_compatible()
    database = db()
    existing = set(database.list_collection_names())
    for name, indexes in INDEXES.items():
        if name not in existing:
            create_collection(database, name)
        if name == 'users' and 'email_1' in database.users.index_information():
            database.users.drop_index(
                'email_1'
            )  # replaced by email_unique, which allows patients without an email
        if indexes:
            database[name].create_indexes(indexes)
    log.info('indexes ready', extra={'collections': len(INDEXES)})


def ping() -> float:
    start = time.perf_counter()
    client().admin.command('ping')
    return (time.perf_counter() - start) * 1000
