"""Demo workspace: one clinic, one clinician, five patients at different points in the handoff.

ensure_demo() runs at startup and when someone signs in to a demo account. Once a day it rebuilds the
demo clinic from scratch, so visits stay current and nothing one visitor changed follows the next.
Only demo accounts and the demo clinic are ever touched. Reset by hand with:  python -m app.services.seed --reset
"""

from __future__ import annotations

import logging
import math
import sys
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from ..core import cache, db
from ..core.config import get_settings
from ..core.security import hash_password, initials
from . import briefs as builder
from . import clinic, demo_clinic
from .extraction import metadata
from .scheduling import free_slots

log = logging.getLogger('healthbridge.seed')
TZ = ZoneInfo('Asia/Kolkata')
CLINIC_ID = 'org-greenleaf'
DOCTOR = 'demo-meera'

PATIENTS = [
    # id, name, email, dob, sex, language, phone
    ('demo-asha', 'Asha Rao', 'patient@healthbridge.demo', '1992-03-14', 'female', 'en', '+91 98450 21734'),
    ('demo-kabir', 'Kabir Mehta', 'kabir@healthbridge.demo', '1984-07-02', 'male', 'hi', '+91 99020 44811'),
    (
        'demo-lakshmi',
        'Lakshmi Iyer',
        'lakshmi@healthbridge.demo',
        '1965-01-22',
        'female',
        'ta',
        '+91 94480 10356',
    ),
    (
        'demo-farhan',
        'Farhan Qureshi',
        'farhan@healthbridge.demo',
        '1998-11-09',
        'male',
        'ur',
        '+91 97411 58620',
    ),
    ('demo-neha', 'Neha Kulkarni', 'neha@healthbridge.demo', '1981-05-30', 'female', 'mr', '+91 98860 37219'),
]

RECORDS = {
    'demo-asha': [
        (
            'Follow-up visit note',
            """Greenleaf Clinic
Visit note — follow-up consultation
Date: 2026-09-28
Clinician: Dr. Meera Shah

Patient reports feeling tired over the past two weeks, worse in the afternoons. Breathless on climbing two flights of stairs. No chest pain. Appetite normal.
Patient is taking an over-the-counter iron tablet she started on her own about a month ago.
Complete blood count ordered. Patient will bring earlier reports to the next appointment.
Medication list was not reviewed at this visit.""",
        ),
        (
            'Complete blood count',
            """City Diagnostics
Laboratory report: Complete blood count (CBC)
Collected on: 24/09/2026   Reported on: 24/09/2026
Referred by: Dr. Meera Shah

Test                     Result     Units        Biological reference interval
Haemoglobin              10.8       g/dL         12.0 – 15.5
Total RBC count          4.1        million/µL   3.8 – 4.8
Haematocrit (PCV)        33.9       %            36 – 46
MCV                      78         fL           83 – 101
MCH                      26.3       pg           27 – 32
Total WBC count          7,200      /µL          4,000 – 10,000
Platelet count           2.6        lakh/µL      1.5 – 4.1

Verified by: Dr. S. Menon, MD (Pathology)""",
        ),
        (
            'Discharge summary',
            """City General Hospital
Inpatient discharge summary
Date of discharge: 03 Aug 2026
Attending physician: Dr. K. Narayan

Admitted for observation after an episode of dehydration with vomiting. Treated with IV fluids for 24 hours. Symptoms resolved.
Allergies: No known drug allergies (NKDA) recorded on hospital chart.
Discharge medications: Oral rehydration solution as needed.
Advice: Follow up with primary care clinician in two weeks. Confirm all reported sensitivities and previous medication history at the next visit.""",
        ),
        (
            'Referral to general medicine',
            """Lakeside Health Centre
Referral letter
Date: 2026-09-18
To: General medicine, Greenleaf Clinic

Please see Ms. Asha Rao for persistent fatigue. Previous records should be available to the receiving clinician. Patient mentions a rash after an antibiotic course as a child; details not documented here.""",
        ),
    ],
    'demo-kabir': [
        (
            'Discharge summary — cardiology',
            """Sunrise Multispeciality Hospital
Discharge summary
Date: 2026-12-02
Department: Cardiology

Admitted with chest discomfort on exertion. Treadmill test and echocardiogram performed. Started on atorvastatin 10 mg at night. Continue metformin 500 mg twice daily after food.
Allergies: None known.
Follow up with general physician in 2–3 weeks with fasting lipid profile and HbA1c.""",
        ),
    ],
    'demo-lakshmi': [
        (
            'X-ray report — right knee',
            """Prime Imaging Centre
Radiology report: X-ray right knee, AP and lateral views
Date: 2026-12-10

Findings: Joint space narrowing in the medial compartment. Small marginal osteophytes. No fracture.
Reported by: Dr. A. Fernandes, DMRD""",
        ),
    ],
    'demo-farhan': [
        (
            'Prescription',
            """Greenleaf Clinic
Prescription
Date: 2026-12-15
Patient: Farhan Qureshi

Rx
1. Tab. Pantoprazole 40 mg — 1-0-0 before breakfast — 14 days
2. Tab. Domperidone 10 mg — 1-0-1 before food — 7 days
Review after two weeks if symptoms persist.""",
        ),
    ],
    'demo-neha': [
        (
            'Thyroid profile',
            """Metro Labs
Laboratory report: Thyroid profile
Collected on: 2026-12-08

TSH            6.9    µIU/mL   0.4 – 4.2
Free T4        0.9    ng/dL    0.8 – 1.8
Verified by: Dr. R. Iyengar, MD""",
        ),
        (
            'Thyroid profile (earlier)',
            """Metro Labs
Laboratory report: Thyroid profile
Collected on: 2026-06-11

TSH            4.8    µIU/mL   0.4 – 4.2
Free T4        1.1    ng/dL    0.8 – 1.8
Verified by: Dr. R. Iyengar, MD""",
        ),
    ],
}


