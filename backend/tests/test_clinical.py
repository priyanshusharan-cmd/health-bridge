import json
from datetime import UTC, datetime, timedelta

from conftest import client_for, register

from app.core import cache, events
from app.services.extraction import metadata

API = '/api/v1'
ASHA = 'demo-asha'


def test_today_queue_surfaces_conflict_and_waiting_message(doctor):
    today = doctor.get(f'{API}/today').json()
    names = [c['patient']['name'] for c in today['needs_you']]
    assert 'Asha Rao' in names and 'Farhan Qureshi' in names
    asha = next(c for c in today['needs_you'] if c['patient']['name'] == 'Asha Rao')
    assert any('conflict' in r['text'] for r in asha['reasons'])
    assert [s['state'] for s in asha['progress']['steps']][:4] == ['done', 'done', 'done', 'flag']
    farhan = next(c for c in today['needs_you'] if c['patient']['name'] == 'Farhan Qureshi')
    assert any(r['kind'] == 'message' for r in farhan['reasons'])
    assert today['counts']['patients'] >= 5


def test_access_control(asha, kabir, doctor):
    assert asha.get(f'{API}/patients/demo-kabir/records').status_code == 403
    assert asha.get(f'{API}/patients').status_code == 403
    outsider, _ = register('clinic')
    assert outsider.get(f'{API}/patients/{ASHA}/overview').status_code == 403
    assert doctor.get(f'{API}/patients/{ASHA}/overview').status_code == 200


def test_seeded_brief_has_allergy_conflict_with_sources(doctor):
    brief = doctor.get(f'{API}/patients/{ASHA}/brief').json()['brief']
    assert brief['status'] == 'pending'
    conflict = next(f for f in brief['flags'] if f['kind'] == 'conflict')
    quotes = ' '.join(c['quote'] for c in conflict['citations'])
    assert 'Penicillin' in quotes and 'No known drug allergies' in quotes
    record_items = next(s for s in brief['sections'] if s['key'] == 'records')['items']
    assert all(item['citations'][0]['quote'] for item in record_items)


def test_upload_creates_record_and_outdates_brief(tmp_path):
    patient, me = register()
    pid = me['id']
    patient.put(f'{API}/patients/{pid}/intake', json={'reason': 'Recurring headaches in the evening'})
    brief = patient.post(f'{API}/patients/{pid}/brief').json()
    assert brief['status'] == 'pending'
    text = b'Sunrise Diagnostics\nLab report: Lipid profile\nCollected on: 12 Dec 2026\nTotal cholesterol 212 mg/dL\nAllergies: none known.'
    job = patient.post(
        f'{API}/patients/{pid}/records',
        files={'file': ('lipid-profile.txt', text, 'text/plain')},
        data={'idempotency_key': 'abc-123'},
    )
    assert job.status_code == 202, job.text
    assert job.json()['state'] == 'done'
    again = patient.post(
        f'{API}/patients/{pid}/records',
        files={'file': ('lipid-profile.txt', text, 'text/plain')},
        data={'idempotency_key': 'abc-123'},
    )
    assert again.json()['id'] == job.json()['id']
    dup = patient.post(f'{API}/patients/{pid}/records', files={'file': ('copy.txt', text, 'text/plain')})
    assert dup.status_code == 409 and dup.json()['code'] == 'duplicate_record'
    records = patient.get(f'{API}/patients/{pid}/records').json()['records']
    assert (
        records[0]['kind'] == 'Lab report'
        and records[0]['date'] == '2026-12-12'
        and records[0]['provider'] == 'Sunrise Diagnostics'
    )
    full = patient.get(f'{API}/records/{records[0]["id"]}').json()
    assert 'Total cholesterol' in full['text'] and full['has_file']
    original = patient.get(f'{API}/records/{records[0]["id"]}/file')
    assert original.content == text
    assert patient.get(f'{API}/patients/{pid}/brief').json()['brief']['status'] == 'outdated'


def test_a_phone_can_send_the_real_name_of_a_file():
    patient, me = register()
    sent = patient.post(
        f'{API}/patients/{me["id"]}/records',
        files={'file': ('my%20report.txt', b'Haemoglobin 11.2 g/dL, collected at City Lab', 'text/plain')},
        data={'filename': '../my report.txt'},
    )
    assert sent.status_code == 202, sent.text
    assert sent.json()['filename'] == 'my report.txt'  # and never a path


def test_upload_rejects_mismatched_file():
    patient, me = register()
    res = patient.post(
        f'{API}/patients/{me["id"]}/records', files={'file': ('scan.pdf', b'not a pdf', 'application/pdf')}
    )
    assert res.status_code == 422


