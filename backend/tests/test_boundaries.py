"""One patient, two clinics: what each clinic may see and change of the other's work."""

import uuid

import pytest
from conftest import STRONG, register
from test_clinic import join, new_patient

from app.core import db, ratelimit

API = '/api/v1'
EVERY_DAY = [{'weekday': day, 'start': '08:00', 'end': '20:00'} for day in range(7)]


def clinic_with_desk(name: str) -> dict:
    owner, me = register('clinic', name=f'Dr. {name}', clinic_name=f'{name} Clinic')
    owner.put(f'{API}/me/availability', json={'windows': EVERY_DAY})
    desk, _ = join(owner, 'reception', f'{name} Desk')
    return {'doctor': owner, 'doctor_id': me['id'], 'desk': desk}


def visit(client, clinic: dict, patient_id: str, slot: int = 0):
    free = client.get(f'{API}/clinicians/{clinic["doctor_id"]}/slots').json()['slots']
    return client.post(
        f'{API}/patients/{patient_id}/appointments',
        json={'clinician_id': clinic['doctor_id'], 'starts_at': free[slot], 'reason': 'Private reason'},
    )


@pytest.fixture(scope='module')
def shared():
    """A patient who accepted invitations from two clinics that have nothing to do with each other."""
    here, there = clinic_with_desk('Alder'), clinic_with_desk('Birch')
    patient, me = register(name='Seen Twice')
    for clinic in (here, there):
        link = clinic['doctor'].post(f'{API}/invitations', json={'email': me['email']}).json()['url']
        accepted = patient.post(f'{API}/invitations/accept', json={'token': link.rsplit('/', 1)[1]})
        assert accepted.status_code == 200
    return {'here': here, 'there': there, 'patient': patient, 'id': me['id']}


def test_a_front_desk_sees_and_changes_only_its_own_clinics_visits(shared):
    patient, pid, desk = shared['patient'], shared['id'], shared['here']['desk']
    ours, theirs = visit(desk, shared['here'], pid), visit(patient, shared['there'], pid)
    assert (ours.status_code, theirs.status_code) == (201, 201)

    seen = desk.get(f'{API}/patients/{pid}/appointments').json()
    assert [a['id'] for a in seen['appointments']] == [ours.json()['id']]
    assert [d['id'] for d in seen['care_team']] == [shared['here']['doctor_id']]
    assert desk.post(f'{API}/appointments/{theirs.json()["id"]}/cancel', json={}).status_code == 404

    free = patient.get(f'{API}/clinicians/{shared["there"]["doctor_id"]}/slots').json()['slots'][0]
    booking = {'clinician_id': shared['there']['doctor_id'], 'starts_at': free}
    assert desk.post(f'{API}/patients/{pid}/appointments', json=booking).status_code == 403

    both = patient.get(f'{API}/patients/{pid}/appointments').json()['appointments']
    assert {a['id'] for a in both} == {ours.json()['id'], theirs.json()['id']}
    assert patient.post(f'{API}/appointments/{theirs.json()["id"]}/cancel', json={}).status_code == 200


def test_a_doctor_who_changes_role_loses_every_chart():
    owner, _ = register('clinic', clinic_name='Cedar Clinic')
    doctor, me = join(owner, 'clinician', 'Dr. Moving On')
    patient, person = register(name='Stays Here')
    link = doctor.post(f'{API}/invitations', json={'email': person['email']}).json()['url']
    patient.post(f'{API}/invitations/accept', json={'token': link.rsplit('/', 1)[1]})
    chart = f'{API}/patients/{person["id"]}'
    message = {'subject': 'A private question', 'text': 'Something personal'}

    def reads() -> tuple:
        return (
            doctor.get(f'{chart}/overview').status_code,
            len(doctor.get(f'{API}/conversations').json()),
            len(doctor.get(f'{API}/search?q=personal').json()['messages']),
            len(patient.get(f'{chart}/overview').json()['care_team']),
        )

    def told() -> int:
        return sum(
            n['title'].startswith('Stays Here') for n in doctor.get(f'{API}/notifications').json()['items']
        )

    patient.post(f'{chart}/conversations', json=message)
    assert reads() == (200, 1, 1, 1)
    before = told()

    owner.put(f'{API}/staff/{me["id"]}', json={'role': 'reception'})
    patient.post(f'{chart}/conversations', json=message)
    assert reads() == (403, 0, 0, 0)
    assert told() == before, 'and no message reaches them any more'

    owner.put(f'{API}/staff/{me["id"]}', json={'role': 'clinician'})
    assert reads()[0] == 200, 'an administrator can put it right after a mistake'
    owner.post(f'{API}/staff/{me["id"]}/deactivate')
    assert patient.get(f'{chart}/overview').json()['care_team'] == []


