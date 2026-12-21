"""One patient through the whole clinic, and the rules that keep each role in its lane."""

import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest
from conftest import STRONG, client_for, finish, register, signup

from app.core import cache, db

API = '/api/v1'


def join(admin, role, name, **extra):
    """Invite a colleague and sign them up through the link."""
    email = f'{role}-{uuid.uuid4().hex[:8]}@example.com'
    made = admin.post(f'{API}/staff/invitations', json={'email': email, 'name': name, 'role': role, **extra})
    assert made.status_code == 201, made.text
    token = made.json()['url'].rsplit('/', 1)[1]
    client = client_for()
    res = finish(
        client,
        client.post(
            f'{API}/auth/register',
            json=signup(email, name=name, invitation=token),
        ),
        email,
    )
    assert res.status_code == 200, res.text
    return client, res.json()


@pytest.fixture(scope='module')
def team():
    owner, me = register(
        'clinic', name='Dr. Leela Varma', clinic_name='Lotus Clinic', specialty='Family medicine'
    )
    desk, _ = join(owner, 'reception', 'Paul Joseph', department='Front desk')
    nurse, _ = join(owner, 'nurse', 'Rekha Das')
    lab, _ = join(owner, 'lab', 'Sameer Ali')
    return {
        'owner': owner,
        'doctor': owner,
        'doctor_id': me['id'],
        'desk': desk,
        'nurse': nurse,
        'lab': lab,
        'org': me['organization']['id'],
    }


def new_patient(desk, name='Gita Menon', **extra):
    res = desk.post(
        f'{API}/directory',
        json={
            'name': name,
            'phone': f'+91 9{uuid.uuid4().int % 10**9:09d}',
            'sex': 'female',
            'date_of_birth': '1980-05-05',
            **extra,
        },
    )
    assert res.status_code == 201, res.text
    return res.json()


def arrive(team, patient, **extra):
    res = team['desk'].post(
        f'{API}/queue',
        json={'patient_id': patient['id'], 'clinician_id': team['doctor_id'], 'complaint': 'Tired', **extra},
    )
    assert res.status_code == 201, res.text
    return res.json()


def note(rev, **fields):
    return {'rev': rev, 'complaint': 'Tired', 'assessment': 'Iron deficiency suspected', **fields}


def close(team, visit):
    doctor = team['doctor']
    doctor.post(f'{API}/encounters/{visit["id"]}/start')
    rev = doctor.get(f'{API}/encounters/{visit["id"]}').json()['note_rev']
    rev = doctor.put(f'{API}/encounters/{visit["id"]}/note', json=note(rev)).json()['rev']
    assert doctor.post(f'{API}/encounters/{visit["id"]}/sign', json={'rev': rev}).status_code == 200


def test_owner_runs_the_clinic_and_staff_get_their_roles(team):
    me = team['owner'].get(f'{API}/me').json()
    assert me['role'] == 'clinician' and me['is_admin'] and 'staff' in me['permissions']
    desk = team['desk'].get(f'{API}/me').json()
    assert (
        desk['role'] == 'reception'
        and desk['organization']['name'] == 'Lotus Clinic'
        and not desk['is_admin']
    )
    assert {s['role'] for s in team['owner'].get(f'{API}/staff').json()['staff']} == {
        'clinician',
        'reception',
        'nurse',
        'lab',
    }
    assert len([s for s in team['owner'].get(f'{API}/services').json() if s['category'] == 'lab']) >= 5


