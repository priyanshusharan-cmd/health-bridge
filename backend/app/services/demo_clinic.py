"""The working side of the demo clinic: staff for every role, registered patients, history, today's queue."""

from __future__ import annotations

import random
from datetime import UTC, datetime, time, timedelta

from pymongo import UpdateOne

from ..core import db
from ..core.security import initials
from . import billing, clinic, visits

STAFF = [  # id, name, email, role, department, administrator, specialty
    ('demo-ritu', 'Ritu Deshmukh', 'admin@healthbridge.demo', 'admin', 'Administration', True, ''),
    ('demo-joseph', 'Joseph D’Souza', 'frontdesk@healthbridge.demo', 'reception', 'Front desk', False, ''),
    ('demo-anitha', 'Anitha Reddy', 'nurse@healthbridge.demo', 'nurse', 'General medicine', False, ''),
    ('demo-imran', 'Imran Sheikh', 'lab@healthbridge.demo', 'lab', 'Laboratory', False, ''),
    (
        'demo-arjun',
        'Dr. Arjun Nair',
        'arjun@healthbridge.demo',
        'clinician',
        'Orthopaedics',
        False,
        'Orthopaedics',
    ),
]
WALK_INS = [  # name, born, sex, phone
    ('Savitri Hegde', '1958-04-11', 'female'),
    ('Rohan Pillai', '1996-08-23', 'male'),
    ('Fatima Ansari', '1987-12-02', 'female'),
    ('Gurpreet Singh', '1974-03-19', 'male'),
    ('Ananya Bose', '2001-06-07', 'female'),
    ('Venkatesh Murthy', '1962-10-28', 'male'),
    ('Maria Fernandes', '1979-01-15', 'female'),
    ('Suresh Patil', '1969-07-04', 'male'),
    ('Divya Krishnan', '1993-09-21', 'female'),
    ('Harish Gowda', '1984-02-12', 'male'),
    ('Zoya Khan', '1999-05-26', 'female'),
    ('Prakash Jain', '1955-11-30', 'male'),
]
CASES = {
    'demo-meera': [
        (
            'Fever and body ache for three days',
            'Viral fever',
            [('Paracetamol', '650 mg', [1, 1, 1], 3)],
            'Rest, drink plenty of water, and come back if the fever lasts beyond three more days.',
        ),
        (
            'Blood pressure review',
            'Essential hypertension',
            [('Amlodipine', '5 mg', [1, 0, 0], 30)],
            'Take the tablet every morning and note your blood pressure twice a week.',
        ),
        (
            'Cough and sore throat',
            'Upper respiratory infection',
            [('Cetirizine', '10 mg', [0, 0, 1], 5)],
            'Warm fluids and salt-water gargles. Come back if you get breathless.',
        ),
    ],
    'demo-arjun': [
        (
            'Lower back pain after lifting',
            'Mechanical low back pain',
            [('Paracetamol', '650 mg', [1, 0, 1], 5)],
            'Keep walking, avoid lifting for two weeks, and do the back stretches daily.',
        ),
        (
            'Ankle twisted while running',
            'Lateral ankle sprain, right',
            [],
            'Ice the ankle, keep it raised, and wear the support for ten days.',
        ),
        (
            'Shoulder stiffness',
            'Adhesive capsulitis, left shoulder',
            [('Etoricoxib', '60 mg', [0, 0, 1], 7)],
            'Do the pendulum exercises three times a day.',
        ),
    ],
}


def _person(uid: str, name: str, role: str) -> dict:
    return {'id': uid, 'name': name, 'role': role}