def _author(uid: str, name: str, role: str) -> dict:
    return {'id': uid, 'name': name, 'role': role}


def _plan_visits(count: int = len(PATIENTS)) -> list[datetime]:
    """Real open slots: up to three on the first clinic day, then one a day after that."""
    slots = free_slots(DOCTOR, days=10, lead_minutes=45)
    by_day: dict = {}
    for s in slots:
        by_day.setdefault(s.astimezone(TZ).date(), []).append(s)
    plan: list[datetime] = []
    for i, day in enumerate(sorted(by_day)):
        picks = by_day[day][::3][:3] if i == 0 else by_day[day][2:3] or by_day[day][:1]
        plan.extend(picks)
        if len(plan) >= count:
            break
    return plan[:count]


def seed() -> bool:
    settings = get_settings()
    database = db.db()
    if not settings.demo_enabled or database.users.find_one({'_id': DOCTOR}):
        return False
    log.info('seeding demo workspace')
    pw = hash_password(settings.demo_password)
    now = db.now()
    clinic.create_org('Greenleaf Clinic', 'Bengaluru', 'demo-ritu', org_id=CLINIC_ID)
    database.organizations.update_one(
        {'_id': CLINIC_ID},
        {
            '$set': {
                'address': '14, 12th Main, Indiranagar, Bengaluru 560038',
                'phone': '+91 80 4123 5500',
                'registration_no': 'Demo clinic, not registered',
                'departments': [
                    'General medicine',
                    'Orthopaedics',
                    'Laboratory',
                    'Front desk',
                    'Administration',
                ],
                'demo_day': demo_day(),
                'board_key': 'greenleaf-demo',
            }
        },
    )
    demo_clinic.staff(CLINIC_ID, pw)
    database.users.insert_one(
        {
            '_id': DOCTOR,
            'email': 'doctor@healthbridge.demo',
            'name': 'Dr. Meera Shah',
            'initials': 'MS',
            'password_hash': pw,
            'role': 'clinician',
            'language': 'en',
            'phone': '+91 80 4123 5520',
            'specialty': 'General medicine',
            'organization_id': CLINIC_ID,
            'department': 'General medicine',
            'status': 'active',
            'is_admin': False,
            'is_demo': True,
            'demo_role': 'clinician',
            'created_at': now,
        }
    )
    database.availability.insert_one(
        {
            '_id': DOCTOR,
            'timezone': 'Asia/Kolkata',
            'slot_minutes': 20,
            'location': 'Greenleaf Clinic · Room 204, Indiranagar',
            'video': True,
            'in_person': True,
            'updated_at': now,
            'windows': [{'weekday': d, 'start': '09:30', 'end': '13:30'} for d in range(6)]
            + [{'weekday': d, 'start': '16:00', 'end': '19:00'} for d in (0, 2, 4)],
        }
    )
    for pid, name, email, dob, sex, lang, phone in PATIENTS:
        database.users.insert_one(
            {
                '_id': pid,
                'email': email,
                'name': name,
                'initials': initials(name),
                'password_hash': pw,
                'role': 'patient',
                'language': lang,
                'phone': phone,
                'phone_digits': phone.replace(' ', '')[-10:],
                'status': 'active',
                'date_of_birth': dob,
                'sex': sex,
                'organization_id': CLINIC_ID,
                'is_demo': True,
                'demo_role': 'patient' if pid == 'demo-asha' else 'extra',
                'clinical_rev': 0,
                'created_at': now - timedelta(days=60),
            }
        )
        database.care_team.insert_one(
            {
                '_id': db.new_id(),
                'clinician_id': DOCTOR,
                'patient_id': pid,
                'organization_id': CLINIC_ID,
                'created_at': now - timedelta(days=60),
            }
        )
        clinic.register_patient(CLINIC_ID, pid, None)
        for i, (title, text) in enumerate(RECORDS.get(pid, [])):
            meta = metadata(text)
            database.records.insert_one(
                {
                    '_id': f'{pid}-rec-{i + 1}',
                    'patient_id': pid,
                    'title': title,
                    'kind': meta['kind'],
                    'date': meta['date'],
                    'provider': meta['provider'],
                    'text': text,
                    'file_id': None,
                    'filename': f'{title.lower().replace(" ", "-")}.txt',
                    'media_type': 'text/plain',
                    'size': len(text.encode()),
                    'sha256': f'seed-{pid}-{i}',
                    'method': 'direct_text',
                    'ocr_lang': None,
                    'pages': [{'page_number': 1, 'method': 'direct_text', 'length': len(text)}],
                    'warnings': [],
                    'version': 1,
                    'status': 'active',
                    'uploaded_by': _author(pid, name, 'patient'),
                    'created_at': now - timedelta(days=20 - i),
                    'updated_at': now - timedelta(days=20 - i),
                }
            )
        database.audit.insert_one(
            {
                '_id': db.new_id(),
                'patient_id': pid,
                'actor': _author(DOCTOR, 'Dr. Meera Shah', 'clinician'),
                'action': 'Joined care team',
                'detail': 'Added to Greenleaf Clinic.',
                'ref': None,
                'created_at': now - timedelta(days=60),
            }
        )

    doctor = _author(DOCTOR, 'Dr. Meera Shah', 'clinician')
    _asha(database, now, doctor)
    _kabir(database, now)
    _lakshmi(database, now, doctor)
    _farhan(database, now, doctor)
    _neha(database, now, doctor)
    for (pid, *_rest), starts in zip(PATIENTS, _plan_visits()):
        database.appointments.insert_one(
            {
                '_id': f'{pid}-visit',
                'patient_id': pid,
                'clinician_id': DOCTOR,
                'starts_at': starts,
                'ends_at': starts + timedelta(minutes=20),
                'mode': 'video' if pid == 'demo-farhan' else 'in_person',
                'location': 'Video call'
                if pid == 'demo-farhan'
                else 'Greenleaf Clinic · Room 204, Indiranagar',
                'reason': {
                    'demo-asha': 'Tiredness, blood report',
                    'demo-kabir': 'Follow-up after discharge',
                    'demo-lakshmi': 'Knee pain',
                    'demo-farhan': 'Acidity review',
                    'demo-neha': 'Thyroid follow-up',
                }[pid],
                'status': 'booked',
                'booked_by': _author(pid, '', 'patient'),
                'created_at': now - timedelta(days=3),
                'cancelled': None,
            }
        )
    database.notifications.insert_many(
        [
            {
                '_id': db.new_id(),
                'user_id': DOCTOR,
                'kind': 'message',
                'title': 'Farhan Qureshi: Timing of tablets',
                'body': 'Can I take the pantoprazole after dinner instead of before breakfast? I keep forgetting in the morning.',
                'patient_id': 'demo-farhan',
                'link': '/messages',
                'read_at': None,
                'created_at': now - timedelta(minutes=42),
            },
            {
                '_id': db.new_id(),
                'user_id': DOCTOR,
                'kind': 'brief.ready',
                'title': "Asha Rao's brief is ready to review",
                'body': 'Sources disagree about allergies.',
                'patient_id': 'demo-asha',
                'link': '/patients/demo-asha/brief',
                'read_at': None,
                'created_at': now - timedelta(hours=2),
            },
            {
                '_id': db.new_id(),
                'user_id': 'demo-asha',
                'kind': 'task',
                'title': 'Dr. Meera Shah added a task for you',
                'body': 'Bring your earlier reports to the visit',
                'patient_id': 'demo-asha',
                'link': '/care-plan',
                'read_at': None,
                'created_at': now - timedelta(days=1),
            },
        ]
    )
    demo_clinic.activity(CLINIC_ID)
    return True