def test_whole_visit(team):
    desk, nurse, doctor, lab = team['desk'], team['nurse'], team['doctor'], team['lab']
    patient = new_patient(desk)
    assert patient['mrn'].startswith('HB') and not patient['has_login']
    visit = arrive(team, patient)
    assert visit['status'] == 'waiting' and visit['token'] >= 1
    again = desk.post(f'{API}/queue', json={'patient_id': patient['id'], 'clinician_id': team['doctor_id']})
    assert again.status_code == 409 and again.json()['code'] == 'already_checked_in'

    measured = nurse.post(
        f'{API}/encounters/{visit["id"]}/triage',
        json={
            'readings': [
                {'type': 'blood_pressure', 'systolic': 122, 'diastolic': 80},
                {'type': 'weight', 'value': 61.5},
            ]
        },
    )
    assert measured.status_code == 200 and measured.json()['status'] == 'ready'

    opened = doctor.post(f'{API}/encounters/{visit["id"]}/start').json()
    assert opened['status'] == 'in_consult' and {v['type'] for v in opened['vitals']} == {
        'blood_pressure',
        'weight',
    }
    saved = doctor.put(
        f'{API}/encounters/{visit["id"]}/note',
        json=note(
            0,
            plan='Iron for three months',
            advice='Take the iron tablet after breakfast.',
            diagnoses=[{'text': 'Iron deficiency anaemia'}],
            prescription=[{'name': 'Ferrous sulphate', 'dose': '100 mg', 'schedule': [1, 0, 0], 'days': 90}],
        ),
    )
    assert saved.json()['rev'] == 1
    assert doctor.put(f'{API}/encounters/{visit["id"]}/note', json=note(0)).json()['code'] == 'stale_note'

    cbc = next(s for s in doctor.get(f'{API}/services').json() if s['code'] == 'LAB-CBC')
    ordered = doctor.post(f'{API}/encounters/{visit["id"]}/orders', json={'service_ids': [cbc['id']]})
    assert ordered.status_code == 201, ordered.text
    order = ordered.json()[0]
    assert (
        doctor.post(f'{API}/encounters/{visit["id"]}/orders', json={'service_ids': [cbc['id']]}).status_code
        == 409
    )
    signed = doctor.post(f'{API}/encounters/{visit["id"]}/sign', json={'rev': 1})
    assert signed.status_code == 200 and signed.json()['status'] == 'completed'
    assert doctor.put(f'{API}/encounters/{visit["id"]}/note', json=note(1)).status_code == 409, (
        'a signed note cannot change'
    )
    assert (
        doctor.post(f'{API}/encounters/{visit["id"]}/addenda', json={'text': 'Called: tolerating tablets.'})
        .json()['addenda'][0]['text']
        .startswith('Called')
    )

    meds = doctor.get(f'{API}/patients/{patient["id"]}/medications').json()
    assert meds[0]['name'] == 'Ferrous sulphate' and meds[0]['source'] == 'clinician_verified'
    instructions = doctor.get(f'{API}/patients/{patient["id"]}/instructions').json()
    assert instructions[0]['plain'].startswith('Take the iron') and not instructions[0]['reassess']

    assert lab.post(f'{API}/lab/orders/{order["id"]}/results', json={'values': {}}).status_code == 422
    values = {'Haemoglobin': '10.2', 'Total WBC count': '7,200', 'Platelet count': '2.6', 'MCV': '76'}
    assert lab.post(f'{API}/lab/orders/{order["id"]}/results', json={'values': values}).status_code == 409, (
        'collect first'
    )
    lab.post(f'{API}/lab/orders/{order["id"]}/collect')
    entered = lab.post(f'{API}/lab/orders/{order["id"]}/results', json={'values': values}).json()
    flags = {r['name']: r['flag'] for r in entered['results']}
    assert flags == {'Haemoglobin': 'L', 'Total WBC count': '', 'Platelet count': '', 'MCV': 'L'}
    assert entered['results'][0]['interval'] == '12 – 15.5', 'uses the interval for women'
    released = lab.post(f'{API}/lab/orders/{order["id"]}/release').json()
    record = doctor.get(f'{API}/records/{released["record_id"]}').json()
    assert record['kind'] == 'Lab report' and '10.2 g/dL  (low)' in record['text']

    bill = desk.get(f'{API}/patients/{patient["id"]}/invoices').json()[0]
    assert bill['total'] == 50000 + 35000 and [i['code'] for i in bill['items']] == ['CONSULT', 'LAB-CBC']
    key = uuid.uuid4().hex
    paid = desk.post(
        f'{API}/invoices/{bill["id"]}/payments', json={'amount': 85000, 'method': 'upi', 'key': key}
    ).json()
    assert paid['status'] == 'paid' and paid['balance'] == 0
    twice = desk.post(
        f'{API}/invoices/{bill["id"]}/payments', json={'amount': 85000, 'method': 'upi', 'key': key}
    ).json()
    assert len(twice['payments']) == 1, 'a repeated click is one payment'


