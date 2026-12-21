"""Test setup: a throwaway database on a local MongoDB, fakeredis, and jobs run inline.

Set TEST_MONGODB_URI to point somewhere else. Tests never read MONGODB_URI from .env.
"""

import os
import uuid

import fakeredis
import pytest

os.environ['MONGODB_URI'] = os.getenv('TEST_MONGODB_URI', 'mongodb://127.0.0.1:27017/?replicaSet=rs0')
if 'mongodb.net' in os.environ['MONGODB_URI'] and not os.getenv('HEALTHBRIDGE_TEST_ATLAS'):
    raise RuntimeError(
        'Refusing to run tests against Atlas. Set HEALTHBRIDGE_TEST_ATLAS=1 if you really mean it.'
    )
os.environ['MONGODB_DATABASE'] = f'hb_test_{uuid.uuid4().hex[:10]}'
os.environ.update(
    {
        'ENVIRONMENT': 'test',
        'JOBS_INLINE': 'true',
        'RUN_WORKER': 'false',
        'DEMO_ENABLED': 'true',
        'AI_BACKEND': 'extractive',
        'STATIC_DIR': '',
        'COOKIE_SECURE': 'false',
        'CORS_ORIGINS': 'http://localhost:5173',
        'SECRET_KEY': 'k' * 40,
        'MAIL_PROVIDER': '',
        'STAFF_TWO_STEP_DEFAULT': 'false',
        'CLIENT_IP_HEADER': '',
        'CONTACT_EMAIL': '',
    }
)

from fastapi.testclient import TestClient  # noqa: E402

from app.core import cache, db  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.core.security import hash_password  # noqa: E402

get_settings.cache_clear()
SERVER = fakeredis.FakeServer()
cache.use_clients(
    fakeredis.FakeRedis(server=SERVER, decode_responses=True),
    fakeredis.aioredis.FakeRedis(server=SERVER, decode_responses=True),
)

from app.main import app  # noqa: E402
from app.services import mail  # noqa: E402

STRONG = 'Monsoon-Lantern-42'
STRONG_HASH = hash_password(STRONG)


@pytest.fixture(scope='session', autouse=True)
def lifespan():
    with TestClient(app) as client:
        yield client
    db.client().drop_database(os.environ['MONGODB_DATABASE'])
    db.reset_client()


@pytest.fixture(autouse=True)
def clean_limits():
    for name in cache.r().scan_iter(match='hb:rl:*'):
        cache.r().delete(name)
    yield


def code_for(email: str) -> str:
    """The newest code emailed to this address. Tests run with the console mail service, which keeps a copy."""
    return next(m['code'] for m in reversed(mail.OUTBOX) if m['to'] == email.lower() and m['code'])


def finish(client: TestClient, res, email: str, **extra):
    """Enter the emailed code when the API asks for one."""
    if res.status_code < 300 and 'step' in res.json():
        return client.post('/api/v1/auth/code', json={'code': code_for(email), **extra})
    return res


def client_for(email: str | None = None, password: str = STRONG) -> TestClient:
    """A browser signed in to this account, or a visitor. Demo accounts have no password, so tests give them one."""
    c = TestClient(app)
    if email:
        db.db().users.update_one({'email': email, 'is_demo': True}, {'$set': {'password_hash': STRONG_HASH}})
        res = finish(c, c.post('/api/v1/auth/login', json={'email': email, 'password': password}), email)
        assert res.status_code == 200, res.text
    return c


@pytest.fixture
def doctor():
    return client_for('doctor@healthbridge.demo')


@pytest.fixture
def asha():
    return client_for('patient@healthbridge.demo')


@pytest.fixture
def kabir():
    return client_for('kabir@healthbridge.demo')


def signup(email: str, **extra) -> dict:
    """The sign-up form as the web app sends it."""
    return {
        'account_type': 'patient',
        'name': 'Test Person',
        'email': email,
        'password': STRONG,
        'accepted_terms': True,
        **extra,
    }


def register(kind: str = 'patient', **extra) -> tuple[TestClient, dict]:
    c = TestClient(app)
    email = extra.pop('email', f'{kind}-{uuid.uuid4().hex[:8]}@example.com')
    body = signup(email, account_type=kind, name=extra.pop('name', 'Test Person'), **extra)
    if kind == 'clinic':
        body.setdefault('clinic_name', 'Riverside Clinic')
    res = finish(c, c.post('/api/v1/auth/register', json=body), email)
    assert res.status_code == 200, res.text
    return c, res.json()