def test_record_correction_is_versioned(doctor):
    record_id = 'demo-kabir-rec-1'
    no_reason = doctor.patch(f'{API}/records/{record_id}', json={'provider': 'Sunrise Hospital'})
    assert no_reason.status_code == 422
    ok = doctor.patch(
        f'{API}/records/{record_id}', json={'provider': 'Sunrise Hospital', 'reason': 'Name on letterhead'}
    )
    assert ok.json()['version'] == 2
    record = doctor.get(f'{API}/records/{record_id}').json()
    assert record['versions'][0]['previous']['provider'] == 'Sunrise Multispeciality Hospital'
    stale = doctor.post(
        f'{API}/records/{record_id}/text', json={'text': 'x' * 20, 'reason': 'typo', 'expected_version': 1}
    )
    assert stale.status_code == 409


def test_review_requires_confirming_conflicts_and_current_revision(doctor):
    pid = 'demo-kabir'
    kabir = client_for('kabir@healthbridge.demo')
    kabir.post(
        f'{API}/patients/{pid}/allergies',
        json={'substance': 'Aspirin', 'reaction': 'Wheezing', 'severity': 'severe'},
    )
    brief = doctor.post(f'{API}/patients/{pid}/brief').json()
    conflict_ids = [f['id'] for f in brief['flags'] if f['kind'] == 'conflict']
    assert conflict_ids, 'record says "None known" while the list has aspirin'
    blocked = doctor.post(
        f'{API}/briefs/{brief["id"]}/review',
        json={'outcome': 'approved', 'source_revision': brief['source_revision']},
    )
    assert blocked.status_code == 422 and blocked.json()['code'] == 'unconfirmed_conflicts'
    kabir.post(f'{API}/patients/{pid}/vitals', json={'type': 'heart_rate', 'value': 78})
    approved = doctor.post(
        f'{API}/briefs/{brief["id"]}/review',
        json={
            'outcome': 'approved',
            'note': 'Confirmed aspirin allergy.',
            'source_revision': brief['source_revision'],
            'confirmed_flags': conflict_ids,
        },
    )
    assert approved.status_code == 200, 'readings do not outdate a brief'
    kabir.post(
        f'{API}/patients/{pid}/medications',
        json={'name': 'Amlodipine', 'dose': '5 mg', 'schedule': [1, 0, 0]},
    )
    stale = doctor.post(
        f'{API}/briefs/{brief["id"]}/review',
        json={
            'outcome': 'approved',
            'source_revision': brief['source_revision'],
            'confirmed_flags': conflict_ids,
        },
    )
    assert stale.status_code == 409


def test_flag_with_question_opens_conversation(doctor):
    pid = 'demo-lakshmi'
    brief = doctor.post(f'{API}/patients/{pid}/brief').json()
    res = doctor.post(
        f'{API}/briefs/{brief["id"]}/review',
        json={
            'outcome': 'flagged',
            'source_revision': brief['source_revision'],
            'ask_patient': 'Does the pain wake you at night?',
        },
    )
    assert res.status_code == 200 and res.json()['conversation_id']
    lakshmi = client_for('lakshmi@healthbridge.demo')
    inbox = lakshmi.get(f'{API}/conversations').json()
    assert (
        inbox[0]['subject'] == 'Question about your visit'
        and inbox[0]['unread'] == 1
        and inbox[0]['awaiting'] == 'patient'
    )


