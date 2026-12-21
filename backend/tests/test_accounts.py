import uuid

from conftest import STRONG, client_for, register

from app.services import mail

API = '/api/v1'


def test_health_and_readiness(lifespan):
    assert lifespan.get(f'{API}/health').json() == {'status': 'ok'}
    ready = lifespan.get(f'{API}/ready').json()
    assert ready['status'] == 'ready'
    assert ready['checks']['mongodb']['ok'] and ready['checks']['redis']['ok']


def test_demo_accounts_listed_without_extras(lifespan):
    accounts = lifespan.get(f'{API}/demo-accounts').json()
    assert [a['role'] for a in accounts] == ['admin', 'clinician', 'reception', 'nurse', 'lab', 'patient']


def test_login_rejects_wrong_password_and_rate_limits(lifespan):
    c = client_for()
    for _ in range(8):
        assert (
            c.post(
                f'{API}/auth/login', json={'email': 'doctor@healthbridge.demo', 'password': 'nope'}
            ).status_code
            == 401
        )
    blocked = c.post(f'{API}/auth/login', json={'email': 'doctor@healthbridge.demo', 'password': 'nope'})
    assert blocked.status_code == 429
    assert blocked.json()['code'] == 'rate_limited'


def test_me_requires_session():
    res = client_for().get(f'{API}/me')
    assert res.status_code == 401
    assert res.json()['code'] == 'unauthenticated'


def test_register_validates_and_rejects_duplicates():
    c = client_for()
    weak = c.post(
        f'{API}/auth/register',
        json={'account_type': 'patient', 'name': 'Ravi', 'email': 'ravi@example.com', 'password': 'short'},
    )
    assert weak.status_code == 422
    assert 'password' in weak.json()['fields']
    bad_email = c.post(
        f'{API}/auth/register',
        json={'account_type': 'patient', 'name': 'Ravi', 'email': 'ravi@', 'password': STRONG},
    )
    assert bad_email.json()['fields']['email'] == 'Enter a valid email address.'
    patient, me = register(email='ravi.k@example.com', name='Ravi Kumar')
    assert me['role'] == 'patient' and me['initials'] == 'RK'
    dup = client_for().post(
        f'{API}/auth/register',
        json={'account_type': 'patient', 'name': 'Ravi', 'email': 'RAVI.K@example.com', 'password': STRONG},
    )
    assert dup.status_code == 201 and dup.json()['step'] == 'register', (
        'the answer does not reveal that the address is taken'
    )
    assert mail.OUTBOX[-1]['to'] == 'ravi.k@example.com' and mail.OUTBOX[-1]['code'] is None


def test_clinic_registration_creates_organisation():
    clinic, me = register(
        'clinic',
        clinic_name='Banyan Family Practice',
        city='Mysuru',
        specialty='Family medicine',
        name='Dr. Anil Rao',
    )
    assert me['role'] == 'clinician'
    assert me['organization']['name'] == 'Banyan Family Practice'
    assert clinic.get(f'{API}/patients').json() == []
    assert clinic.get(f'{API}/today').json()['counts']['patients'] == 0


def test_profile_update_and_cache_refresh():
    c, me = register(name='Meenal Joshi')
    res = c.patch(
        f'{API}/me',
        json={
            'name': 'Meenal  S. Joshi',
            'date_of_birth': '1990-02-01',
            'language': 'mr',
            'phone': '+91 90000 00000',
        },
    )
    assert res.status_code == 200
    assert res.json()['name'] == 'Meenal S. Joshi' and res.json()['language'] == 'mr'
    assert c.get(f'{API}/me').json()['date_of_birth'] == '1990-02-01'
    assert c.patch(f'{API}/me', json={'date_of_birth': '2999-01-01'}).status_code == 422


def test_password_change_ends_other_sessions():
    email = f'pw-{uuid.uuid4().hex[:6]}@example.com'
    first, _ = register(email=email)
    second = client_for(email, STRONG)
    assert len(first.get(f'{API}/me/sessions').json()) == 2
    wrong = first.post(
        f'{API}/me/password', json={'current_password': 'not-it', 'new_password': 'Another-Lantern-77'}
    )
    assert wrong.status_code == 422
    ok = first.post(
        f'{API}/me/password', json={'current_password': STRONG, 'new_password': 'Another-Lantern-77'}
    )
    assert ok.status_code == 200
    assert second.get(f'{API}/me').status_code == 401
    assert first.get(f'{API}/me').status_code == 200