def _vitals_series(
    database,
    pid: str,
    now: datetime,
    kind: str,
    days: int,
    base: float,
    swing: float,
    unit: str,
    every: int = 1,
    bp: tuple | None = None,
):
    docs = []
    for d in range(days, 0, -every):
        t = now - timedelta(days=d, hours=(d * 7) % 5)
        wobble = math.sin(d * 1.7) * swing + math.cos(d * 0.6) * swing / 2
        doc = {
            '_id': db.new_id(),
            'patient_id': pid,
            'type': kind,
            'unit': unit,
            'value': None,
            'systolic': None,
            'diastolic': None,
            'context': '',
            'note': '',
            'measured_at': t,
            'recorded_by': _author(pid, '', 'patient'),
            'created_at': t,
        }
        if bp:
            doc['systolic'] = int(round(bp[0] + wobble))
            doc['diastolic'] = int(round(bp[1] + wobble / 2))
        else:
            doc['value'] = round(base + wobble - (days - d) * 0.0, 1)
        docs.append(doc)
    database.vitals.insert_many(docs)


def _store_brief(
    database, pid: str, status: str, created: datetime, author: dict, reviews: list | None = None
):
    patient = database.users.find_one({'_id': pid})
    intake = database.intakes.find_one({'patient_id': pid}, sort=[('created_at', -1)])
    records = list(database.records.find({'patient_id': pid, 'status': 'active'}).sort('date', -1))
    meds = list(database.medications.find({'patient_id': pid, 'status': 'active'}))
    allergies = list(database.allergies.find({'patient_id': pid}))
    vitals = list(database.vitals.find({'patient_id': pid}).sort('measured_at', -1).limit(60))
    content = builder.build(patient, intake, records, meds, allergies, vitals, patient.get('clinical_rev', 0))
    doc = {
        '_id': f'{pid}-brief',
        'patient_id': pid,
        'version': 1,
        'status': status,
        **content,
        'created_by': author,
        'created_at': created,
        'reviews': reviews or [],
    }
    if reviews:
        doc['reviewed_by'] = reviews[-1]['reviewer']
        doc['reviewed_at'] = reviews[-1]['at']
    database.briefs.insert_one(doc)
    return doc