def test_instructions_require_approved_brief_or_reason(doctor):
    patient, me = register()
    clinic, _ = register('clinic')
    inv = clinic.post(f'{API}/invitations', json={'email': me['email']}).json()
    patient.post(f'{API}/invitations/accept', json={'token': inv['url'].rsplit('/', 1)[1]})
    pid = me['id']
    body = {
        'original': 'Rest and fluids for three days.',
        'plain': 'Rest and drink plenty of water for three days.',
        'tasks': [{'title': 'Drink 2 litres of water daily'}],
    }
    blocked = clinic.post(f'{API}/patients/{pid}/instructions', json=body)
    assert blocked.status_code == 422 and blocked.json()['code'] == 'brief_not_approved'
    no_translation = clinic.post(
        f'{API}/patients/{pid}/instructions',
        json={**body, 'language': 'hi', 'override_reason': 'Phone consultation today.'},
    )
    assert no_translation.status_code == 422
    ok = clinic.post(
        f'{API}/patients/{pid}/instructions', json={**body, 'override_reason': 'Phone consultation today.'}
    )
    assert ok.status_code == 201 and ok.json()['tasks_created'] == 1
    v2 = clinic.post(
        f'{API}/patients/{pid}/instructions',
        json={
            **body,
            'plain': 'Rest for five days instead.',
            'override_reason': 'Updated after call.',
            'tasks': [],
        },
    ).json()
    listed = patient.get(f'{API}/patients/{pid}/instructions').json()
    assert [i['status'] for i in listed] == ['published', 'superseded']
    old = listed[1]['id']
    assert (
        patient.post(f'{API}/instructions/{old}/acknowledge', json={'status': 'understood'}).status_code
        == 409
    )
    ack = patient.post(
        f'{API}/instructions/{v2["id"]}/acknowledge',
        json={'status': 'question', 'question': 'Can I go to work?'},
    )
    assert ack.json()['conversation_id']
    tasks = patient.get(f'{API}/patients/{pid}/tasks').json()
    done = patient.patch(f'{API}/tasks/{tasks[0]["id"]}', json={'done': True}).json()
    assert done['status'] == 'done'
    assert (
        patient.patch(f'{API}/tasks/{tasks[0]["id"]}', json={'title': 'Edited by patient'}).status_code == 403
    )


def test_conversation_flow_and_unread(doctor, asha):
    started = asha.post(
        f'{API}/patients/{ASHA}/conversations',
        json={'subject': 'Blood test fasting', 'text': 'Do I need to fast before the test?'},
    )
    cid = started.json()['id']
    inbox = doctor.get(f'{API}/conversations').json()
    row = next(c for c in inbox if c['id'] == cid)
    assert row['unread'] == 1 and row['awaiting'] == 'clinician' and row['patient']['name'] == 'Asha Rao'
    thread = doctor.get(f'{API}/conversations/{cid}').json()
    assert len(thread['messages']) == 1 and {p['role'] for p in thread['participants']} == {
        'patient',
        'clinician',
    }
    assert doctor.post(f'{API}/conversations/{cid}/messages', json={'text': '   '}).status_code == 422
    doctor.post(f'{API}/conversations/{cid}/messages', json={'text': 'Yes, 10 hours, water is fine.'})
    assert asha.post(f'{API}/conversations/{cid}/resolve', json={}).status_code == 403
    assert doctor.post(f'{API}/conversations/{cid}/resolve', json={'note': 'Answered'}).status_code == 200
    asha.post(f'{API}/conversations/{cid}/messages', json={'text': 'One more thing...'})
    assert asha.get(f'{API}/conversations/{cid}').json()['status'] == 'open'


def test_medication_schedule_validation(asha, doctor):
    none = asha.post(f'{API}/patients/{ASHA}/medications', json={'name': 'Zinc', 'schedule': [0, 0, 0]})
    assert none.status_code == 422
    bad = asha.post(f'{API}/patients/{ASHA}/medications', json={'name': 'Zinc', 'schedule': [1, 0]})
    assert bad.status_code == 422
    med = asha.post(
        f'{API}/patients/{ASHA}/medications',
        json={'name': 'Zinc', 'dose': '50 mg', 'schedule': [0, 1, 0], 'timing': 'after_food'},
    ).json()
    assert med['source'] == 'patient_reported'
    assert asha.post(f'{API}/medications/{med["id"]}/verify').status_code == 403
    assert doctor.post(f'{API}/medications/{med["id"]}/verify').status_code == 200
    asha.patch(f'{API}/medications/{med["id"]}', json={'dose': '25 mg'})
    meds = {m['id']: m for m in asha.get(f'{API}/patients/{ASHA}/medications').json()}
    assert meds[med['id']]['source'] == 'patient_reported', 'a patient edit needs confirming again'


def test_vitals_validation(asha):
    assert (
        asha.post(
            f'{API}/patients/{ASHA}/vitals', json={'type': 'blood_pressure', 'systolic': 80, 'diastolic': 120}
        ).status_code
        == 422
    )
    refused = asha.post(f'{API}/patients/{ASHA}/vitals', json={'type': 'spo2', 'value': 140})
    assert refused.status_code == 422 and 'Oxygen must be between 50 and 100 %.' in refused.text
    future = (datetime.now(UTC) + timedelta(days=1)).isoformat()
    assert (
        asha.post(
            f'{API}/patients/{ASHA}/vitals', json={'type': 'weight', 'value': 57, 'measured_at': future}
        ).status_code
        == 422
    )
    ok = asha.post(
        f'{API}/patients/{ASHA}/vitals',
        json={'type': 'blood_pressure', 'systolic': 121, 'diastolic': 79, 'context': 'resting'},
    )
    assert ok.status_code == 201
    readings = asha.get(f'{API}/patients/{ASHA}/vitals?days=7').json()['readings']
    assert readings[0]['systolic'] == 121