def test_roles_stay_in_their_lane(team):
    desk, nurse, lab = team['desk'], team['nurse'], team['lab']
    patient = new_patient(desk, 'Private Person')
    pid, visit = patient['id'], arrive(team, patient)
    chart = [
        f'/patients/{pid}/overview',
        f'/patients/{pid}/records',
        f'/patients/{pid}/brief',
        f'/patients/{pid}/conversations',
        f'/patients/{pid}/encounters',
        f'/encounters/{visit["id"]}',
        f'/patients/{pid}/export',
    ]
    for who in (desk, nurse, lab):
        for path in chart:
            assert who.get(API + path).status_code == 403, path
    assert desk.get(f'{API}/patients/{pid}/medications').status_code == 403
    assert nurse.get(f'{API}/patients/{pid}/allergies').status_code == 200
    assert nurse.get(f'{API}/patients/{pid}/invoices').status_code == 403
    for who, path in (
        (nurse, '/invoices'),
        (nurse, '/staff'),
        (desk, '/staff'),
        (desk, '/reports'),
        (desk, '/lab/orders'),
        (lab, '/queue'),
        (lab, '/directory'),
        (desk, '/clinic'),
    ):
        assert who.get(API + path).status_code == 403, path
    assert nurse.post(f'{API}/encounters/{visit["id"]}/start').status_code == 403
    assert desk.post(f'{API}/encounters/{visit["id"]}/triage', json={'note': 'x'}).status_code == 403
    card = next(e for e in desk.get(f'{API}/queue').json()['encounters'] if e['id'] == visit['id'])
    assert 'note' not in card and card['invoice']['balance'] == 50000
    close(team, visit)


def test_an_administrator_sees_the_clinic_but_not_the_chart(team):
    manager, _ = join(team['owner'], 'admin', 'Nisha Rao')
    patient = new_patient(team['desk'], 'Chart Owner')
    assert (
        manager.get(f'{API}/reports').status_code == 200
        and manager.get(f'{API}/directory').status_code == 200
    )
    assert manager.get(f'{API}/patients/{patient["id"]}/records').status_code == 403


def test_another_clinic_sees_nothing(team):
    patient = new_patient(team['desk'], 'Only Here')
    visit = arrive(team, patient)
    other, _ = register('clinic', clinic_name='Elsewhere Clinic')
    bill = team['desk'].get(f'{API}/patients/{patient["id"]}/invoices').json()[0]
    assert other.get(f'{API}/directory/{patient["id"]}').status_code == 404
    assert other.post(f'{API}/encounters/{visit["id"]}/start').status_code == 404
    assert other.get(f'{API}/invoices/{bill["id"]}').status_code == 403
    assert (
        other.post(
            f'{API}/invoices/{bill["id"]}/payments', json={'amount': 100, 'method': 'cash', 'key': 'x' * 10}
        ).status_code
        == 404
    )
    assert other.get(f'{API}/patients/{patient["id"]}/invoices').status_code == 403
    assert (
        other.post(
            f'{API}/queue', json={'patient_id': patient['id'], 'clinician_id': team['doctor_id']}
        ).status_code
        == 404
    )
    assert patient['id'] not in str(other.get(f'{API}/directory').json())
    close(team, visit)


def test_allergy_stops_a_signature_until_explained(team):
    doctor, patient = team['doctor'], new_patient(team['desk'], 'Allergic Person')
    visit = arrive(team, patient)
    team['nurse'].post(
        f'{API}/patients/{patient["id"]}/allergies', json={'substance': 'Penicillin', 'severity': 'severe'}
    )
    doctor.post(f'{API}/encounters/{visit["id"]}/start')
    saved = doctor.put(
        f'{API}/encounters/{visit["id"]}/note',
        json=note(
            0, prescription=[{'name': 'Amoxicillin', 'dose': '500 mg', 'schedule': [1, 1, 1], 'days': 5}]
        ),
    ).json()
    assert saved['allergy_matches'][0]['allergy'] == 'Penicillin'
    blocked = doctor.post(f'{API}/encounters/{visit["id"]}/sign', json={'rev': 1})
    assert blocked.status_code == 422 and blocked.json()['code'] == 'allergy_match'
    assert doctor.get(f'{API}/patients/{patient["id"]}/medications').json() == [], (
        'nothing prescribed by a refused signature'
    )
    ok = doctor.post(
        f'{API}/encounters/{visit["id"]}/sign', json={'rev': 1, 'allergy_reason': 'Tested negative in 2024'}
    ).json()
    assert ok['allergy_override']['reason'] == 'Tested negative in 2024'