def _asha(database, now, doctor):
    pid, me = 'demo-asha', _author('demo-asha', 'Asha Rao', 'patient')
    database.intakes.insert_one(
        {
            '_id': 'demo-asha-intake',
            'patient_id': pid,
            'language': 'en',
            'created_at': now - timedelta(days=2),
            'updated_at': now - timedelta(hours=3),
            'updated_by': me,
            'duration': 'About two weeks',
            'reason': 'I have been feeling much more tired than usual for about two weeks, and I get breathless climbing the stairs at work. I would like to understand my recent blood report.',
            'questions': 'Could you explain what my blood report means?\nShould I keep taking the iron tablets I bought myself?',
        }
    )
    database.medications.insert_many(
        [
            {
                '_id': 'demo-asha-med-1',
                'patient_id': pid,
                'name': 'Ferrous sulphate',
                'dose': '100 mg',
                'schedule': [1, 0, 0],
                'timing': 'after_food',
                'as_needed': False,
                'started_on': '2026-11-20',
                'notes': 'Bought over the counter',
                'status': 'active',
                'source': 'patient_reported',
                'verified_by': None,
                'created_by': me,
                'created_at': now - timedelta(days=2),
                'updated_at': now - timedelta(days=2),
            },
            {
                '_id': 'demo-asha-med-2',
                'patient_id': pid,
                'name': 'Cholecalciferol',
                'dose': '60,000 IU',
                'schedule': [1, 0, 0],
                'timing': 'after_food',
                'as_needed': False,
                'started_on': '2026-10-01',
                'notes': 'Once a week, on Sundays',
                'status': 'active',
                'source': 'patient_reported',
                'verified_by': None,
                'created_by': me,
                'created_at': now - timedelta(days=2),
                'updated_at': now - timedelta(days=2),
            },
        ]
    )
    database.allergies.insert_one(
        {
            '_id': 'demo-asha-allergy-1',
            'patient_id': pid,
            'substance': 'Penicillin',
            'reaction': 'Itchy rash as a child',
            'severity': 'moderate',
            'source': 'patient_reported',
            'verified_by': None,
            'created_by': me,
            'created_at': now - timedelta(days=2),
        }
    )
    _vitals_series(database, pid, now, 'blood_pressure', 30, 0, 5, 'mmHg', every=2, bp=(114, 74))
    _vitals_series(database, pid, now, 'heart_rate', 30, 92, 6, 'bpm', every=2)
    _vitals_series(database, pid, now, 'weight', 60, 57.8, 0.4, 'kg', every=6)
    _store_brief(database, pid, 'pending', now - timedelta(hours=2), me)
    database.care_tasks.insert_many(
        [
            {
                '_id': 'demo-asha-task-1',
                'patient_id': pid,
                'title': 'Bring your earlier reports to the visit',
                'detail': 'Including the discharge summary from City General Hospital.',
                'due_date': (datetime.now(TZ).date() + timedelta(days=1)).isoformat(),
                'status': 'open',
                'instruction_id': None,
                'created_by': doctor,
                'created_at': now - timedelta(days=1),
                'completed_at': None,
            },
            {
                '_id': 'demo-asha-task-2',
                'patient_id': pid,
                'title': 'Complete blood count at City Diagnostics',
                'detail': '',
                'due_date': '2026-09-24',
                'status': 'done',
                'instruction_id': None,
                'created_by': doctor,
                'created_at': now - timedelta(days=30),
                'completed_at': now - timedelta(days=28),
                'completed_by': me,
            },
        ]
    )
    cid = 'demo-asha-convo'
    database.conversations.insert_one(
        {
            '_id': cid,
            'patient_id': pid,
            'subject': 'Iron tablets before the visit',
            'status': 'resolved',
            'brief_id': None,
            'instruction_id': None,
            'created_by': me,
            'created_at': now - timedelta(hours=26),
            'last_message_at': now - timedelta(hours=20),
            'last_message': {'text': 'Thank you, I will bring the bottle along.', 'author': me},
            'reads': {pid: now - timedelta(hours=20), DOCTOR: now - timedelta(hours=20)},
            'resolution': {
                'by': {'id': DOCTOR, 'name': 'Dr. Meera Shah'},
                'note': 'Answered; will review at the visit.',
                'at': now - timedelta(hours=19),
            },
        }
    )
    database.messages.insert_many(
        [
            {
                '_id': db.new_id(),
                'conversation_id': cid,
                'patient_id': pid,
                'author': me,
                'text': 'Should I keep taking the iron tablets until I see you?',
                'created_at': now - timedelta(hours=26),
            },
            {
                '_id': db.new_id(),
                'conversation_id': cid,
                'patient_id': pid,
                'author': doctor,
                'text': 'Yes, carry on as you are for now. Please bring the strip or bottle to the visit so I can see the exact tablet and dose.',
                'created_at': now - timedelta(hours=21),
            },
            {
                '_id': db.new_id(),
                'conversation_id': cid,
                'patient_id': pid,
                'author': me,
                'text': 'Thank you, I will bring the bottle along.',
                'created_at': now - timedelta(hours=20),
            },
        ]
    )
    database.instructions.insert_one(
        {
            '_id': 'demo-asha-instr-1',
            'patient_id': pid,
            'version': 1,
            'status': 'published',
            'language': 'en',
            'translated': '',
            'original': 'Complete blood count at City Diagnostics before the follow-up. Continue current diet. Return sooner if breathlessness worsens or you feel faint.',
            'plain': 'Get the blood test done at City Diagnostics before your next visit. Come back sooner if you get more breathless or feel faint.',
            'author': doctor,
            'created_at': now - timedelta(days=86),
            'published_at': now - timedelta(days=86),
            'brief_id': None,
            'source_revision': 0,
            'override_reason': 'Earlier visit, before HealthBridge briefs.',
            'acknowledgement': {'status': 'understood', 'at': now - timedelta(days=85), 'question': None},
            'withdrawn': None,
        }
    )
    for days, action, detail, actor in [
        (2, 'Visit details saved', 'Tiredness and breathlessness for two weeks', me),
        (2, 'Medication added', 'Ferrous sulphate 100 mg', me),
        (2, 'Allergy added', 'Penicillin', me),
        (0.1, 'Brief prepared', '5 sources · 4 to check', me),
    ]:
        database.audit.insert_one(
            {
                '_id': db.new_id(),
                'patient_id': pid,
                'actor': actor,
                'action': action,
                'detail': detail,
                'ref': None,
                'created_at': now - timedelta(days=days),
            }
        )


