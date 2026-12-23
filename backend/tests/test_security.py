"""One-time codes, two-step sign-in, password reset and sessions, including attempts to get around them."""

import re
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest
from conftest import STRONG, client_for, code_for, finish, register, signup
from test_clinic import join

from app.core import cache, db
from app.core.config import Settings, get_settings
from app.services import mail, two_step

API = '/api/v1'


def address(name='person'):
    return f'{name}-{uuid.uuid4().hex[:8]}@example.com'


def wrong(code):
    return f'{(int(code) + 1) % 10**6:06d}'


@pytest.fixture(autouse=True)
def still_clock(monkeypatch):
    """A test that makes a code just before the half minute and uses it just after would fail by chance."""
    now = two_step.current_step()
    monkeypatch.setattr(two_step, 'current_step', lambda: now)


def app_code(secret, ahead=0):
    return two_step.totp(secret, two_step.current_step() + ahead)


def protected(kind='patient', **extra):
    """An account with two-step sign-in on. Returns the client, email, secret and recovery codes."""
    client, me = register(kind, **extra)
    secret = client.post(f'{API}/me/two-step/begin', json={}).json()['secret']
    # The previous step's code is used here so that tests can go on to use the current one.
    res = client.post(f'{API}/me/two-step/enable', json={'code': app_code(secret, -1)})
    assert res.status_code == 200, res.text
    return client, me['email'], secret, res.json()['recovery_codes']


# ---------- Email codes ----------


def test_no_account_exists_until_the_code_is_entered():
    email, c = address(), client_for()
    res = c.post(f'{API}/auth/register', json=signup(email))
    assert res.json()['step'] == 'register' and email not in res.text
    assert not db.db().users.find_one({'email': email}) and c.get(f'{API}/me').status_code == 401
    assert c.post(f'{API}/auth/code', json={'code': wrong(code_for(email))}).status_code == 422
    assert c.post(f'{API}/auth/code', json={'code': code_for(email)}).status_code == 200
    assert (
        db.db().users.find_one({'email': email})['email_verified_at']
        and c.get(f'{API}/me').status_code == 200
    )


def test_codes_and_passwords_are_not_stored_readably():
    email, c = address(), client_for()
    c.post(f'{API}/auth/register', json=signup(email))
    stored = str(db.db().challenges.find_one({'email': email}))
    assert code_for(email) not in re.findall(r'\b\d{6}\b', stored) and STRONG not in stored


def test_five_wrong_codes_end_the_attempt_even_for_the_right_code():
    email, c = address(), client_for()
    c.post(f'{API}/auth/register', json=signup(email))
    right = code_for(email)
    answers = [c.post(f'{API}/auth/code', json={'code': wrong(right)}).status_code for _ in range(5)]
    assert answers == [422] * 4 + [410]
    assert c.post(f'{API}/auth/code', json={'code': right}).status_code == 410


def test_starting_over_does_not_give_endless_guesses():
    email = address()
    register(email=email)
    seen = []
    for _ in range(4):
        c = client_for()
        if c.post(f'{API}/auth/login', json={'email': email, 'password': STRONG}).status_code != 200:
            break
        seen += [
            c.post(f'{API}/auth/code', json={'code': wrong(code_for(email))}).status_code for _ in range(4)
        ]
    assert seen.count(422) <= 12 and 429 in seen


def test_a_code_works_once_even_when_sent_twice_at_the_same_moment():
    email = address()
    register(email=email)
    c = client_for()
    c.post(f'{API}/auth/login', json={'email': email, 'password': STRONG})
    code, jar = code_for(email), dict(c.cookies)

    def attempt(_):
        other = client_for()
        return other.post(
            f'{API}/auth/code',
            json={'code': code},
            headers={'Cookie': '; '.join(f'{k}={v}' for k, v in jar.items())},
        ).status_code

    with ThreadPoolExecutor(6) as pool:
        assert sorted(pool.map(attempt, range(6)))[:2] == [200, 410]


