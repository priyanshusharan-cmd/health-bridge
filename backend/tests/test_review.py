"""Regressions found in the security and performance review."""

import io
import json
import uuid

import pytest
from conftest import STRONG, client_for, finish, register, signup
from PIL import Image
from pymongo import monitoring
from test_clinic import arrive, join, new_patient, team  # noqa: F401  (fixture)

from app.core import cache, db
from app.services import mail, triage, uploads

API = '/api/v1'


def test_patients_never_receive_private_notes(team):  # noqa: F811
    desk, doctor = team['desk'], team['doctor']
    email = f'private-{uuid.uuid4().hex[:8]}@example.com'
    patient = new_patient(desk, 'Reads Own Record', email=email)
    token = desk.post(f'{API}/directory/{patient["id"]}/invite').json()['url'].rsplit('/', 1)[1]
    me = client_for()
    finish(
        me,
        me.post(
            f'{API}/auth/register',
            json=signup(email, name='Reads Own', invitation=token),
        ),
        email,
    )
    visit = arrive(team, patient)
    team['nurse'].post(f'{API}/encounters/{visit["id"]}/triage', json={'note': 'SECRET triage remark'})
    doctor.post(f'{API}/encounters/{visit["id"]}/start')
    doctor.put(
        f'{API}/encounters/{visit["id"]}/note',
        json={
            'rev': 0,
            'complaint': 'Tired',
            'history': 'SECRET history',
            'examination': 'SECRET exam',
            'assessment': 'SECRET assessment',
            'plan': 'SECRET plan',
            'advice': 'Rest well.',
            'diagnoses': [{'text': 'Fatigue'}],
        },
    )
    assert doctor.post(f'{API}/encounters/{visit["id"]}/sign', json={'rev': 1}).status_code == 200
    me.put(f'{API}/patients/{patient["id"]}/intake', json={'reason': 'Still tired in the evenings'})
    brief = me.post(f'{API}/patients/{patient["id"]}/brief').json()
    doctor.post(
        f'{API}/briefs/{brief["id"]}/review',
        json={
            'outcome': 'flagged',
            'note': 'SECRET review note',
            'source_revision': brief['source_revision'],
        },
    )

    paths = [
        f'/encounters/{visit["id"]}',
        f'/patients/{patient["id"]}/instructions',
        f'/patients/{patient["id"]}/brief',
        f'/briefs/{brief["id"]}',
        f'/patients/{patient["id"]}/activity',
        f'/patients/{patient["id"]}/export',
        f'/patients/{patient["id"]}/overview',
        f'/patients/{patient["id"]}/encounters',
        '/notifications',
    ]
    for path in paths:
        res = me.get(API + path)
        assert res.status_code == 200, path
        assert 'SECRET' not in res.text, path
    assert 'Rest well.' in me.get(f'{API}/encounters/{visit["id"]}').text
    assert 'SECRET plan' in doctor.get(f'{API}/encounters/{visit["id"]}').text
    assert (
        me.get(f'{API}/patients/{patient["id"]}/export').json()['visits'][0]['note']['advice'] == 'Rest well.'
    )


def test_record_titles_in_any_script_can_be_downloaded(doctor):
    assert doctor.get(f'{API}/records/demo-kabir-rec-1/file').status_code == 200, 'the title has a dash'
    db.db().records.update_one(
        {'_id': 'demo-neha-rec-1'}, {'$set': {'title': 'थायरॉइड "रिपोर्ट"\r\nX-Bad: 1'}}
    )
    res = doctor.get(f'{API}/records/demo-neha-rec-1/file')
    assert (
        res.status_code == 200
        and 'x-bad' not in res.headers
        and "filename*=UTF-8''" in res.headers['content-disposition']
    )


def test_a_made_up_forwarded_address_does_not_reset_the_limit():
    c = client_for()
    codes = [
        c.post(
            f'{API}/auth/login',
            json={'email': 'victim@example.com', 'password': 'guess'},
            headers={'X-Forwarded-For': f'10.0.0.{i}'},
        ).status_code
        for i in range(10)
    ]
    assert codes[-1] == 429


def test_guesses_from_elsewhere_do_not_lock_the_owner_out(monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), 'client_ip_header', 'X-Real')
    _, me = register(email=f'owner-{uuid.uuid4().hex[:6]}@example.com')
    stranger = client_for()
    for _ in range(12):
        stranger.post(
            f'{API}/auth/login',
            json={'email': me['email'], 'password': 'guess'},
            headers={'X-Real': '203.0.113.9'},
        )
    assert (
        client_for()
        .post(
            f'{API}/auth/login',
            json={'email': me['email'], 'password': STRONG},
            headers={'X-Real': '198.51.100.7'},
        )
        .status_code
        == 200
    )
    codes = {
        stranger.post(
            f'{API}/auth/login',
            json={'email': me['email'], 'password': 'guess'},
            headers={'X-Real': f'203.0.113.{i}'},
        ).status_code
        for i in range(20, 70)
    }
    assert 429 in codes, 'many addresses still hit the cap for the account'