def test_signature_needs_an_assessment_and_one_consultation_at_a_time(team):
    doctor = team['doctor']
    first, second = (
        arrive(team, new_patient(team['desk'], 'First Person')),
        arrive(team, new_patient(team['desk'], 'Second Person')),
    )
    assert second['token'] == first['token'] + 1
    doctor.post(f'{API}/encounters/{first["id"]}/start')
    busy = doctor.post(f'{API}/encounters/{second["id"]}/start')
    assert busy.status_code == 409 and busy.json()['code'] == 'already_consulting'
    assert doctor.post(f'{API}/encounters/{first["id"]}/sign', json={'rev': 0}).status_code == 422
    doctor.post(f'{API}/encounters/{first["id"]}/pause')
    assert doctor.post(f'{API}/encounters/{second["id"]}/start').status_code == 200
    assert (
        team['desk'].post(f'{API}/encounters/{second["id"]}/leave', json={'reason': 'Went home'}).status_code
        == 409
    ), 'cannot leave mid-consultation'
    close(team, second)
    left = team['desk'].post(f'{API}/encounters/{first["id"]}/leave', json={'reason': 'Went home'})
    assert left.json()['status'] == 'left'


def test_urgent_patients_go_first_and_the_board_shows_only_tokens(team):
    desk = team['desk']
    calm, urgent = (
        arrive(team, new_patient(desk, 'Calm Person')),
        arrive(team, new_patient(desk, 'Urgent Person'), urgent=True),
    )
    data = desk.get(f'{API}/queue').json()
    waiting = [e['id'] for e in data['encounters'] if e['status'] == 'waiting']
    assert waiting.index(urgent['id']) < waiting.index(calm['id'])
    board = client_for().get(f'{API}{data["board_url"]}')
    assert board.status_code == 200 and board.json()['rooms'][0]['next'][0] == urgent['token']
    assert 'Person' not in board.text
    close(team, urgent)
    close(team, calm)


def test_two_counters_cannot_overpay_or_share_a_token(team):
    desk, patients = team['desk'], [new_patient(team['desk'], f'Crowd {i}') for i in range(6)]
    with ThreadPoolExecutor(6) as pool:
        visits = list(pool.map(lambda p: arrive(team, p), patients))
    assert len({v['token'] for v in visits}) == 6
    bill = desk.get(f'{API}/patients/{patients[0]["id"]}/invoices').json()[0]
    with ThreadPoolExecutor(5) as pool:
        codes = list(
            pool.map(
                lambda i: (
                    desk.post(
                        f'{API}/invoices/{bill["id"]}/payments',
                        json={'amount': 30000, 'method': 'cash', 'key': f'counter-{i}-{bill["id"]}'},
                    ).status_code
                ),
                range(5),
            )
        )
    assert sorted(codes) == [200, 409, 409, 409, 409]
    assert desk.get(f'{API}/invoices/{bill["id"]}').json()['balance'] == 20000
    for v in visits:
        desk.post(f'{API}/encounters/{v["id"]}/leave', json={'reason': 'Test over'})