def staff(org_id: str, password_hash: str) -> None:
    now = db.now()
    for uid, name, email, role, department, admin, specialty in STAFF:
        db.db().users.insert_one(
            {
                '_id': uid,
                'email': email,
                'name': name,
                'initials': initials(name),
                'password_hash': password_hash,
                'role': role,
                'status': 'active',
                'is_admin': admin,
                'department': department,
                'specialty': specialty,
                'language': 'en',
                'phone': '',
                'organization_id': org_id,
                'is_demo': True,
                'demo_role': role if uid != 'demo-arjun' else 'extra',
                'created_at': now - timedelta(days=200),
            }
        )
    db.db().availability.insert_one(
        {
            '_id': 'demo-arjun',
            'timezone': 'Asia/Kolkata',
            'slot_minutes': 20,
            'location': 'Greenleaf Clinic · Room 206, Indiranagar',
            'video': False,
            'in_person': True,
            'updated_at': now,
            'windows': [{'weekday': d, 'start': '10:00', 'end': '14:00'} for d in (0, 1, 2, 3, 4, 5)],
        }
    )
    db.db().services.insert_one(
        {
            '_id': db.new_id(),
            'org_id': org_id,
            'code': 'CONSULT-ORTHO',
            'name': 'Orthopaedic consultation',
            'category': 'consultation',
            'price': 80000,
            'clinician_id': 'demo-arjun',
            'analytes': [],
            'active': True,
            'created_at': now,
        }
    )
    db.db().org_audit.insert_many(
        [
            {
                '_id': db.new_id(),
                'org_id': org_id,
                'actor': {'id': 'demo-ritu', 'name': 'Ritu Deshmukh'},
                'action': a,
                'detail': d,
                'at': now - timedelta(days=n),
            }
            for a, d, n in [
                ('Staff invited', 'Dr. Arjun Nair as Doctor', 41),
                ('Service added', 'Orthopaedic consultation · ₹800', 40),
                ('Clinic profile updated', 'Greenleaf Clinic', 12),
            ]
        ]
    )


def _note(case: tuple) -> dict:
    complaint, diagnosis, medicines, advice = case
    return {
        **visits.EMPTY_NOTE,
        'complaint': complaint,
        'assessment': diagnosis,
        'plan': advice,
        'advice': advice,
        'diagnoses': [{'text': diagnosis, 'code': '', 'provisional': False}],
        'prescription': [
            {
                'name': n,
                'dose': d,
                'schedule': s,
                'timing': 'after_food',
                'as_needed': False,
                'days': days,
                'notes': '',
            }
            for n, d, s, days in medicines
        ],
    }


class Batch:
    """Collects documents and sequence numbers in memory, so seeding is a handful of bulk writes."""

    def __init__(self):
        self.docs: dict[str, list[dict]] = {}
        self.sequence: dict[str, int] = {}
        self.teams: set[tuple[str, str]] = set()

    def add(self, collection: str, row: dict) -> dict:
        self.docs.setdefault(collection, []).append(row)
        return row

    def number(self, name: str) -> int:
        self.sequence[name] = self.sequence.get(name, 0) + 1
        return self.sequence[name]

    def write(self, org_id: str) -> None:
        for name, rows in self.docs.items():
            db.db()[name].insert_many(rows)
        db.db().care_team.bulk_write(
            [
                UpdateOne(
                    {'clinician_id': c, 'patient_id': p},
                    {'$setOnInsert': {'_id': db.new_id(), 'organization_id': org_id, 'created_at': db.now()}},
                    upsert=True,
                )
                for c, p in sorted(self.teams)
            ]
        )
        db.db().counters.bulk_write(
            [
                UpdateOne({'_id': name}, {'$max': {'value': value}}, upsert=True)
                for name, value in self.sequence.items()
            ]
        )


def _visit(
    batch: Batch,
    org_id: str,
    patient_id: str,
    doctor: dict,
    day: str,
    token: int,
    arrived: datetime,
    status: str,
    case: tuple,
    **extra,
) -> dict:
    done = status == 'completed'
    row = {
        '_id': db.new_id(),
        'org_id': org_id,
        'patient_id': patient_id,
        'clinician_id': doctor['id'],
        'clinician': doctor,
        'appointment_id': None,
        'kind': 'walk_in',
        'day': day,
        'token': token,
        'status': status,
        'open': status in visits.OPEN,
        'urgent': False,
        'complaint': case[0],
        'arrived_at': arrived,
        'checked_in_by': _person('demo-joseph', 'Joseph D’Souza', 'reception'),
        'ready_at': None,
        'triage': None,
        'started_at': None,
        'completed_at': None,
        'note': _note(case) if done else {**visits.EMPTY_NOTE, 'complaint': case[0]},
        'note_rev': 1 if done else 0,
        'signed_by': doctor if done else None,
        'signed_at': None,
        'addenda': [],
        'left': None,
        **extra,
    }
    batch.teams.add((doctor['id'], patient_id))
    return batch.add('encounters', row)