def _kabir(database, now):
    pid, me = 'demo-kabir', _author('demo-kabir', 'Kabir Mehta', 'patient')
    database.intakes.insert_one(
        {
            '_id': 'demo-kabir-intake',
            'patient_id': pid,
            'language': 'hi',
            'created_at': now - timedelta(days=1),
            'updated_at': now - timedelta(days=1),
            'updated_by': me,
            'duration': 'Discharged three weeks ago',
            'reason': 'Follow-up after my hospital stay for chest discomfort. I was started on a new cholesterol tablet and want to check my sugar and cholesterol tests.',
            'questions': 'Do I need to continue the new tablet for life?\nWhen can I go back to my morning walks?',
        }
    )
    database.medications.insert_many(
        [
            {
                '_id': 'demo-kabir-med-1',
                'patient_id': pid,
                'name': 'Metformin',
                'dose': '500 mg',
                'schedule': [1, 0, 1],
                'timing': 'after_food',
                'as_needed': False,
                'started_on': '2023-04-01',
                'notes': '',
                'status': 'active',
                'source': 'patient_reported',
                'verified_by': None,
                'created_by': me,
                'created_at': now - timedelta(days=1),
                'updated_at': now - timedelta(days=1),
            },
            {
                '_id': 'demo-kabir-med-2',
                'patient_id': pid,
                'name': 'Atorvastatin',
                'dose': '10 mg',
                'schedule': [0, 0, 1],
                'timing': 'any',
                'as_needed': False,
                'started_on': '2026-12-02',
                'notes': 'Started in hospital',
                'status': 'active',
                'source': 'patient_reported',
                'verified_by': None,
                'created_by': me,
                'created_at': now - timedelta(days=1),
                'updated_at': now - timedelta(days=1),
            },
        ]
    )
    _vitals_series(database, pid, now, 'glucose', 21, 128, 14, 'mg/dL', every=1)
    _vitals_series(database, pid, now, 'blood_pressure', 21, 0, 6, 'mmHg', every=3, bp=(132, 84))