def test_discount_refund_and_void_rules(team):
    desk, owner = team['desk'], team['owner']
    ecg = next(s for s in desk.get(f'{API}/services').json() if s['code'] == 'PROC-ECG')
    bill = desk.post(
        f'{API}/invoices',
        json={
            'patient_id': new_patient(desk, 'Billing Person')['id'],
            'items': [{'service_id': ecg['id'], 'quantity': 2}],
        },
    ).json()
    url = f'{API}/invoices/{bill["id"]}'
    assert bill['total'] == 60000
    assert desk.post(f'{url}/discount', json={'amount': 10000}).status_code == 422, 'needs a reason'
    assert (
        desk.post(f'{url}/discount', json={'amount': 10000, 'reason': 'Senior citizen'}).json()['total']
        == 50000
    )
    assert desk.post(f'{url}/discount', json={'amount': 90000, 'reason': 'Too much'}).status_code == 409
    desk.post(f'{url}/payments', json={'amount': 50000, 'method': 'card', 'key': 'card-payment-1'})
    assert desk.post(f'{url}/refund', json={'amount': 50000, 'reason': 'Not done'}).status_code == 403
    assert owner.post(f'{url}/void', json={'reason': 'Mistake'}).status_code == 409, 'refund first'
    assert (
        owner.post(f'{url}/refund', json={'amount': 50000, 'reason': 'Not done'}).json()['balance'] == 50000
    )
    assert owner.post(f'{url}/void', json={'reason': 'Mistake'}).json()['status'] == 'void'
    assert (
        desk.post(
            f'{url}/payments', json={'amount': 100, 'method': 'cash', 'key': 'after-void-1'}
        ).status_code
        == 409
    )


def test_cancelled_test_leaves_the_bill(team):
    doctor, patient = team['doctor'], new_patient(team['desk'], 'Changed Mind')
    visit = arrive(team, patient)
    doctor.post(f'{API}/encounters/{visit["id"]}/start')
    tsh = next(s for s in doctor.get(f'{API}/services').json() if s['code'] == 'LAB-TSH')
    order = doctor.post(f'{API}/encounters/{visit["id"]}/orders', json={'service_ids': [tsh['id']]}).json()[0]
    assert team['desk'].get(f'{API}/patients/{patient["id"]}/invoices').json()[0]['total'] == 105000
    assert (
        doctor.post(f'{API}/lab/orders/{order["id"]}/cancel', json={'reason': 'Done last week'}).status_code
        == 200
    )
    assert team['desk'].get(f'{API}/patients/{patient["id"]}/invoices').json()[0]['total'] == 50000
    close(team, visit)


def test_staff_can_be_changed_and_shut_out(team):
    owner = team['owner']
    helper, me = join(owner, 'reception', 'Short Stay')
    assert (
        owner.put(f'{API}/staff/{me["id"]}', json={'role': 'nurse', 'department': 'Ward'}).json()['role']
        == 'nurse'
    )
    assert helper.get(f'{API}/me').json()['role'] == 'nurse', 'takes effect at once'
    assert owner.post(f'{API}/staff/{me["id"]}/deactivate').status_code == 200
    assert helper.get(f'{API}/me').status_code == 401
    assert (
        client_for().post(f'{API}/auth/login', json={'email': me['email'], 'password': STRONG}).json()['code']
        == 'deactivated'
    )
    actions = [a['action'] for a in owner.get(f'{API}/clinic/activity').json()['changes']]
    assert {'Staff invited', 'Staff access changed', 'Staff deactivated'} <= set(actions)


def test_a_clinic_always_keeps_an_administrator():
    owner, me = register('clinic', clinic_name='Small Clinic')
    join(owner, 'nurse', 'Only Nurse')
    assert (
        owner.put(f'{API}/staff/{me["id"]}', json={'role': 'clinician', 'is_admin': False}).json()['code']
        == 'last_admin'
    )
    assert owner.request('DELETE', f'{API}/me', json={'password': STRONG}).json()['code'] == 'last_admin'


def login_link(desk, patient):
    return desk.post(f'{API}/directory/{patient["id"]}/invite').json()['url'].rsplit('/', 1)[1]


def test_an_address_the_desk_wrote_down_opens_nothing_and_blocks_nobody(team):
    email = f'shared-{uuid.uuid4().hex[:8]}@example.com'
    patient = new_patient(team['desk'], 'Written Down', email=email)
    assert patient['email'] == email and not patient['has_login']

    owner, _ = register('clinic', clinic_name='Another Clinic')
    assert new_patient(owner, 'Written Down', email=email)['id'] != patient['id'], 'two clinics, one address'

    person, me = register(email=email)
    assert me['id'] != patient['id'], 'signing up does not hand over a record a clinic made'
    assert person.get(f'{API}/patients/{patient["id"]}/records').status_code == 403

    known = new_patient(team['desk'], 'Has An Account', email=email)
    assert known['email'] == email and not known['has_login'], 'the desk is not told who has an account'


