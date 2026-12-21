import uuid

from conftest import STRONG, client_for, code_for, finish, register, signup

from app.services import mail

API = '/api/v1'


def test_health_and_readiness(lifespan):
    assert lifespan.get(f'{API}/health').json() == {'status': 'ok'}
    ready = lifespan.get(f'{API}/ready').json()
    assert ready['status'] == 'ready'
    assert ready['checks']['mongodb']['ok'] and ready['checks']['redis']['ok']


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
        json=signup('ravi@example.com', name='Ravi', password='short'),
    )
    assert weak.status_code == 422
    assert 'password' in weak.json()['fields']
    bad_email = c.post(
        f'{API}/auth/register',
        json=signup('ravi@', name='Ravi'),
    )
    assert bad_email.json()['fields']['email'] == 'Enter a valid email address.'
    patient, me = register(email='ravi.k@example.com', name='Ravi Kumar')
    assert me['role'] == 'patient' and me['initials'] == 'RK'
    dup = client_for().post(
        f'{API}/auth/register',
        json=signup('RAVI.K@example.com', name='Ravi'),
    )
    assert dup.status_code == 201 and dup.json()['step'] == 'register', (
        'the answer does not reveal that the address is taken'
    )
    assert mail.OUTBOX[-1]['to'] == 'ravi.k@example.com' and mail.OUTBOX[-1]['code'] is None


def test_a_name_of_only_spaces_is_refused():
    res = client_for().post(f'{API}/auth/register', json=signup('spaces@example.com', name='     '))
    assert res.status_code == 422
    assert 'name' in res.json()['fields']


def test_sign_up_is_limited_but_invited_staff_can_all_join_from_one_place():
    visitor = client_for()
    form = signup('crowd@example.com', accepted_terms=False)
    answers = [visitor.post(f'{API}/auth/register', json=form).status_code for _ in range(31)]
    assert answers == [422] * 30 + [429]
    assert visitor.post(f'{API}/auth/register', json={**form, 'invitation': 'x' * 43}).status_code == 422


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
    second = client_for(email)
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
    b = client_for(email)
    sessions = a.get(f'{API}/me/sessions').json()
    other = next(s for s in sessions if not s['current'])
    assert a.delete(f'{API}/me/sessions/{other["id"]}').status_code == 200
    assert b.get(f'{API}/me').status_code == 401
    assert a.post(f'{API}/auth/logout').status_code == 200
    assert a.get(f'{API}/me').status_code == 401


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
        json=signup('other@example.com', name='Other', invitation=token),
    )
    assert wrong.status_code == 422 and wrong.json()['code'] == 'invitation_email'
    patient, me = register(email=email, name='Sunil Das', invitation=token)
    assert [p['patient']['id'] for p in clinic.get(f'{API}/patients').json()] == [me['id']]
    assert clinic.get(f'{API}/notifications').json()['unread'] == 1
    reused = client_for().post(
        f'{API}/auth/register',
        json=signup(email.replace('invitee', 'late'), name='Late', invitation=token),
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


def test_changing_the_sign_in_email_needs_the_password_and_the_new_inbox():
    person, me = register(name='Moves House')
    other = client_for(me['email'])
    new = f'new-{me["email"]}'

    def ask(email: str, password: str = STRONG):
        return person.post(f'{API}/auth/email', json={'email': email, 'password': password})

    assert ask(new, 'Wrong-Password-11').json()['fields'] == {'password': 'Incorrect password.'}
    assert ask(me['email']).status_code == 422
    assert ask(new).json()['step'] == 'email'
    assert person.get(f'{API}/me').json()['email'] == me['email'], 'nothing moves before the code'
    wrong = person.post(f'{API}/auth/email/confirm', json={'code': '000000'})
    assert wrong.status_code == 422

    done = person.post(f'{API}/auth/email/confirm', json={'code': code_for(new)})
    assert done.status_code == 200 and done.json()['email'] == new
    assert person.get(f'{API}/me').status_code == 200, 'stays signed in here'
    assert other.get(f'{API}/me').status_code == 401, 'signed out elsewhere'
    old = client_for().post(f'{API}/auth/login', json={'email': me['email'], 'password': STRONG})
    assert old.status_code == 401
    assert client_for(new).get(f'{API}/me').json()['id'] == me['id']
    last = [m for m in mail.OUTBOX if m['to'] == me['email']][-1]
    assert last['subject'] == 'Your sign-in email was changed'


def test_an_address_that_is_taken_is_not_given_away():
    """The person asking sees the same answer as for a free address; only its owner is told."""
    _, owner = register(name='Has The Address')
    person, me = register(name='Wants The Address')
    asked = person.post(f'{API}/auth/email', json={'email': owner['email'], 'password': STRONG})
    free = person.post(f'{API}/auth/email', json={'email': f'free-{me["email"]}', 'password': STRONG})
    assert asked.status_code == 200 and asked.json().keys() == free.json().keys()
    told = [m for m in mail.OUTBOX if m['to'] == owner['email']][-1]
    assert told['subject'] == 'This address already has an account' and not told.get('code')


def test_an_address_taken_while_the_code_was_on_its_way_stays_with_its_owner():
    person, me = register(name='Too Slow')
    wanted = f'race-{me["email"]}'
    person.post(f'{API}/auth/email', json={'email': wanted, 'password': STRONG})
    code = code_for(wanted)
    quicker = client_for()
    assert (
        finish(quicker, quicker.post(f'{API}/auth/register', json=signup(wanted)), wanted).status_code == 200
    )
    late = person.post(f'{API}/auth/email/confirm', json={'code': code})
    assert late.status_code == 409 and late.json()['code'] == 'email_taken'
    assert person.get(f'{API}/me').json()['email'] == me['email']


def test_the_code_for_a_new_email_does_not_sign_anyone_in():
    person, me = register(name='Same Browser')
    new = f'swap-{me["email"]}'
    person.post(f'{API}/auth/email', json={'email': new, 'password': STRONG})
    assert person.post(f'{API}/auth/code', json={'code': code_for(new)}).status_code == 410