def _lakshmi(database, now, doctor):
    pid, me = 'demo-lakshmi', _author('demo-lakshmi', 'Lakshmi Iyer', 'patient')
    database.intakes.insert_one(
        {
            '_id': 'demo-lakshmi-intake',
            'patient_id': pid,
            'language': 'ta',
            'created_at': now - timedelta(days=6),
            'updated_at': now - timedelta(days=6),
            'updated_by': me,
            'duration': 'Three months, worse in the last month',
            'reason': 'Pain in my right knee, especially on stairs and after sitting on the floor.',
            'questions': 'Are there exercises I can do at home?',
        }
    )
    database.allergies.insert_one(
        {
            '_id': 'demo-lakshmi-allergy-1',
            'patient_id': pid,
            'substance': 'Sulfa drugs',
            'reaction': 'Swelling of lips',
            'severity': 'severe',
            'source': 'clinician_verified',
            'verified_by': doctor,
            'created_by': me,
            'created_at': now - timedelta(days=6),
        }
    )
    database.medications.insert_one(
        {
            '_id': 'demo-lakshmi-med-1',
            'patient_id': pid,
            'name': 'Paracetamol',
            'dose': '650 mg',
            'schedule': [0, 0, 0],
            'timing': 'after_food',
            'as_needed': True,
            'started_on': None,
            'notes': 'For knee pain, at most three a day',
            'status': 'active',
            'source': 'clinician_verified',
            'verified_by': doctor,
            'created_by': me,
            'created_at': now - timedelta(days=6),
            'updated_at': now - timedelta(days=6),
        }
    )
    review = {
        'outcome': 'approved',
        'note': 'Reviewed X-ray and history. Plan home exercises and review in 4 weeks.',
        'confirmed_flags': [],
        'reviewer': doctor,
        'at': now - timedelta(days=4),
    }
    _store_brief(database, pid, 'approved', now - timedelta(days=5), me, [review])
    database.instructions.insert_one(
        {
            '_id': 'demo-lakshmi-instr-1',
            'patient_id': pid,
            'version': 1,
            'status': 'published',
            'language': 'ta',
            'original': 'Quadriceps strengthening: straight-leg raises 10 × 3 daily, static quads 10 × 3 daily. Avoid squatting and sitting cross-legged on the floor. Paracetamol 650 mg up to three times a day after food for pain. Review in 4 weeks.',
            'plain': 'Do the two leg exercises from the sheet three times a day. Try not to squat or sit on the floor for now. You can take paracetamol for pain, up to three tablets a day after food. Come back in four weeks.',
            'translated': 'தாளில் உள்ள இரண்டு கால் பயிற்சிகளையும் நாளுக்கு மூன்று முறை செய்யுங்கள். இப்போதைக்கு குந்தி உட்காரவோ தரையில் அமரவோ வேண்டாம். வலிக்கு உணவுக்குப் பிறகு நாளுக்கு மூன்று மாத்திரைகள் வரை பாராசிட்டமால் எடுக்கலாம். நான்கு வாரங்களில் மீண்டும் வாருங்கள்.',
            'author': doctor,
            'created_at': now - timedelta(days=4),
            'published_at': now - timedelta(days=4),
            'brief_id': 'demo-lakshmi-brief',
            'source_revision': 0,
            'override_reason': None,
            'acknowledgement': {'status': 'understood', 'at': now - timedelta(days=3), 'question': None},
            'withdrawn': None,
        }
    )
    database.care_tasks.insert_many(
        [
            {
                '_id': 'demo-lakshmi-task-1',
                'patient_id': pid,
                'title': 'Leg exercises, three times a day',
                'detail': 'Straight-leg raises and static quads, 10 each.',
                'due_date': None,
                'status': 'open',
                'instruction_id': 'demo-lakshmi-instr-1',
                'created_by': doctor,
                'created_at': now - timedelta(days=4),
                'completed_at': None,
            },
        ]
    )