def test_correcting_an_address_stops_the_link_sent_to_the_old_one(team):
    wrong, right = (f'{word}-{uuid.uuid4().hex[:8]}@example.com' for word in ('typo', 'correct'))
    patient = new_patient(team['desk'], 'Typed Wrong', email=wrong)
    old = login_link(team['desk'], patient)
    form = {'name': 'Typed Wrong', 'phone': patient['phone'], 'email': right}
    assert team['desk'].patch(f'{API}/directory/{patient["id"]}', json=form).json()['email'] == right

    stranger = client_for()
    assert not stranger.get(f'{API}/invitations/lookup/{old}').json()['valid']
    assert stranger.post(f'{API}/auth/register', json=signup(wrong, invitation=old)).status_code == 422
    new = login_link(team['desk'], patient)
    _, me = register(email=right, invitation=new)
    assert me['id'] == patient['id'] and me['email'] == right


def test_a_link_opened_before_the_correction_cannot_be_finished_after_it(team):
    wrong = f'typo-{uuid.uuid4().hex[:8]}@example.com'
    patient = new_patient(team['desk'], 'Half Way', email=wrong)
    stranger = client_for()
    started = stranger.post(
        f'{API}/auth/register', json=signup(wrong, invitation=login_link(team['desk'], patient))
    )
    form = {'name': 'Half Way', 'phone': patient['phone'], 'email': ''}
    team['desk'].patch(f'{API}/directory/{patient["id"]}', json=form)
    assert finish(stranger, started, wrong).status_code == 422
    assert not team['desk'].get(f'{API}/directory/{patient["id"]}').json()['has_login']


def test_desk_patient_claims_their_record(team):
    email = f'claim-{uuid.uuid4().hex[:8]}@example.com'
    patient = new_patient(team['desk'], 'Claim Person', email=email)
    url = team['desk'].post(f'{API}/directory/{patient["id"]}/invite').json()['url']
    token = url.rsplit('/', 1)[1]
    me = client_for()
    done = finish(
        me,
        me.post(
            f'{API}/auth/register',
            json=signup(email, name='Someone Else', invitation=token),
        ),
        email,
    )
    assert (
        done.status_code == 200
        and done.json()['id'] == patient['id']
        and done.json()['name'] == 'Claim Person'
    )
    assert me.get(f'{API}/patients/{patient["id"]}/records').status_code == 200
    assert (
        client_for()
        .post(
            f'{API}/auth/register',
            json=signup(email, name='X Y', invitation=token),
        )
        .status_code
        == 422
    )

    visit = arrive(team, patient)
    place = me.get(f'{API}/me/queue').json()['visit']
    assert place['token'] == visit['token'] and place['status'] == 'waiting'
    assert me.get(f'{API}/encounters/{visit["id"]}').status_code == 403, 'nothing to read until it is signed'
    close(team, visit)
    assert me.get(f'{API}/encounters/{visit["id"]}').json()['signed_by']['name'] == 'Dr. Leela Varma'
    views = me.get(f'{API}/patients/{patient["id"]}/access-log').json()
    assert any(v['user']['name'] == 'Dr. Leela Varma' for v in views)

    assert me.request('DELETE', f'{API}/me', json={'password': STRONG}).status_code == 200
    assert me.get(f'{API}/me').status_code == 401
    assert db.db().encounters.count_documents({'patient_id': patient['id']}) == 1, (
        'the clinic keeps its signed note'
    )
    assert db.db().users.find_one({'_id': patient['id']})['email'] is None


def test_duplicate_registration_is_questioned(team):
    first = new_patient(team['desk'], 'Same Name')
    body = {'name': 'same name', 'phone': first['phone']}
    res = team['desk'].post(f'{API}/directory', json=body)
    assert res.status_code == 409 and res.json()['fields']['patient_id'] == first['id']
    assert team['desk'].post(f'{API}/directory', json={**body, 'confirm_new': True}).status_code == 201
    found = team['desk'].get(f'{API}/directory', params={'q': first['mrn']}).json()['patients']
    assert [p['id'] for p in found] == [first['id']]