def test_booking_prevents_double_booking(doctor, asha):
    slots = asha.get(f'{API}/clinicians/demo-meera/slots?days=10').json()
    assert slots['slots'], 'demo clinician has open slots'
    pick = slots['slots'][-1]
    booked = asha.post(
        f'{API}/patients/{ASHA}/appointments',
        json={'clinician_id': 'demo-meera', 'starts_at': pick, 'mode': 'video', 'reason': 'Review'},
    )
    assert booked.status_code == 201, booked.text
    kabir = client_for('kabir@healthbridge.demo')
    clash = kabir.post(
        f'{API}/patients/demo-kabir/appointments', json={'clinician_id': 'demo-meera', 'starts_at': pick}
    )
    assert clash.status_code in (409, 422)
    odd = asha.post(
        f'{API}/patients/{ASHA}/appointments',
        json={'clinician_id': 'demo-meera', 'starts_at': '2030-01-01T03:07:00Z'},
    )
    assert odd.status_code == 422
    assert pick not in asha.get(f'{API}/clinicians/demo-meera/slots?days=10').json()['slots']
    assert (
        doctor.post(
            f'{API}/appointments/{booked.json()["id"]}/cancel', json={'reason': 'Clinic closed'}
        ).status_code
        == 200
    )
    assert pick in asha.get(f'{API}/clinicians/demo-meera/slots?days=10').json()['slots']


def test_availability_validation(doctor):
    bad = doctor.put(f'{API}/me/availability', json={'timezone': 'Mars/Olympus', 'windows': []})
    assert bad.status_code == 422
    current = doctor.get(f'{API}/me/availability').json()
    assert current['slot_minutes'] == 20


def test_search_scoped_to_care_list(doctor, asha):
    found = doctor.get(f'{API}/search?q=haemoglobin').json()
    assert any(r['patient_name'] == 'Asha Rao' for r in found['records'])
    assert doctor.get(f'{API}/search?q=asha').json()['patients'][0]['name'] == 'Asha Rao'
    own = asha.get(f'{API}/search?q=metformin').json()
    assert own['records'] == []


def test_notifications_are_stored_and_published(asha):
    pubsub = cache.r().pubsub()
    pubsub.subscribe(events.channel(ASHA))
    pubsub.get_message(timeout=0.1)
    events.notify([ASHA], 'test', 'Hello', 'World', patient_id=ASHA)
    message = None
    for _ in range(5):
        message = pubsub.get_message(timeout=0.2)
        if message and message['type'] == 'message':
            break
    assert message and json.loads(message['data'])['event'] == 'notification'
    data = asha.get(f'{API}/notifications').json()
    assert data['items'][0]['title'] == 'Hello' and data['unread'] >= 1
    asha.post(f'{API}/notifications/read', json={})
    assert asha.get(f'{API}/notifications').json()['unread'] == 0


def test_export_hides_secrets(asha):
    data = asha.get(f'{API}/patients/{ASHA}/export').json()
    assert 'password_hash' not in json.dumps(data)
    assert data['records'] and data['medications'] and data['conversations'][0]['messages']


def test_worker_processes_stream(monkeypatch):
    from app.core.config import get_settings
    from app.services import jobs

    seen = []
    jobs.HANDLERS['test_job'] = lambda payload: seen.append(payload['n'])
    monkeypatch.setattr(get_settings(), 'jobs_inline', False)
    jobs.ensure_group()
    jobs.enqueue('test_job', {'n': 7})
    worker = jobs.Worker('test-consumer')
    batches = cache.r().xreadgroup(jobs.GROUP, worker.name, {jobs.STREAM: '>'}, count=10)
    for _, entries in batches:
        for entry_id, fields in entries:
            worker.handle(entry_id, fields)
    assert seen == [7]
    assert cache.r().xpending(jobs.STREAM, jobs.GROUP)['pending'] == 0


def test_a_document_is_what_its_heading_says():
    note = 'Riverside Clinic\nVisit note\nDate: 2026-05-04\n\nComplete blood count ordered. Bring the discharge summary.'
    assert metadata(note)['kind'] == 'Visit note'
    assert metadata('Seen today.\n\n\n\n\nHaemoglobin 11.2 g/dL')['kind'] == 'Lab report', (
        'else the text decides'
    )
