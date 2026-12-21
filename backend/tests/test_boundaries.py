"""One patient, two clinics: what each clinic may see and change of the other's work."""

import pytest
from conftest import register
from test_clinic import join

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