def _farhan(database, now, doctor):
    pid, me = 'demo-farhan', _author('demo-farhan', 'Farhan Qureshi', 'patient')
    database.intakes.insert_one(
        {
            '_id': 'demo-farhan-intake',
            'patient_id': pid,
            'language': 'ur',
            'created_at': now - timedelta(days=8),
            'updated_at': now - timedelta(days=8),
            'updated_by': me,
            'duration': 'On and off for a month',
            'reason': 'Burning in my chest after meals and a sour taste at night.',
            'questions': '',
        }
    )
    review = {
        'outcome': 'approved',
        'note': 'Likely acid reflux. Short PPI course.',
        'confirmed_flags': [],
        'reviewer': doctor,
        'at': now - timedelta(days=7),
    }
    database.allergies.insert_one(
        {
            '_id': 'demo-farhan-allergy-1',
            'patient_id': pid,
            'substance': 'Peanuts',
            'reaction': 'Hives',
            'severity': 'moderate',
            'source': 'clinician_verified',
            'verified_by': doctor,
            'created_by': me,
            'created_at': now - timedelta(days=8),
        }
    )
    database.medications.insert_one(
        {
            '_id': 'demo-farhan-med-1',
            'patient_id': pid,
            'name': 'Pantoprazole',
            'dose': '40 mg',
            'schedule': [1, 0, 0],
            'timing': 'before_food',
            'as_needed': False,
            'started_on': '2026-12-15',
            'notes': '14 days',
            'status': 'active',
            'source': 'clinician_verified',
            'verified_by': doctor,
            'created_by': doctor,
            'created_at': now - timedelta(days=7),
            'updated_at': now - timedelta(days=7),
        }
    )
    _store_brief(database, pid, 'approved', now - timedelta(days=7, hours=2), doctor, [review])
    database.instructions.insert_one(
        {
            '_id': 'demo-farhan-instr-1',
            'patient_id': pid,
            'version': 1,
            'status': 'published',
            'language': 'en',
            'translated': '',
            'original': 'Pantoprazole 40 mg once daily before breakfast for 14 days. Avoid late, heavy meals and lying down within 2 hours of eating. Review in 2 weeks.',
            'plain': 'Take one pantoprazole every morning before breakfast for two weeks. Eat dinner earlier and lighter, and wait two hours before lying down.',
            'author': doctor,
            'created_at': now - timedelta(days=7),
            'published_at': now - timedelta(days=7),
            'brief_id': 'demo-farhan-brief',
            'source_revision': 0,
            'override_reason': None,
            'acknowledgement': {'status': 'question', 'at': now - timedelta(minutes=45), 'question': None},
            'withdrawn': None,
        }
    )
    cid = 'demo-farhan-convo'
    text = 'Can I take the pantoprazole after dinner instead of before breakfast? I keep forgetting in the morning.'
    database.conversations.insert_one(
        {
            '_id': cid,
            'patient_id': pid,
            'subject': 'Timing of tablets',
            'status': 'open',
            'brief_id': None,
            'instruction_id': 'demo-farhan-instr-1',
            'created_by': me,
            'created_at': now - timedelta(minutes=42),
            'last_message_at': now - timedelta(minutes=42),
            'last_message': {'text': text, 'author': me},
            'reads': {pid: now - timedelta(minutes=42)},
            'resolution': None,
        }
    )
    database.messages.insert_one(
        {
            '_id': db.new_id(),
            'conversation_id': cid,
            'patient_id': pid,
            'author': me,
            'text': text,
            'created_at': now - timedelta(minutes=42),
        }
    )