def test_care_list_uses_a_fixed_number_of_queries():
    class Counter(monitoring.CommandListener):
        n = 0

        def started(self, event):
            Counter.n += 1

        def succeeded(self, event):
            pass

        def failed(self, event):
            pass

    import os

    from pymongo import MongoClient

    people = [{'_id': f'load-{i}', 'name': f'P {i}'} for i in range(400)]
    db.db().intakes.insert_many(
        [
            {'_id': f'load-i-{i}', 'patient_id': f'load-{i}', 'reason': 'x', 'created_at': db.now()}
            for i in range(400)
        ]
    )
    original = db._client
    db._client = MongoClient(os.environ['MONGODB_URI'], tz_aware=True, event_listeners=[Counter()])
    try:
        out = triage.cards(people, 'demo-meera')
    finally:
        db._client.close()
        db._client = original
        db.db().intakes.delete_many({'_id': {'$regex': '^load-i-'}})
    assert len(out) == 400 and all(c['progress']['steps'][0]['state'] == 'done' for c in out)
    assert Counter.n <= 12


def test_unregistered_login_is_explained(team):  # noqa: F811
    email = f'desk-{uuid.uuid4().hex[:8]}@example.com'
    new_patient(team['desk'], 'Desk First', email=email)
    res = client_for().post(
        f'{API}/auth/register',
        json=signup(email, name='Desk First'),
    )
    told = [m['text'] for m in mail.OUTBOX if m['to'] == email]
    assert res.status_code == 201 and 'record' not in res.text
    assert any('front desk' in text for text in told), 'told by email, not on screen'
    assert (
        client_for().post(f'{API}/auth/login', json={'email': email, 'password': 'anything'}).status_code
        == 401
    )


def test_removed_staff_lose_the_live_stream(team):  # noqa: F811
    """The stream checks the session it was opened with; this is the check it makes."""
    helper, me = join(team['owner'], 'nurse', 'Leaving Soon')
    row = db.db().sessions.find_one({'user_id': me['id']})
    assert row
    team['owner'].post(f'{API}/staff/{me["id"]}/deactivate')
    assert not db.db().sessions.find_one({'_id': row['_id']})
    assert cache.r().get(cache.key('session', row['_id'])) is None
    assert helper.get(f'{API}/events').status_code == 401


def test_nobody_else_reads_a_patient_through_ids(team):  # noqa: F811
    """Every patient route refuses a stranger of each kind."""
    pid = new_patient(team['desk'], 'Not Yours')['id']
    stranger, _ = register()
    other_doctor, _ = register('clinic', clinic_name='Far Clinic')
    areas = [
        'overview',
        'intake',
        'records',
        'brief',
        'medications',
        'allergies',
        'vitals',
        'instructions',
        'tasks',
        'conversations',
        'activity',
        'export',
        'appointments',
        'encounters',
        'invoices',
        'access-log',
    ]
    for who in (stranger, other_doctor):
        got = {a: who.get(f'{API}/patients/{pid}/{a}').status_code for a in areas}
        assert set(got.values()) == {403}, json.dumps(got)


def _pdf(side: int) -> bytes:
    """A valid one-page PDF, a few hundred bytes long, whose page is `side` points wide and tall."""
    objects = [
        b'<</Type/Catalog/Pages 2 0 R>>',
        b'<</Type/Pages/Kids[3 0 R]/Count 1>>',
        f'<</Type/Page/Parent 2 0 R/MediaBox[0 0 {side} {side}]>>'.encode(),
    ]
    out, offsets = b'%PDF-1.4\n', []
    for i, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += f'{i} 0 obj'.encode() + body + b'endobj\n'
    table = b''.join(f'{o:010d} 00000 n \n'.encode() for o in offsets)
    return (
        out
        + b'xref\n0 4\n0000000000 65535 f \n'
        + table
        + f'trailer<</Size 4/Root 1 0 R>>\nstartxref\n{len(out)}\n%%EOF'.encode()
    )


def test_a_tiny_pdf_with_a_huge_page_is_not_rendered_at_full_size():
    import pdfplumber

    from app.services.extraction import MAX_PIXELS, page_resolution

    for side in (612, 4000, 14400):
        with pdfplumber.open(io.BytesIO(_pdf(side))) as pdf:
            page = pdf.pages[0]
            assert (side / 72 * page_resolution(page)) ** 2 <= MAX_PIXELS * 1.01


def test_uploads_are_read_in_a_process_without_secrets(monkeypatch):
    import subprocess

    seen = {}
    real = subprocess.run

    def spy(*args, **kwargs):
        seen.update(kwargs['env'])
        return real(*args, **kwargs)

    monkeypatch.setattr(uploads.subprocess, 'run', spy)
    text, media, _ = uploads.read_isolated('Haemoglobin 9.8 g/dL — हीमोग्लोबिन'.encode(), 'report.txt', None)
    assert media == 'text/plain' and 'हीमोग्लोबिन' in text
    assert not [k for k in seen if 'MONGO' in k or 'REDIS' in k or 'PASSWORD' in k or 'KEY' in k]