def test_desk_books_and_checks_in_a_booking(team):
    team['doctor'].put(
        f'{API}/me/availability',
        json={
            'timezone': 'Asia/Kolkata',
            'slot_minutes': 30,
            'windows': [{'weekday': d, 'start': '00:00', 'end': '23:30'} for d in range(7)],
        },
    )
    patient = new_patient(team['desk'], 'Booked Person')
    slot = team['desk'].get(f'{API}/clinicians/{team["doctor_id"]}/slots').json()['slots'][0]
    booked = team['desk'].post(
        f'{API}/patients/{patient["id"]}/appointments',
        json={'clinician_id': team['doctor_id'], 'starts_at': slot, 'reason': 'Review'},
    )
    assert booked.status_code == 201, booked.text
    visit = arrive(team, patient, appointment_id=booked.json()['id'], complaint='')
    assert visit['kind'] == 'booked' and visit['complaint'] == 'Review'
    assert team['desk'].post(f'{API}/appointments/{booked.json()["id"]}/cancel', json={}).status_code == 409
    close(team, visit)
    assert (
        team['desk'].get(f'{API}/patients/{patient["id"]}/appointments').json()['appointments'][0]['status']
        == 'completed'
    )


def test_yesterdays_queue_does_not_block_today(team):
    patient = new_patient(team['desk'], 'Forgotten Person')
    visit = arrive(team, patient)
    db.db().encounters.update_one({'_id': visit['id']}, {'$set': {'day': '2026-01-01'}})
    today = arrive(team, patient)
    assert today['id'] != visit['id']
    assert db.db().encounters.find_one({'_id': visit['id']})['status'] == 'left'
    close(team, today)


def test_reports_add_up(team):
    cache.r().flushdb()
    owner = client_for(team['owner'].get(f'{API}/me').json()['email'])
    report = owner.get(f'{API}/reports?days=7').json()
    assert report['visits']['seen'] == sum(d['seen'] for d in report['visits']['by_day']) > 0
    assert report['money']['collected'] == sum(m['amount'] for m in report['money']['by_method'])
    assert report['doctors'][0]['name'] == 'Dr. Leela Varma'


def test_a_new_clinic_sees_what_is_left_to_set_up():
    owner, me = register('clinic', name='Dr. Anil Rao', clinic_name='Harbour Clinic')

    def left():
        setup = owner.get(f'{API}/clinic/setup').json()
        return {s['key'] for s in setup['steps'] if not s['done']}, setup['opened']

    assert left() == ({'details', 'prices', 'staff', 'hours'}, False)
    owner.put(
        f'{API}/clinic', json={'name': 'Harbour Clinic', 'address': '4 Quay Road', 'phone': '020 5550 1234'}
    )
    fee = next(s for s in owner.get(f'{API}/services').json() if s['code'] == 'CONSULT')
    owner.put(
        f'{API}/services/{fee["id"]}',
        json={'name': 'Consultation', 'code': 'CONSULT', 'category': 'consultation', 'price': 60000},
    )
    desk, _ = join(owner, 'reception', 'Paul Joseph')
    assert owner.put(f'{API}/me/availability', json={}).status_code == 200  # keeps the usual hours
    assert left() == (set(), False)
    patient = new_patient(desk)
    desk.post(
        f'{API}/queue', json={'patient_id': patient['id'], 'clinician_id': me['id'], 'complaint': 'Cough'}
    )
    assert left() == (set(), True)
    assert desk.get(f'{API}/clinic/setup').status_code == 403


def test_refuses_the_old_prototype_database():
    db.db().users.insert_one(
        {'_id': 'legacy', 'id': 'patient-asha', 'password': 'salt:hash', 'email': 'old@example.com'}
    )
    try:
        with pytest.raises(db.LegacyDatabase, match='MONGODB_DATABASE'):
            db.ensure_indexes()
    finally:
        db.db().users.delete_one({'_id': 'legacy'})