def test_revoke_other_sessions_and_logout():
    email = f's-{uuid.uuid4().hex[:6]}@example.com'
    a, _ = register(email=email)
    b = client_for(email, STRONG)
    sessions = a.get(f'{API}/me/sessions').json()
    other = next(s for s in sessions if not s['current'])
    assert a.delete(f'{API}/me/sessions/{other["id"]}').status_code == 200
    assert b.get(f'{API}/me').status_code == 401
    assert a.post(f'{API}/auth/logout').status_code == 200
    assert a.get(f'{API}/me').status_code == 401


def test_demo_accounts_are_locked(doctor):
    res = doctor.post(
        f'{API}/me/password',
        json={'current_password': 'BridgeDemo2026!', 'new_password': 'Another-Lantern-77'},
    )
    assert res.status_code == 403 and res.json()['code'] == 'demo_locked'
    assert doctor.request('DELETE', f'{API}/me', json={'password': 'BridgeDemo2026!'}).status_code == 403


def test_delete_account_erases_patient_data():
    c, me = register()
    c.put(f'{API}/patients/{me["id"]}/intake', json={'reason': 'Headaches every evening'})
    assert c.request('DELETE', f'{API}/me', json={'password': 'wrong'}).status_code == 422
    assert c.request('DELETE', f'{API}/me', json={'password': STRONG}).status_code == 200
    assert (
        client_for().post(f'{API}/auth/login', json={'email': me['email'], 'password': STRONG}).status_code
        == 401
    )


def test_foreign_origin_blocked_for_writes():
    res = client_for().post(
        f'{API}/auth/login',
        json={'email': 'a@b.co', 'password': 'x'},
        headers={'Origin': 'https://evil.example'},
    )
    assert res.status_code == 403 and res.json()['code'] == 'bad_origin'


def test_invitation_flow():
    clinic, doc = register('clinic', name='Dr. Kavya Nair')
    email = f'invitee-{uuid.uuid4().hex[:6]}@example.com'
    inv = clinic.post(f'{API}/invitations', json={'email': email, 'name': 'Sunil'})
    assert inv.status_code == 201
    token = inv.json()['url'].rsplit('/', 1)[1]
    info = client_for().get(f'{API}/invitations/lookup/{token}').json()
    assert info['valid'] and info['clinician'] == 'Dr. Kavya Nair' and info['email'] == email
    wrong = client_for().post(
        f'{API}/auth/register',
        json={
            'account_type': 'patient',
            'name': 'Other',
            'email': 'other@example.com',
            'password': STRONG,
            'invitation': token,
        },
    )
    assert wrong.status_code == 422 and wrong.json()['code'] == 'invitation_email'
    patient, me = register(email=email, name='Sunil Das', invitation=token)
    assert [p['patient']['id'] for p in clinic.get(f'{API}/patients').json()] == [me['id']]
    assert clinic.get(f'{API}/notifications').json()['unread'] == 1
    reused = client_for().post(
        f'{API}/auth/register',
        json={
            'account_type': 'patient',
            'name': 'Late',
            'email': email.replace('invitee', 'late'),
            'password': STRONG,
            'invitation': token,
        },
    )
    assert reused.status_code == 422
    listed = clinic.get(f'{API}/invitations').json()
    assert listed[0]['status'] == 'accepted'


def test_existing_patient_accepts_invitation_and_revoke():
    clinic, _ = register('clinic')
    patient, me = register()
    inv = clinic.post(f'{API}/invitations', json={'email': me['email']}).json()
    token = inv['url'].rsplit('/', 1)[1]
    assert patient.post(f'{API}/invitations/accept', json={'token': token}).status_code == 200
    assert clinic.post(f'{API}/invitations', json={'email': me['email']}).status_code == 409
    second = clinic.post(f'{API}/invitations', json={'email': 'someone.else@example.com'}).json()
    assert clinic.delete(f'{API}/invitations/{second["id"]}').status_code == 200
    assert (
        client_for().get(f'{API}/invitations/lookup/{second["url"].rsplit("/", 1)[1]}').json()['valid']
        is False
    )
