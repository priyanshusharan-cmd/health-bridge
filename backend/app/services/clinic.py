"""Clinic basics: numbering, patient registration and the service catalogue."""

from __future__ import annotations

import re
import secrets
from datetime import datetime
from zoneinfo import ZoneInfo

from pymongo import ReturnDocument

from ..core import clock, db
from ..core.config import get_settings
from ..core.errors import conflict, not_found
from ..core.people import person

DEPARTMENTS = ['General medicine', 'Laboratory', 'Front desk']

# Starter tests. Reference intervals differ between laboratories: administrators edit them to match their own.
STARTER_TESTS = [
    (
        'LAB-CBC',
        'Complete blood count',
        35000,
        [
            {'name': 'Haemoglobin', 'unit': 'g/dL', 'low': 13.0, 'high': 17.0, 'female': [12.0, 15.5]},
            {'name': 'Total WBC count', 'unit': '/µL', 'low': 4000, 'high': 10000},
            {'name': 'Platelet count', 'unit': 'lakh/µL', 'low': 1.5, 'high': 4.1},
            {'name': 'MCV', 'unit': 'fL', 'low': 83, 'high': 101},
        ],
    ),
    (
        'LAB-GLU',
        'Fasting blood glucose',
        12000,
        [{'name': 'Glucose, fasting', 'unit': 'mg/dL', 'low': 70, 'high': 99}],
    ),
    ('LAB-A1C', 'HbA1c', 45000, [{'name': 'HbA1c', 'unit': '%', 'low': 4.0, 'high': 5.6}]),
    (
        'LAB-TSH',
        'Thyroid profile',
        55000,
        [
            {'name': 'TSH', 'unit': 'µIU/mL', 'low': 0.4, 'high': 4.2},
            {'name': 'Free T4', 'unit': 'ng/dL', 'low': 0.8, 'high': 1.8},
        ],
    ),
    (
        'LAB-LIP',
        'Lipid profile',
        60000,
        [
            {'name': 'Total cholesterol', 'unit': 'mg/dL', 'low': None, 'high': 200},
            {'name': 'LDL cholesterol', 'unit': 'mg/dL', 'low': None, 'high': 100},
            {'name': 'HDL cholesterol', 'unit': 'mg/dL', 'low': 40, 'high': None},
            {'name': 'Triglycerides', 'unit': 'mg/dL', 'low': None, 'high': 150},
        ],
    ),
    (
        'LAB-FER',
        'Serum ferritin',
        70000,
        [{'name': 'Ferritin', 'unit': 'ng/mL', 'low': 30, 'high': 400, 'female': [15, 150]}],
    ),
]


def digits(phone: str) -> str:
    return re.sub(r'\D', '', phone)[-10:]


def next_number(name: str) -> int:
    """A durable sequence. Runs outside transactions, so an aborted write can leave a gap but never a duplicate."""
    row = db.db().counters.find_one_and_update(
        {'_id': name}, {'$inc': {'value': 1}}, upsert=True, return_document=ReturnDocument.AFTER
    )
    return row['value']


def org_or_404(organization_id: str) -> dict:
    row = db.db().organizations.find_one({'_id': organization_id})
    if not row:
        raise not_found('That clinic')
    return row


def letterhead(organization_id: str) -> dict:
    """What goes at the top of a prescription, report or bill."""
    org = org_or_404(organization_id)
    return {key: org.get(key, '') for key in ('name', 'city', 'address', 'phone', 'registration_no')}


def clinic_zone(org: dict) -> ZoneInfo:
    return clock.zone(org.get('timezone'))


def local_day(org: dict, when: datetime | None = None) -> str:
    return (when or db.now()).astimezone(clinic_zone(org)).date().isoformat()