def _bill(
    batch: Batch,
    org_id: str,
    visit: dict,
    services: list[dict],
    when: datetime,
    method: str | None,
    refs: list[str | None] | None = None,
) -> None:
    desk = {'id': 'demo-joseph', 'name': 'Joseph D’Souza'}
    row = billing.build(
        org_id,
        visit['patient_id'],
        desk,
        [billing.line(s, ref=r) for s, r in zip(services, refs or [None] * len(services), strict=True)],
        visit['_id'],
        batch.number(f'invoice:{org_id}:{when.year}'),
    )
    row['created_at'] = when
    if method:
        row |= {
            'payments': [
                {
                    'id': db.new_id(),
                    'receipt': f'RCT-{batch.number("receipt:" + org_id):06d}',
                    'amount': row['total'],
                    'method': method,
                    'reference': '',
                    'key': db.new_id(),
                    'by': desk,
                    'at': when,
                }
            ],
            'paid': row['total'],
            'balance': 0,
            'status': 'paid',
        }
    batch.add('invoices', row)


def _order(
    batch: Batch,
    org_id: str,
    visit: dict,
    service: dict,
    status: str,
    ordered: datetime,
    results: list[tuple] | None = None,
    urgent: bool = False,
) -> dict:
    lab_person = _person('demo-imran', 'Imran Sheikh', 'lab')
    row = {
        '_id': db.new_id(),
        'org_id': org_id,
        'patient_id': visit['patient_id'],
        'encounter_id': visit['_id'],
        'clinician_id': visit['clinician_id'],
        'ordered_by': visit['clinician'],
        'service_id': service['_id'],
        'code': service['code'],
        'name': service['name'],
        'analytes': service['analytes'],
        'note': '',
        'urgent': urgent,
        'accession': f'L{batch.number("lab:" + org_id):06d}',
        'status': status,
        'ordered_at': ordered,
        'collected': {'by': lab_person, 'at': ordered + timedelta(minutes=15)}
        if status != 'ordered'
        else None,
        'results': [
            {'name': n, 'value': v, 'unit': u, 'interval': i, 'flag': f} for n, v, u, i, f in results or []
        ],
        'comment': '',
        'resulted': {'by': lab_person, 'at': ordered + timedelta(minutes=70)} if results else None,
        'released': None,
        'record_id': None,
        'cancelled': None,
    }
    return batch.add('lab_orders', row)