def test_a_code_is_useless_without_the_browser_that_asked():
    email = address()
    register(email=email)
    client_for().post(f'{API}/auth/login', json={'email': email, 'password': STRONG})
    stranger = client_for()
    assert stranger.post(f'{API}/auth/code', json={'code': code_for(email)}).status_code == 410
    stranger.post(f'{API}/auth/forgot', json={'email': address()})
    assert stranger.post(f'{API}/auth/code', json={'code': code_for(email)}).status_code == 410, (
        'a reset challenge cannot be spent on signing in'
    )


def test_expired_codes_and_resending():
    email, c = address(), client_for()
    c.post(f'{API}/auth/register', json=signup(email))
    first = code_for(email)
    assert c.post(f'{API}/auth/code/resend').status_code == 429, 'half a minute between codes'
    db.db().challenges.update_one({'email': email}, {'$set': {'sent_at': db.now() - timedelta(minutes=1)}})
    assert c.post(f'{API}/auth/code/resend').status_code == 200
    second = code_for(email)
    if first != second:
        assert c.post(f'{API}/auth/code', json={'code': first}).status_code == 422, (
            'only the newest code counts'
        )
    db.db().challenges.update_one({'email': email}, {'$set': {'expires_at': db.now() - timedelta(seconds=1)}})
    assert c.post(f'{API}/auth/code', json={'code': second}).status_code == 410


def test_remembered_devices_skip_the_code_until_the_password_changes():
    email = address()
    first, _ = register(email=email)
    c = client_for()
    finish(c, c.post(f'{API}/auth/login', json={'email': email, 'password': STRONG}), email, remember=True)
    c.post(f'{API}/auth/logout')
    assert 'step' not in c.post(f'{API}/auth/login', json={'email': email, 'password': STRONG}).json()
    other = address('other')
    register(email=other)
    assert c.post(f'{API}/auth/login', json={'email': other, 'password': STRONG}).json()['step'] == 'login', (
        'only for the person who ticked the box'
    )
    first.post(f'{API}/me/password', json={'current_password': STRONG, 'new_password': 'Another-Lantern-77'})
    assert (
        c.post(f'{API}/auth/login', json={'email': email, 'password': 'Another-Lantern-77'}).json()['step']
        == 'login'
    )


# ---------- Password reset ----------


def test_reset_changes_the_password_and_signs_every_device_out():
    email = address()
    old, _ = register(email=email)
    c = client_for()
    c.post(f'{API}/auth/forgot', json={'email': email})
    code = code_for(email)
    assert c.post(f'{API}/auth/reset', json={'code': code, 'password': 'short'}).status_code == 422, (
        'a weak password does not use up the code'
    )
    assert (
        c.post(f'{API}/auth/reset', json={'code': code, 'password': 'New-Harbour-Light-9'}).status_code == 200
    )
    assert old.get(f'{API}/me').status_code == 401 and c.get(f'{API}/me').status_code == 401
    assert (
        client_for().post(f'{API}/auth/login', json={'email': email, 'password': STRONG}).status_code == 401
    )
    assert client_for(email, 'New-Harbour-Light-9').get(f'{API}/me').status_code == 200
    assert mail.OUTBOX and any(m['to'] == email and 'was changed' in m['text'] for m in mail.OUTBOX)


def test_reset_does_not_reveal_who_has_an_account():
    known, unknown = address(), address('nobody')
    register(email=known)
    mail.OUTBOX.clear()
    answers = [client_for().post(f'{API}/auth/forgot', json={'email': e}) for e in (known, unknown)]
    bodies = [{k: v for k, v in a.json().items() if k != 'to'} for a in answers]
    assert bodies[0] == bodies[1] and answers[0].status_code == answers[1].status_code
    assert [m['to'] for m in mail.OUTBOX] == [known]
    c = client_for()
    c.post(f'{API}/auth/forgot', json={'email': unknown})
    row = db.db().challenges.find_one({'email': unknown}, sort=[('created_at', -1)])
    assert (
        row['decoy']
        and c.post(f'{API}/auth/reset', json={'code': '000000', 'password': 'New-Harbour-Light-9'}).json()[
            'code'
        ]
        == 'bad_code'
    )