def _neha(database, now, doctor):
    pid, me = 'demo-neha', _author('demo-neha', 'Neha Kulkarni', 'patient')
    database.intakes.insert_one(
        {
            '_id': 'demo-neha-intake',
            'patient_id': pid,
            'language': 'mr',
            'created_at': now - timedelta(days=3),
            'updated_at': now - timedelta(days=3),
            'updated_by': me,
            'duration': 'Six months',
            'reason': 'Thyroid follow-up. I have gained some weight and feel cold more often.',
            'questions': 'Do I need to start a tablet now?',
        }
    )
    _vitals_series(database, pid, now, 'weight', 90, 68.5, 0.6, 'kg', every=10)
    review = {
        'outcome': 'flagged',
        'note': 'Need to know if she is pregnant or planning pregnancy before deciding on treatment.',
        'confirmed_flags': [],
        'reviewer': doctor,
        'at': now - timedelta(days=1),
    }
    _store_brief(database, pid, 'flagged', now - timedelta(days=2), me, [review])
    cid = 'demo-neha-convo'
    text = 'Before your visit: are you pregnant, or planning a pregnancy in the next year? It changes which treatment I would suggest.'
    database.conversations.insert_one(
        {
            '_id': cid,
            'patient_id': pid,
            'subject': 'Question about your visit',
            'status': 'open',
            'brief_id': 'demo-neha-brief',
            'instruction_id': None,
            'created_by': doctor,
            'created_at': now - timedelta(days=1),
            'last_message_at': now - timedelta(days=1),
            'last_message': {'text': text, 'author': doctor},
            'reads': {DOCTOR: now - timedelta(days=1)},
            'resolution': None,
        }
    )
    database.messages.insert_one(
        {
            '_id': db.new_id(),
            'conversation_id': cid,
            'patient_id': pid,
            'author': doctor,
            'text': text,
            'created_at': now - timedelta(days=1),
        }
    )


def demo_day() -> str:
    return datetime.now(TZ).date().isoformat()


def ensure_demo() -> bool:
    """Create the demo clinic, or rebuild it when the last build is from an earlier day."""
    if not get_settings().demo_enabled:
        return False
    org = db.db().organizations.find_one({'_id': CLINIC_ID}, {'demo_day': 1})
    if org and org.get('demo_day') == demo_day():
        return False
    # One process rebuilds; the others carry on and see the new data when it is done.
    if not cache.r().set(cache.key('lock', 'demo'), '1', nx=True, ex=60):
        return False
    try:
        reset()
        return seed()
    finally:
        cache.delete(cache.key('lock', 'demo'))


def reset() -> None:
    database = db.db()
    demo_ids = [u['_id'] for u in database.users.find({'is_demo': True}, {'_id': 1})]
    for record in database.records.find(
        {'patient_id': {'$in': demo_ids}, 'file_id': {'$ne': None}}, {'file_id': 1}
    ):
        try:
            db.files().delete(record['file_id'])
        except Exception:
            log.warning('demo file already gone', exc_info=True)
    record_ids = [r['_id'] for r in database.records.find({'patient_id': {'$in': demo_ids}}, {'_id': 1})]
    database.record_versions.delete_many({'record_id': {'$in': record_ids}})
    for name in [
        'intakes',
        'records',
        'upload_jobs',
        'briefs',
        'conversations',
        'messages',
        'instructions',
        'care_tasks',
        'medications',
        'allergies',
        'vitals',
        'appointments',
        'audit',
    ]:
        database[name].delete_many({'patient_id': {'$in': demo_ids}})
    for name in [
        'org_patients',
        'services',
        'encounters',
        'lab_orders',
        'invoices',
        'access_log',
        'org_audit',
    ]:
        database[name].delete_many({'org_id': CLINIC_ID})
    database.counters.delete_many({'_id': {'$regex': f':{CLINIC_ID}(:|$)'}})
    database.appointments.delete_many({'clinician_id': {'$in': demo_ids}})
    database.care_team.delete_many(
        {'$or': [{'patient_id': {'$in': demo_ids}}, {'clinician_id': {'$in': demo_ids}}]}
    )
    for name in ['notifications', 'sessions']:
        database[name].delete_many({'user_id': {'$in': demo_ids}})
    database.invitations.delete_many({'clinician_id': {'$in': demo_ids}})
    database.availability.delete_many({'_id': {'$in': demo_ids}})
    database.organizations.delete_one({'_id': CLINIC_ID})
    database.users.delete_many({'_id': {'$in': demo_ids}})
    if demo_ids:
        cache.delete(*[cache.key('user', uid) for uid in demo_ids])


if __name__ == '__main__':
    from ..core import logging as hb_logging

    hb_logging.configure(json_logs=False)
    db.ensure_indexes()
    if '--reset' in sys.argv:
        reset()
        print('Demo data removed.')
    print('Demo workspace created.' if seed() else 'Demo workspace already exists (or DEMO_ENABLED=false).')