def create_org(name: str, city: str, owner_id: str, session=None, org_id: str | None = None) -> str:
    db.db().organizations.insert_one(
        {
            '_id': (new_id := org_id or db.new_id()),
            'name': name,
            'city': city,
            'address': '',
            'phone': '',
            'registration_no': '',
            'timezone': get_settings().default_timezone,
            'departments': DEPARTMENTS,
            'require_two_step': org_id is None and get_settings().staff_two_step_default,
            'board_key': secrets.token_urlsafe(9),
            'owner_id': owner_id,
            'created_at': db.now(),
        },
        session=session,
    )
    docs = [
        {
            'code': 'CONSULT',
            'name': 'Consultation',
            'category': 'consultation',
            'price': 50000,
            'analytes': [],
        }
    ]
    docs += [
        {'code': c, 'name': n, 'category': 'lab', 'price': p, 'analytes': a} for c, n, p, a in STARTER_TESTS
    ]
    docs += [
        {'code': 'PROC-ECG', 'name': 'ECG', 'category': 'procedure', 'price': 30000, 'analytes': []},
        {
            'code': 'PROC-DRS',
            'name': 'Wound dressing',
            'category': 'procedure',
            'price': 20000,
            'analytes': [],
        },
    ]
    db.db().services.insert_many(
        [
            {
                '_id': db.new_id(),
                'org_id': new_id,
                'clinician_id': None,
                'active': True,
                'created_at': db.now(),
                **d,
            }
            for d in docs
        ],
        session=session,
    )
    return new_id


def register_patient(org_id: str, patient_id: str, by: dict | None, session=None) -> str:
    """Put a patient on the clinic's books and give them a hospital number. Safe to call twice."""
    row = db.db().org_patients.find_one({'org_id': org_id, 'patient_id': patient_id}, session=session)
    if row:
        return row['mrn']
    mrn = f'HB{next_number(f"mrn:{org_id}"):06d}'
    db.db().org_patients.insert_one(
        {
            '_id': db.new_id(),
            'org_id': org_id,
            'patient_id': patient_id,
            'mrn': mrn,
            'registered_by': person(by) if by else None,
            'created_at': db.now(),
        },
        session=session,
    )
    return mrn


def doctors(organization_ids: list[str]) -> list[dict]:
    """Doctors who are working at these clinics now."""
    working = {'role': 'clinician', 'status': {'$nin': ['deactivated', 'closed']}}
    return list(db.db().users.find({'organization_id': {'$in': organization_ids}, **working}).sort('name', 1))


def setup(org: dict) -> dict:
    """What a new clinic still has to fill in, and whether it has seen anyone yet."""
    here = {'org_id': org['_id']}
    staff = staff_ids(org['_id'])
    invited = {'organization_id': org['_id'], 'kind': 'staff', 'revoked_at': None}
    done = {
        'details': bool(org.get('address') and org.get('phone')),
        'prices': db.db().services.count_documents({**here, 'updated_at': {'$exists': True}}, limit=1) > 0,
        'staff': len(staff) > 1 or db.db().invitations.count_documents(invited, limit=1) > 0,
        'hours': db.db().availability.count_documents({'_id': {'$in': staff}}, limit=1) > 0,
    }
    return {
        'steps': [{'key': key, 'done': value} for key, value in done.items()],
        'opened': db.db().encounters.count_documents(here, limit=1) > 0,
    }


def join_care_team(org_id: str | None, clinician_id: str, patient_id: str, session=None) -> None:
    db.db().care_team.update_one(
        {'clinician_id': clinician_id, 'patient_id': patient_id},
        {'$setOnInsert': {'_id': db.new_id(), 'organization_id': org_id, 'created_at': db.now()}},
        upsert=True,
        session=session,
    )


def staff_ids(org_id: str) -> list[str]:
    return [
        u['_id']
        for u in db.db().users.find(
            {
                'organization_id': org_id,
                'role': {'$ne': 'patient'},
                'status': {'$nin': ['deactivated', 'closed']},
            },
            {'_id': 1},
        )
    ]


def doctor_or_404(org_id: str, clinician_id: str) -> dict:
    row = db.db().users.find_one({'_id': clinician_id, 'organization_id': org_id, 'role': 'clinician'})
    if not row or row.get('status', 'active') != 'active':
        raise not_found('That doctor')
    return row


def service_or_404(org_id: str, service_id: str, category: str | None = None) -> dict:
    row = db.db().services.find_one({'_id': service_id, 'org_id': org_id})
    if not row or (category and row['category'] != category):
        raise not_found('That service')
    if not row['active']:
        raise conflict(f'{row["name"]} is not offered any more.')
    return row


def consultation_service(org_id: str, clinician_id: str) -> dict | None:
    """The doctor's own fee when one is set, otherwise the clinic's standard consultation."""
    rows = list(
        db.db().services.find(
            {
                'org_id': org_id,
                'category': 'consultation',
                'active': True,
                'clinician_id': {'$in': [clinician_id, None]},
            }
        )
    )
    return next((r for r in rows if r['clinician_id'] == clinician_id), rows[0] if rows else None)
