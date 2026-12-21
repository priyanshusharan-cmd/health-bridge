"""A patient who already has an account adds the record another clinic made for them."""

import pytest
from conftest import register
from test_boundaries import EVERY_DAY
from test_clinic import arrive, close, join, new_patient

from app.core import db

API = '/api/v1'
BORN = '1980-05-05'


@pytest.fixture(scope='module')
def clinic():
    owner, me = register('clinic', name='Dr. Tara Sen', clinic_name='Neem Clinic', specialty='Medicine')
    owner.put(f'{API}/me/availability', json={'windows': EVERY_DAY})
    desk, _ = join(owner, 'reception', 'Neem Desk')
    return {'doctor': owner, 'doctor_id': me['id'], 'desk': desk, 'org': me['organization']['id']}


def account(born: str | None = BORN):
    person, me = register(name='Gita Menon')
    if born:
        person.patch(f'{API}/me', json={'date_of_birth': born})
    return person, me


def link(clinic: dict, patient_id: str) -> str:
    made = clinic['desk'].post(f'{API}/directory/{patient_id}/invite')
    assert made.status_code == 201, made.text
    return made.json()['url'].rsplit('/', 1)[1]


def add(person, token: str):
    return person.post(f'{API}/invitations/accept', json={'token': token})


def test_everything_the_clinic_wrote_moves_into_the_account(clinic):
    person, me = account()
    mine = f'{API}/patients/{me["id"]}'
    person.post(f'{mine}/allergies', json={'substance': 'Penicillin', 'severity': 'severe'})
    made = new_patient(clinic['desk'], email=me['email'], address='4 Lake Road')
    visit = arrive(clinic, made)
    close(clinic, visit)
    theirs = f'{API}/patients/{made["id"]}'
    given = clinic['doctor'].post(f'{theirs}/medications', json={'name': 'Iron', 'schedule': [1, 0, 0]})
    assert given.status_code == 201, given.text

    assert add(person, link(clinic, made['id'])).status_code == 200

    assert [v['id'] for v in person.get(f'{mine}/encounters').json()] == [visit['id']]
    assert len(person.get(f'{mine}/invoices').json()) == 1
    assert [m['name'] for m in person.get(f'{mine}/medications').json()] == ['Iron']
    assert [a['substance'] for a in person.get(f'{mine}/allergies').json()] == ['Penicillin']
    assert person.get(f'{mine}/activity').json()[0]['action'] == 'Clinic record added'

    # The clinic finds one patient, under the same number, and the doctor sees both halves
    [found] = clinic['desk'].get(f'{API}/directory', params={'q': made['mrn']}).json()['patients']
    assert found['id'] == me['id'] and found['has_login'] and found['address'] == '4 Lake Road'
    assert clinic['doctor'].get(f'{mine}/allergies').json()[0]['substance'] == 'Penicillin'
    assert clinic['doctor'].get(f'{theirs}/overview').status_code in (403, 404)
    for name in (*db.OF_PATIENT, *db.OF_CLINIC, 'notifications'):
        assert not db.db()[name].find_one({'patient_id': made['id']}), name
    assert not db.db().notifications.find_one({'link': {'$regex': made['id']}})


def test_two_peoples_records_never_mix(clinic):
    """A mother and her child often share an address. Only a matching date of birth joins two records."""
    mother, me = account()
    child = new_patient(clinic['desk'], 'Anu Menon', email=me['email'], date_of_birth='2019-02-02')
    token = link(clinic, child['id'])
    refused = add(mother, token)
    assert refused.status_code == 409 and 'does not match' in refused.json()['detail']
    assert clinic['desk'].get(f'{API}/directory/{child["id"]}').json()['name'] == 'Anu Menon'

    unsure, me = account(born=None)
    made = new_patient(clinic['desk'], email=me['email'])
    assert add(unsure, link(clinic, made['id'])).json()['code'] == 'birth_date_needed'

    person, me = account()
    made = new_patient(clinic['desk'], email=me['email'], date_of_birth=None)
    assert 'no date of birth' in add(person, link(clinic, made['id'])).json()['detail']


def test_the_link_waits_for_the_visit_and_works_once(clinic):
    person, me = account()
    made = new_patient(clinic['desk'], email=me['email'])
    token, visit = link(clinic, made['id']), arrive(clinic, made)
    assert 'in progress' in add(person, token).json()['detail']
    close(clinic, visit)
    stranger, _ = account()
    assert add(stranger, token).json()['code'] == 'invitation_email'
    assert clinic['doctor'].post(f'{API}/invitations/accept', json={'token': token}).status_code == 422
    assert add(person, token).status_code == 200
    assert add(person, token).status_code == 422


def test_someone_already_at_the_clinic_keeps_one_number_and_one_set_of_instructions(clinic):
    person, me = account()
    invited = clinic['doctor'].post(f'{API}/invitations', json={'email': me['email']}).json()['url']
    add(person, invited.rsplit('/', 1)[1])
    row = db.db().org_patients.find_one({'org_id': clinic['org'], 'patient_id': me['id']})
    made = new_patient(clinic['desk'])
    close(clinic, arrive(clinic, made))
    details = {**made, 'email': me['email'], 'date_of_birth': BORN}
    clinic['desk'].patch(f'{API}/directory/{made["id"]}', json=details)
    now = db.now()
    for owner, name in ((me['id'], 'old'), (made['id'], 'new')):
        db.db().instructions.insert_one(
            {
                '_id': f'{name}-{owner}',
                'patient_id': owner,
                'version': 1,
                'status': 'published',
                'published_at': now,
            }
        )
    assert add(person, link(clinic, made['id'])).status_code == 200

    rows = list(db.db().org_patients.find({'patient_id': me['id']}))
    assert [r['mrn'] for r in rows] == [row['mrn']]
    sets = list(db.db().instructions.find({'patient_id': me['id']}))
    assert sorted(s['version'] for s in sets) == [1, 2]
    assert [s['status'] for s in sets].count('published') == 1


def test_every_collection_about_a_patient_is_on_the_list():
    """A new collection that is not listed would be left behind when an account moves or closes."""
    about_patients = {
        name
        for name, indexes in db.INDEXES.items()
        if any('patient_id' in i.document['key'] for i in indexes)
    }
    assert about_patients <= {*db.OF_PATIENT, *db.OF_CLINIC}