def test_reset_does_not_get_past_two_step():
    _, email, secret, _ = protected()
    c = client_for()
    c.post(f'{API}/auth/forgot', json={'email': email})
    c.post(f'{API}/auth/reset', json={'code': code_for(email), 'password': 'New-Harbour-Light-9'})
    assert (
        c.post(f'{API}/auth/login', json={'email': email, 'password': 'New-Harbour-Light-9'}).json()['method']
        == 'app'
    )


def test_one_address_cannot_be_flooded_with_email():
    email = address('victim')
    codes = [client_for().post(f'{API}/auth/forgot', json={'email': email}).status_code for _ in range(12)]
    assert codes.count(200) == 8 and codes[-1] == 429


# ---------- Authenticator app ----------


def test_codes_match_the_published_standard():
    secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'  # RFC 6238, appendix B
    for at, expected in (
        (59, '287082'),
        (1111111109, '081804'),
        (1234567890, '005924'),
        (2000000000, '279037'),
    ):
        assert two_step.totp(secret, at // 30) == expected


def test_signing_in_with_the_app():
    _, email, secret, _ = protected()
    c = client_for()
    asked = c.post(f'{API}/auth/login', json={'email': email, 'password': STRONG}).json()
    assert asked['method'] == 'app' and asked['to'] is None and c.get(f'{API}/me').status_code == 401
    assert c.get(f'{API}/auth/code').json()['method'] == 'app', 'reloading keeps the place'
    code = app_code(secret)
    assert c.post(f'{API}/auth/code', json={'code': code}).status_code == 200
    again = client_for()
    again.post(f'{API}/auth/login', json={'email': email, 'password': STRONG})
    assert again.post(f'{API}/auth/code', json={'code': code}).status_code == 422, (
        'someone who saw the code cannot use it again'
    )


def test_recovery_codes_work_once_each():
    _, email, _, recovery = protected()
    assert len(set(recovery)) == 10
    c = client_for()
    c.post(f'{API}/auth/login', json={'email': email, 'password': STRONG})
    assert c.post(f'{API}/auth/code', json={'code': recovery[0].lower()}).status_code == 200
    assert c.get(f'{API}/me/two-step').json()['recovery_left'] == 9
    again = client_for()
    again.post(f'{API}/auth/login', json={'email': email, 'password': STRONG})
    assert again.post(f'{API}/auth/code', json={'code': recovery[0]}).status_code == 422


def test_secrets_are_encrypted_and_never_sent_back():
    client, email, secret, recovery = protected()
    row = db.db().users.find_one({'email': email})
    assert secret not in str(row) and recovery[0].replace('-', '') not in str(row)
    pid = client.get(f'{API}/me').json()['id']
    for path in ('/me', '/me/two-step', f'/patients/{pid}/export', f'/patients/{pid}/overview'):
        body = client.get(API + path).text
        assert (
            row['two_step']['secret'] not in body
            and 'password_hash' not in body
            and row['two_step']['recovery'][0] not in body
        ), path
    from app.core.crypto import unseal

    assert unseal(row['two_step']['secret'], 'someone-else') is None, (
        'a copied secret does not work on another account'
    )


def test_turning_it_off_needs_the_password_and_a_code():
    client, _, secret, recovery = protected()
    assert (
        client.post(
            f'{API}/me/two-step/disable', json={'password': 'wrong-one-here', 'code': app_code(secret)}
        ).status_code
        == 422
    )
    assert (
        client.post(f'{API}/me/two-step/disable', json={'password': STRONG, 'code': '000000'}).status_code
        == 422
    )
    fresh = client.post(
        f'{API}/me/two-step/recovery-codes', json={'password': STRONG, 'code': recovery[0]}
    ).json()['recovery_codes']
    assert (
        client.post(f'{API}/me/two-step/disable', json={'password': STRONG, 'code': recovery[1]}).status_code
        == 422
    ), 'old codes stop working'
    assert (
        client.post(f'{API}/me/two-step/disable', json={'password': STRONG, 'code': fresh[0]}).status_code
        == 200
    )
    assert client.get(f'{API}/me').json()['two_step'] is False


def test_an_unlocked_computer_is_not_enough_to_add_a_phone():
    client, me = register()
    db.db().sessions.update_many(
        {'user_id': me['id']}, {'$set': {'created_at': db.now() - timedelta(minutes=30)}}
    )
    assert client.post(f'{API}/me/two-step/begin', json={}).json()['code'] == 'password_needed'
    assert client.post(f'{API}/me/two-step/begin', json={'password': 'not-the-password'}).status_code == 422
    assert client.post(f'{API}/me/two-step/begin', json={'password': STRONG}).status_code == 200


def test_a_stranger_cannot_use_up_someones_sign_in_codes():
    """Knowing an address is enough to ask for a password reset, but must not keep its owner out."""
    _, me = register()
    answers = []
    for _ in range(12):
        stranger = client_for()
        answers.append(stranger.post(f'{API}/auth/forgot', json={'email': me['email']}).status_code)
        for _ in range(5):
            stranger.post(f'{API}/auth/code', json={'code': '000000'})
            stranger.post(f'{API}/auth/reset', json={'code': '000000', 'password': 'New-Harbour-Light-9'})
    client_for(me['email'])  # signs in with an emailed code, as usual
    assert answers.count(429) == 4, 'and the stranger is stopped after eight emails'


def test_an_unfinished_code_does_not_wait_for_the_next_person():
    """Clinic computers are shared: nobody should be shown whose code was asked for before them."""
    _, me = register()
    for leave in ('demo', 'sign out'):
        shared = client_for()
        login = {'email': me['email'], 'password': STRONG}
        assert shared.post(f'{API}/auth/login', json=login).json()['step'] == 'login'
        assert shared.get(f'{API}/auth/code').json()
        if leave == 'demo':
            assert shared.post(f'{API}/demo/session', json={'role': 'nurse'}).status_code == 200
        else:
            shared.post(f'{API}/auth/logout')
        assert shared.get(f'{API}/auth/code').json() is None


def test_clinics_can_require_it_and_reset_a_lost_phone():
    owner, _, _, recovery = protected('clinic', clinic_name='Careful Clinic')
    profile = owner.get(f'{API}/clinic').json()
    body = {k: profile[k] for k in ('name', 'city', 'address', 'phone', 'registration_no', 'departments')}
    nurse, me = join(owner, 'nurse', 'New Nurse')
    assert nurse.get(f'{API}/queue').status_code == 200
    assert owner.put(f'{API}/clinic', json={**body, 'require_two_step': True}).status_code == 200
    for method, path in (
        ('GET', '/queue'),
        ('GET', '/directory'),
        ('GET', '/events'),
        ('PATCH', '/me'),
        ('GET', '/me/sessions'),
    ):
        assert (
            nurse.request(method, API + path, json={} if method == 'PATCH' else None).json()['code']
            == 'two_step_setup'
        ), path
    assert nurse.get(f'{API}/me').json()['two_step_required']
    secret = nurse.post(f'{API}/me/two-step/begin', json={}).json()['secret']
    assert nurse.post(f'{API}/me/two-step/enable', json={'code': app_code(secret, -1)}).status_code == 200
    assert nurse.get(f'{API}/queue').status_code == 200
    assert (
        nurse.post(
            f'{API}/me/two-step/disable', json={'password': STRONG, 'code': app_code(secret)}
        ).status_code
        == 409
    )
    assert nurse.post(f'{API}/staff/{me["id"]}/reset-two-step').status_code == 403
    assert owner.post(f'{API}/staff/{me["id"]}/reset-two-step').status_code == 200
    assert nurse.get(f'{API}/me').status_code == 401
    assert 'Two-step sign-in reset' in [
        c['action'] for c in owner.get(f'{API}/clinic/activity').json()['changes']
    ]
    other, *_ = protected('clinic', clinic_name='Other Clinic')
    assert other.post(f'{API}/staff/{me["id"]}/reset-two-step').status_code == 404


def test_new_clinics_require_it_by_default(monkeypatch):
    monkeypatch.setattr(get_settings(), 'staff_two_step_default', True)
    owner, me = register('clinic', clinic_name='Default Clinic')
    assert me['two_step_required'] and owner.get(f'{API}/clinic').json()['code'] == 'two_step_setup'


def test_demo_accounts_cannot_be_locked_by_a_visitor():
    admin = client_for('admin@healthbridge.demo')
    assert admin.post(f'{API}/me/two-step/begin', json={}).status_code == 403
    profile = admin.get(f'{API}/clinic').json()
    assert (
        admin.put(f'{API}/clinic', json={'name': profile['name'], 'require_two_step': True}).status_code
        == 403
    )
    mail.OUTBOX.clear()
    assert (
        client_for().post(f'{API}/auth/forgot', json={'email': 'admin@healthbridge.demo'}).status_code == 200
    )
    assert not mail.OUTBOX


# ---------- Sessions ----------


def test_unused_sessions_end():
    client, me = register()
    assert client.get(f'{API}/me').status_code == 200
    row = db.db().sessions.find_one({'user_id': me['id']})
    db.db().sessions.update_one(
        {'_id': row['_id']}, {'$set': {'last_seen_at': db.now() - timedelta(hours=2)}}
    )
    cache.delete(cache.key('session', row['_id']))  # what Redis does by itself after the idle limit
    assert client.get(f'{API}/me').status_code == 401


def test_using_a_session_does_not_move_its_final_end():
    client, me = register()
    row = db.db().sessions.find_one({'user_id': me['id']})
    past = db.now() - timedelta(seconds=5)
    db.db().sessions.update_one({'_id': row['_id']}, {'$set': {'expires_at': past}})
    cache.r().set(cache.key('session', row['_id']), f'{me["id"]}|{int(past.timestamp())}')
    assert client.get(f'{API}/me').status_code == 401


def test_cookies_are_locked_down(monkeypatch):
    monkeypatch.setattr(get_settings(), 'cookie_secure', True)
    res = client_for().post(f'{API}/demo/session', json={'role': 'clinician'})
    cookies = res.headers.get_list('set-cookie')
    session = next(c for c in cookies if c.startswith('__Host-hb_session='))
    assert all(part in session.split('; ') for part in ('HttpOnly', 'Secure', 'SameSite=lax', 'Path=/'))
    for cookie in cookies:
        assert 'HttpOnly' in cookie and 'Secure' in cookie and 'Domain' not in cookie
    assert 'max-age' in res.headers['strict-transport-security']


def test_only_the_website_gets_cookies_for_another_address(monkeypatch):
    monkeypatch.setattr(get_settings(), 'cookie_secure', True)

    def session_cookie(origin: str | None) -> str:
        headers = {'Origin': origin} if origin else {}
        res = client_for().post(f'{API}/demo/session', json={'role': 'clinician'}, headers=headers)
        return next((c for c in res.headers.get_list('set-cookie') if 'hb_session=' in c), '')

    website = session_cookie('http://localhost:5173').split('; ')
    assert {'SameSite=None', 'Partitioned', 'Secure', 'HttpOnly', 'Path=/'} <= set(website)
    for own in (None, 'http://testserver'):
        assert 'SameSite=lax' in session_cookie(own) and 'Partitioned' not in session_cookie(own)
    assert session_cookie('https://elsewhere.example') == ''


def test_the_website_address_may_have_a_path():
    settings = Settings(
        _env_file=None,
        cors_origins='',
        public_url='https://clinic.github.io/health-bridge/',
        render_external_url='',
    )
    assert settings.origins == ['https://clinic.github.io']


# ---------- Configuration and email ----------


def test_production_refuses_unsafe_settings():
    base = {'_env_file': None, 'environment': 'production', 'mail_provider': ''}
    assert any('SECRET_KEY' in p for p in Settings(**{**base, 'secret_key': 'short'}).problems())
    good = Settings(**{**base, 'secret_key': 'x' * 40})
    assert good.problems() == [] and good.mail_mode == 'off'
    assert len(Settings(**{**base, 'secret_key': 'x' * 40, 'mail_provider': 'brevo'}).problems()) == 2


def test_without_email_sign_up_stays_closed_but_clinic_links_work(monkeypatch):
    owner, _ = register('clinic', clinic_name='Link Clinic')
    email = address()
    token = owner.post(f'{API}/invitations', json={'email': email}).json()['url'].rsplit('/', 1)[1]
    monkeypatch.setattr(Settings, 'mail_mode', property(lambda self: 'off'))
    assert client_for().get(f'{API}/auth/options').json() == {'sign_up': False, 'password_reset': False}
    assert client_for().post(f'{API}/auth/register', json=signup(address())).json()['code'] == 'signup_closed'
    assert client_for().post(f'{API}/auth/forgot', json={'email': email}).status_code == 503
    assert (
        client_for().post(f'{API}/auth/register', json=signup(email, invitation=token)).json()['email']
        == email
    )


@pytest.mark.parametrize('provider', ['brevo', 'smtp'])
def test_mail_leaves_through_the_chosen_service(monkeypatch, provider):
    s = get_settings()
    for k, v in {
        'mail_provider': provider,
        'mail_from': 'care@clinic.example',
        'brevo_api_key': 'key-1',
        'smtp_host': 'mail.clinic.example',
        'smtp_username': 'u',
        'smtp_password': 'p',
    }.items():
        monkeypatch.setattr(s, k, v)
    sent = {}

    class Server:
        def __init__(self, host, port, timeout):
            sent.update(host=host, port=port, tls=False)

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def starttls(self, context):
            sent['tls'] = context.check_hostname

        def login(self, *_):
            assert sent['tls'], 'never send the password before encryption starts'

        def send_message(self, message):
            sent['to'], sent['body'] = message['To'], message.get_body(('plain',)).get_content()

    class Ok:
        def raise_for_status(self):
            return None

    def post(url, **kw):
        sent.update(
            url=url,
            to=kw['json']['to'][0]['email'],
            body=kw['json']['textContent'],
            key=kw['headers']['api-key'],
            html=kw['json']['htmlContent'],
        )
        return Ok()

    monkeypatch.setattr(mail.smtplib, 'SMTP', Server)
    monkeypatch.setattr(mail.httpx, 'post', post)
    mail.login_code('person@example.com', '123456')
    assert sent['to'] == 'person@example.com' and '123456' in sent['body']
    assert sent.get('url', 'https://api.brevo.com/v3/smtp/email') == 'https://api.brevo.com/v3/smtp/email'


def test_a_failing_mail_service_neither_breaks_sign_in_nor_logs_the_code(monkeypatch, caplog):
    s = get_settings()
    monkeypatch.setattr(s, 'mail_provider', 'brevo')

    def down(*_, **__):
        raise mail.httpx.ConnectError('no route')

    monkeypatch.setattr(mail.httpx, 'post', down)
    mail.login_code('person@example.com', '654321')
    assert (
        '654321' not in caplog.text
        and 'person@example.com' not in caplog.text
        and 'could not be sent' in caplog.text
    )


def test_names_cannot_smuggle_links_into_our_email():
    mail.OUTBOX.clear()
    mail.invitation(
        'x@example.com',
        'Dr. Real www.evil.example',
        'Win at http://evil.example/now\r\nBcc: all@example.com',
        'patient',
        'https://app.example/join/abc',
    )
    text = mail.OUTBOX[-1]['text']
    assert (
        'evil' not in text
        and 'Dr. Real' in text
        and '\r' not in text
        and 'https://app.example/join/abc' in text
    )
