"""The shared demo clinic."""

from datetime import timedelta

import pytest
from conftest import STRONG, client_for, register

from app import demo
from app.core import clock, db
from app.core.config import get_settings

API = '/api/v1'


def test_every_demo_role_opens_without_a_password(lifespan):
    offered = lifespan.get(f'{API}/demo/roles').json()
    assert [r['role'] for r in offered] == ['admin', 'clinician', 'reception', 'nurse', 'lab', 'patient']
    assert all(set(r) == {'role', 'label', 'name'} for r in offered), 'nothing to sign in with is published'
    for role in offered:
        visitor = client_for()
        me = visitor.post(f'{API}/demo/session', json={'role': role['role']}).json()
        assert me['is_demo'] and me['role'] == role['role'] and me['name'] == role['name']
        assert visitor.get(f'{API}/me').json()['id'] == me['id']


def test_demo_can_be_switched_off(lifespan, monkeypatch):
    monkeypatch.setattr(get_settings(), 'demo_enabled', False)
    assert lifespan.get(f'{API}/demo/roles').json() == []
    refused = client_for().post(f'{API}/demo/session', json={'role': 'admin'})
    assert refused.status_code == 404 and refused.json()['code'] == 'demo_off'


def test_demo_accounts_are_locked(doctor):
    res = doctor.post(
        f'{API}/me/password',
        json={'current_password': STRONG, 'new_password': 'Another-Lantern-77'},
    )
    assert res.status_code == 403 and res.json()['code'] == 'demo_locked'
    assert doctor.request('DELETE', f'{API}/me', json={'password': STRONG}).status_code == 403


def test_demo_accounts_have_no_password_to_sign_in_with():
    demo_user = db.db().users.find_one({'email': 'arjun@healthbridge.demo'})
    assert demo_user['password_hash'], 'counts as having a login, so the front desk cannot hand it over'
    assert (
        client_for()
        .post(f'{API}/auth/login', json={'email': demo_user['email'], 'password': 'BridgeDemo2026!'})
        .json()['code']
        == 'bad_credentials'
    )


def test_demo_clinic_is_alive_and_protected():
    admin = client_for('admin@healthbridge.demo')
    assert admin.get(f'{API}/reports').json()['visits']['seen'] > 100
    assert admin.post(f'{API}/staff/demo-anitha/deactivate').json()['code'] == 'demo_locked'
    queue = client_for('frontdesk@healthbridge.demo').get(f'{API}/queue').json()
    assert {e['status'] for e in queue['encounters']} >= {'waiting', 'ready', 'in_consult', 'completed'}
    assert {o['status'] for o in client_for('lab@healthbridge.demo').get(f'{API}/lab/orders').json()} == {
        'ordered',
        'collected',
        'resulted',
    }
    assert client_for('nurse@healthbridge.demo').get(f'{API}/queue').status_code == 200


def test_nobody_real_can_be_brought_into_the_demo_clinic():
    """Every visitor can open the demo, so a real person's record there would be public."""
    guest = {'email': 'real.person@example.com', 'name': 'Real Person'}
    desk = client_for('frontdesk@healthbridge.demo')
    walk_in = desk.post(f'{API}/directory', json={'name': 'Real Person', 'phone': '9876501234'}).json()
    desk.patch(f'{API}/directory/{walk_in["id"]}', json={**guest, 'phone': '9876501234'})
    tries = [
        client_for('doctor@healthbridge.demo').post(f'{API}/invitations', json=guest),
        client_for('admin@healthbridge.demo').post(
            f'{API}/staff/invitations', json={**guest, 'role': 'nurse'}
        ),
        desk.post(f'{API}/directory/{walk_in["id"]}/invite'),
    ]
    assert [(r.status_code, r.json()['code']) for r in tries] == [(403, 'demo_locked')] * 3
    assert not db.db().invitations.find_one({'email': guest['email']})

    _, member = register()
    asked = client_for('admin@healthbridge.demo').post(
        f'{API}/staff/invitations', json={'email': member['email'], 'name': 'Curious', 'role': 'nurse'}
    )
    assert asked.json()['code'] == 'demo_locked', 'the demo must not tell visitors who has an account'


def test_demo_rebuilds_on_a_new_day_and_leaves_real_clinics_alone():
    _, owner = register('clinic')
    clinic_id = owner['organization']['id']
    db.db().allergies.insert_one(
        {'_id': 'left-by-a-visitor', 'patient_id': 'demo-asha', 'substance': 'Everything'}
    )
    assert demo.ensure() is False, 'same day, nothing to do'
    db.db().organizations.update_one({'_id': demo.CLINIC_ID}, {'$set': {'demo_day': 'an earlier day'}})
    assert demo.ensure() is True
    assert not db.db().allergies.find_one({'_id': 'left-by-a-visitor'})
    assert db.db().users.find_one({'_id': owner['id']})
    assert db.db().services.count_documents({'org_id': clinic_id})


@pytest.mark.parametrize(
    'collection, field', [('records', 'date'), ('medications', 'started_on'), ('encounters', 'day')]
)
def test_demo_dates_follow_the_calendar(collection, field):
    today = clock.today()
    patients = [u['_id'] for u in db.db().users.find({'is_demo': True}, {'_id': 1})]
    dates = [
        row[field]
        for row in db.db()[collection].find({'patient_id': {'$in': patients}, field: {'$ne': None}})
    ]
    assert dates and max(dates) <= today.isoformat(), 'nothing is dated in the future'
    assert max(dates) >= (today - timedelta(days=21)).isoformat(), 'and something happened lately'