def test_a_patient_can_end_a_doctors_access():
    clinic = clinic_with_desk('Dogwood')
    patient, me = register(name='Changes Doctor')
    link = clinic['doctor'].post(f'{API}/invitations', json={'email': me['email']}).json()['url']
    patient.post(f'{API}/invitations/accept', json={'token': link.rsplit('/', 1)[1]})
    chart, access = f'{API}/patients/{me["id"]}', f'{API}/patients/{me["id"]}/care-team/{clinic["doctor_id"]}'

    booked = visit(patient, clinic, me['id']).json()['id']
    assert patient.delete(access).status_code == 409, 'a booked visit comes first'
    patient.post(f'{API}/appointments/{booked}/cancel', json={})
    assert clinic['doctor'].delete(access).status_code == 403, 'only the patient decides'
    assert clinic['doctor'].get(f'{chart}/records').status_code == 200

    assert patient.delete(access).status_code == 200
    assert clinic['doctor'].get(f'{chart}/records').status_code == 403
    assert patient.get(f'{chart}/overview').json()['care_team'] == []
    assert patient.get(f'{chart}/activity').json()[0]['action'] == 'Doctor removed from care team'
    assert patient.delete(access).status_code == 404


def test_invitations_end_with_the_access_of_whoever_sent_them():
    """A removed administrator must not get back in through a link they made for themselves earlier."""
    owner, _ = register('clinic', clinic_name='Elm Clinic')
    deputy, me = join(owner, 'clinician', 'Dr. Deputy', is_admin=True)

    def send(path: str, **body) -> str:
        made = deputy.post(f'{API}{path}', json={'email': f'{uuid.uuid4().hex[:8]}@example.com', **body})
        assert made.status_code == 201, made.text
        return made.json()['url'].rsplit('/', 1)[1]

    def works(token: str) -> bool:
        return owner.get(f'{API}/invitations/lookup/{token}').json()['valid']

    staff = send('/staff/invitations', name='Second Me', role='admin', is_admin=True)
    patient = send('/invitations')
    place = f'{API}/staff/{me["id"]}'

    owner.put(place, json={'role': 'clinician', 'is_admin': False})
    assert not works(staff) and works(patient), 'still a doctor, no longer an administrator'
    owner.put(place, json={'role': 'nurse'})
    assert not works(patient)

    owner.put(place, json={'role': 'clinician', 'is_admin': True})
    staff, patient = send('/staff/invitations', name='Third Me', role='nurse'), send('/invitations')
    assert works(staff) and works(patient)
    owner.post(f'{place}/deactivate')
    assert not works(staff) and not works(patient)


@pytest.mark.parametrize('how', ['removed', 'moved to another role', 'left'])
def test_patients_are_told_when_their_doctor_stops(how):
    clinic = clinic_with_desk('Fig')
    doctor, me = join(clinic['doctor'], 'clinician', 'Dr. Leaving Soon')
    doctor.put(f'{API}/me/availability', json={'windows': EVERY_DAY})
    patient, ravi = register(name='Ravi Nair')
    link = doctor.post(f'{API}/invitations', json={'email': ravi['email']}).json()['url']
    patient.post(f'{API}/invitations/accept', json={'token': link.rsplit('/', 1)[1]})
    booked = visit(patient, {**clinic, 'doctor_id': me['id']}, ravi['id'])
    assert booked.status_code == 201, booked.text

    if how == 'removed':
        done = clinic['doctor'].post(f'{API}/staff/{me["id"]}/deactivate')
        assert done.json()['cancelled_visits'] == 1
    elif how == 'moved to another role':
        clinic['doctor'].put(f'{API}/staff/{me["id"]}', json={'role': 'lab'})
    else:
        assert doctor.request('DELETE', f'{API}/me', json={'password': STRONG}).status_code == 200

    [mine] = patient.get(f'{API}/patients/{ravi["id"]}/appointments').json()['appointments']
    assert mine['status'] == 'cancelled'
    assert 'no longer available' in patient.get(f'{API}/notifications').json()['items'][0]['body']


def test_a_clinic_with_patients_outlives_its_only_doctor():
    owner, me = register('clinic', clinic_name='Gulmohar Clinic')
    gita = new_patient(owner, 'Gita Menon')
    assert owner.request('DELETE', f'{API}/me', json={'password': STRONG}).status_code == 200
    org = me['organization']['id']
    assert db.db().organizations.find_one({'_id': org})
    assert db.db().org_patients.find_one({'org_id': org, 'patient_id': gita['id']})

    owner, me = register('clinic', clinic_name='Never Opened')
    org = me['organization']['id']
    assert owner.request('DELETE', f'{API}/me', json={'password': STRONG}).status_code == 200
    assert not db.db().organizations.find_one({'_id': org})
    assert not db.db().services.find_one({'org_id': org})
    assert not db.db().users.find_one({'_id': me['id']})


def test_one_desk_account_cannot_flood_the_register(monkeypatch):
    clinic = clinic_with_desk('Hazel')
    monkeypatch.setitem(ratelimit.LIMITS, 'register-patient', ratelimit.Limit(2, ratelimit.HOUR))
    for name in ('First Patient', 'Second Patient'):
        new_patient(clinic['desk'], name)
    third = {'name': 'Third Patient', 'phone': '9876501234'}
    assert clinic['desk'].post(f'{API}/directory', json=third).status_code == 429
    assert clinic['doctor'].post(f'{API}/directory', json=third).status_code == 201, 'counted per person'