def test_a_broken_file_gets_a_plain_message():
    with pytest.raises(ValueError, match='could not read|Use a PNG'):
        uploads.read_isolated(b'\x89PNG\r\n\x1a\n' + b'\x00' * 64, 'scan.png', None)


@pytest.mark.parametrize('name', ['scan.png', 'scan.jpg', 'scan.tiff', 'scan.pdf', 'scan.txt'])
def test_a_crafted_tiff_is_never_opened(name):
    """scripts/audit_python.py relies on this: some Pillow problems need a TIFF."""
    tiff = io.BytesIO()
    Image.new('I', (4, 4), -(2**31)).save(tiff, 'TIFF')
    with pytest.raises(ValueError):
        uploads.read_isolated(tiff.getvalue(), name, None)


def test_oversized_bodies_are_refused_even_without_a_declared_length(doctor):
    big = b'{"email":"' + b'a' * (600 * 1024) + b'"}'
    assert (
        client_for()
        .post(f'{API}/auth/login', content=big, headers={'Content-Type': 'application/json'})
        .status_code
        == 413
    )
    chunks = (big[i : i + 65536] for i in range(0, len(big), 65536))
    assert (
        client_for()
        .post(f'{API}/auth/login', content=chunks, headers={'Content-Type': 'application/json'})
        .status_code
        == 413
    )
    assert (
        doctor.post(
            f'{API}/patients/demo-asha/records', files={'file': ('big.txt', b'a' * (16 * 1024 * 1024))}
        ).status_code
        == 413
    )


def test_writes_from_another_site_are_refused(doctor):
    for headers in (
        {'Origin': 'https://evil.example'},
        {'Origin': 'null'},
        {'Sec-Fetch-Site': 'cross-site'},
        {'Origin': 'http://testserver.evil.example'},
    ):
        assert doctor.post(f'{API}/auth/logout', headers=headers).status_code == 403, headers
    assert doctor.get(f'{API}/me').status_code == 200


def test_secret_links_stay_out_of_the_log(caplog):
    import logging

    with caplog.at_level(logging.INFO, logger='healthbridge'):
        client_for().get(f'{API}/invitations/lookup/very-secret-token')
    paths = [r.path for r in caplog.records if hasattr(r, 'path')]
    assert paths and not any('very-secret-token' in p for p in paths)


def test_unknown_and_known_emails_take_the_same_work(monkeypatch):
    from app.core import security

    calls = []
    real = security._scrypt
    monkeypatch.setattr(security, '_scrypt', lambda *a: calls.append(1) or real(*a))
    for email in ('nobody-here@example.com', 'doctor@healthbridge.demo'):
        calls.clear()
        res = client_for().post(f'{API}/auth/login', json={'email': email, 'password': 'wrong-password'})
        assert res.status_code == 401 and len(calls) == 1, email


def test_guessable_passwords_are_refused():
    from app.core.security import password_problem

    for bad in (
        'short',
        'alllowercase',
        'Password123!',
        '1234567890',
        'aaaaaaaaaa1',
        'Healthbridge@2026',
        'qwertyuiop',
    ):
        assert password_problem(bad), bad
    assert password_problem('Priya.1990!!', 'Priya Nair', 'x@example.com')
    for good in (STRONG, 'purple kettle on monday', 'Tr4ins-at-dawn'):
        assert password_problem(good) is None, good


def test_every_staff_read_is_in_the_patients_access_log(team):  # noqa: F811
    desk, nurse, doctor = team['desk'], team['nurse'], team['doctor']
    email = f'log-{uuid.uuid4().hex[:8]}@example.com'
    patient = new_patient(desk, 'Watches Access', email=email)
    token = desk.post(f'{API}/directory/{patient["id"]}/invite').json()['url'].rsplit('/', 1)[1]
    me = client_for()
    finish(
        me,
        me.post(f'{API}/auth/register', json=signup(email, name='Watches Access', invitation=token)),
        email,
    )

    assert nurse.get(f'{API}/patients/{patient["id"]}/medications').status_code == 200
    arrive(team, patient)
    assert doctor.get(f'{API}/patients/{patient["id"]}/records').status_code == 200
    assert me.get(f'{API}/patients/{patient["id"]}/records').status_code == 200

    seen = {
        (v['user']['role'], v['what']) for v in me.get(f'{API}/patients/{patient["id"]}/access-log').json()
    }
    assert ('nurse', 'medicines, allergies and readings') in seen
    assert ('clinician', 'chart') in seen
    assert not any(role == 'patient' for role, _ in seen)


def test_two_processes_may_prepare_the_database_at_once(monkeypatch):
    """Each believes that nothing exists yet, as when the API and the worker start on an empty database."""
    monkeypatch.setattr(type(db.db()), 'list_collection_names', lambda *args, **kwargs: [])
    db.ensure_indexes()