def activity(org_id: str) -> None:
    """Six weeks of finished visits, then the clinic as it stands right now."""
    org = clinic.org_or_404(org_id)
    tz, now, rng = clinic.clinic_zone(org), db.now(), random.Random(2026)
    doctors = {
        'demo-meera': _person('demo-meera', 'Dr. Meera Shah', 'clinician'),
        'demo-arjun': _person('demo-arjun', 'Dr. Arjun Nair', 'clinician'),
    }
    services = {s['code']: s for s in db.db().services.find({'org_id': org_id})}
    batch = Batch()
    batch.sequence[f'mrn:{org_id}'] = db.db().org_patients.count_documents({'org_id': org_id})
    fee = {'demo-meera': services['CONSULT'], 'demo-arjun': services['CONSULT-ORTHO']}
    people = []
    for i, (name, born, sex) in enumerate(WALK_INS):
        pid, phone = f'demo-walkin-{i + 1}', f'+91 9{rng.randint(100000000, 999999999)}'
        batch.add(
            'users',
            {
                '_id': pid,
                'email': None,
                'name': name,
                'initials': initials(name),
                'password_hash': None,
                'role': 'patient',
                'status': 'active',
                'language': 'en',
                'phone': phone,
                'phone_digits': phone[-10:],
                'date_of_birth': born,
                'sex': sex,
                'address': 'Bengaluru',
                'organization_id': org_id,
                'is_demo': True,
                'demo_role': 'extra',
                'clinical_rev': 0,
                'created_at': now - timedelta(days=60 - i * 3),
            },
        )
        batch.add(
            'org_patients',
            {
                '_id': db.new_id(),
                'org_id': org_id,
                'patient_id': pid,
                'mrn': f'HB{batch.number(f"mrn:{org_id}"):06d}',
                'registered_by': {'id': 'demo-joseph', 'name': 'Joseph D’Souza'},
                'created_at': now - timedelta(days=60 - i * 3),
            },
        )
        people.append(pid)
    # Dr. Shah sees the first three walk-in patients, Dr. Nair the rest.
    lists = {'demo-meera': people[:3], 'demo-arjun': people[3:]}

    for back in range(42, 0, -1):
        day = (now.astimezone(tz) - timedelta(days=back)).date()
        if day.weekday() == 6:
            continue
        for uid, doctor in doctors.items():
            clock = datetime.combine(day, time(9, 40) if uid == 'demo-meera' else time(10, 5), tz).astimezone(
                UTC
            )
            for token in range(1, rng.randint(2, 5 if uid == 'demo-meera' else 7)):
                case, arrived = rng.choice(CASES[uid]), clock - timedelta(minutes=rng.randint(6, 38))
                if rng.random() < 0.05:
                    _visit(
                        batch,
                        org_id,
                        rng.choice(lists[uid]),
                        doctor,
                        day.isoformat(),
                        token,
                        arrived,
                        'left',
                        case,
                        completed_at=clock,
                        left={'reason': 'Could not wait', 'by': None, 'at': clock},
                    )
                    continue
                end = clock + timedelta(minutes=rng.randint(7, 19))
                row = _visit(
                    batch,
                    org_id,
                    rng.choice(lists[uid]),
                    doctor,
                    day.isoformat(),
                    token,
                    arrived,
                    'completed',
                    case,
                    started_at=clock,
                    completed_at=end,
                    signed_at=end,
                    ready_at=arrived + timedelta(minutes=5),
                )
                extra = (
                    [services['PROC-ECG']]
                    if uid == 'demo-meera' and rng.random() < 0.2
                    else [services['PROC-DRS']]
                    if uid == 'demo-arjun' and rng.random() < 0.25
                    else []
                )
                _bill(
                    batch,
                    org_id,
                    row,
                    [fee[uid], *extra],
                    arrived,
                    rng.choice(['upi', 'upi', 'upi', 'cash', 'cash', 'card'])
                    if rng.random() > 0.04
                    else None,
                )
                clock = end + timedelta(minutes=rng.randint(2, 14))

    today = clinic.local_day(org)
    nurse = _person('demo-anitha', 'Anitha Reddy', 'nurse')

    def live(uid, who, ago, status, case, paid, **extra):
        token = batch.number(f'token:{org_id}:{uid}:{today}')
        arrived = now - timedelta(minutes=ago)
        measured = status != 'waiting'
        row = _visit(
            batch,
            org_id,
            who,
            doctors[uid],
            today,
            token,
            arrived,
            status,
            case,
            ready_at=arrived + timedelta(minutes=6) if measured else None,
            triage={'note': '', 'by': nurse, 'at': arrived + timedelta(minutes=6)} if measured else None,
            **extra,
        )
        if measured:
            for kind, unit, value, bp in (
                ('blood_pressure', 'mmHg', None, (rng.randint(116, 142), rng.randint(72, 90))),
                ('heart_rate', 'bpm', rng.randint(68, 96), None),
                ('temperature', '°C', round(36.4 + rng.random(), 1), None),
            ):
                batch.add(
                    'vitals',
                    {
                        '_id': db.new_id(),
                        'patient_id': who,
                        'encounter_id': row['_id'],
                        'type': kind,
                        'unit': unit,
                        'value': value,
                        'systolic': bp[0] if bp else None,
                        'diastolic': bp[1] if bp else None,
                        'context': 'resting',
                        'note': '',
                        'measured_at': arrived + timedelta(minutes=6),
                        'recorded_by': nurse,
                        'created_at': now,
                    },
                )
        _bill(batch, org_id, row, [fee[uid]], arrived, paid)
        return row

    ortho, general = CASES['demo-arjun'], CASES['demo-meera']
    done = {
        'started_at': now - timedelta(minutes=66),
        'completed_at': now - timedelta(minutes=52),
        'signed_at': now - timedelta(minutes=52),
    }
    first = live('demo-arjun', people[3], 88, 'completed', ortho[0], 'upi', **done)
    live(
        'demo-arjun',
        people[4],
        61,
        'completed',
        ortho[1],
        'cash',
        started_at=now - timedelta(minutes=50),
        completed_at=now - timedelta(minutes=33),
        signed_at=now - timedelta(minutes=33),
    )
    live('demo-arjun', people[5], 44, 'in_consult', ortho[2], 'upi', started_at=now - timedelta(minutes=9))
    live('demo-arjun', people[6], 31, 'ready', ortho[0], None)
    live('demo-arjun', people[7], 12, 'waiting', ortho[2], None)
    seen = live(
        'demo-meera',
        people[0],
        74,
        'completed',
        general[1],
        'cash',
        started_at=now - timedelta(minutes=58),
        completed_at=now - timedelta(minutes=41),
        signed_at=now - timedelta(minutes=41),
    )
    live('demo-meera', people[1], 26, 'ready', general[0], 'upi')
    live('demo-meera', people[2], 8, 'waiting', general[2], None)

    earlier = _visit(
        batch,
        org_id,
        'demo-kabir',
        doctors['demo-meera'],
        (now.astimezone(tz) - timedelta(days=1)).date().isoformat(),
        90,
        now - timedelta(days=1, minutes=40),
        'completed',
        general[1],
        started_at=now - timedelta(days=1, minutes=25),
        completed_at=now - timedelta(days=1),
        signed_at=now - timedelta(days=1),
    )
    waiting = [
        _order(batch, org_id, earlier, services[c], 'ordered', now - timedelta(hours=3))
        for c in ('LAB-A1C', 'LAB-LIP')
    ]
    _bill(
        batch,
        org_id,
        earlier,
        [fee['demo-meera'], services['LAB-A1C'], services['LAB-LIP']],
        now - timedelta(days=1),
        None,
        [None, *[o['_id'] for o in waiting]],
    )
    _order(
        batch,
        org_id,
        seen,
        services['LAB-CBC'],
        'resulted',
        now - timedelta(minutes=95),
        [
            ('Haemoglobin', '11.4', 'g/dL', '12 – 15.5', 'L'),
            ('Total WBC count', '7800', '/µL', '4000 – 10000', ''),
            ('Platelet count', '2.4', 'lakh/µL', '1.5 – 4.1', ''),
            ('MCV', '81', 'fL', '83 – 101', 'L'),
        ],
    )
    _order(batch, org_id, first, services['LAB-GLU'], 'collected', now - timedelta(minutes=50), urgent=True)

    september = _visit(
        batch,
        org_id,
        'demo-asha',
        doctors['demo-meera'],
        '2026-09-28',
        91,
        datetime(2026, 9, 28, 4, 30, tzinfo=UTC),
        'completed',
        (
            'Tired for two weeks',
            'Fatigue, cause to be found',
            [],
            'Get the blood test done at City Diagnostics before your next visit. Come back sooner if you get more breathless or feel faint.',
        ),
        started_at=datetime(2026, 9, 28, 4, 45, tzinfo=UTC),
        completed_at=datetime(2026, 9, 28, 5, 0, tzinfo=UTC),
        signed_at=datetime(2026, 9, 28, 5, 0, tzinfo=UTC),
    )
    _bill(
        batch,
        org_id,
        september,
        [fee['demo-meera'], services['PROC-ECG']],
        datetime(2026, 9, 28, 5, 5, tzinfo=UTC),
        'upi',
    )
    batch.write(org_id)
