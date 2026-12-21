"""The clinic's patient register: who its patients are and how to reach them. Nothing clinical.

The address the front desk writes down is `contact_email`. It becomes `email`, the one that signs in, only
when the person proves it is theirs. So a mistyped or borrowed address opens nothing and blocks nobody.
"""

from __future__ import annotations

import re

from ..core import audit, db
from ..core.errors import AppError, conflict, not_found
from ..core.security import initials
from . import clinic, clinical, invitations

SHOWN = 60
VISITS_SHOWN = 20
MIN_PHONE_DIGITS = 4  # fewer would match half the register


def address(patient: dict) -> str:
    return patient.get('email') or patient.get('contact_email') or ''


def identity(patient: dict, mrn: str | None = None) -> dict:
    return {
        'id': patient['_id'],
        'name': patient['name'],
        'initials': patient.get('initials', ''),
        'phone': patient.get('phone', ''),
        'sex': patient.get('sex'),
        'date_of_birth': patient.get('date_of_birth'),
        'age': clinical.age(patient.get('date_of_birth')),
        'mrn': mrn,
        'has_login': bool(patient.get('password_hash')),
        'email': address(patient),
        'address': patient.get('address', ''),
        'emergency_contact': patient.get('emergency_contact', ''),
    }


def identities(organization_id: str, ids: list[str]) -> dict[str, dict]:
    numbers = {
        r['patient_id']: r['mrn']
        for r in db.db().org_patients.find({'org_id': organization_id, 'patient_id': {'$in': ids}})
    }
    return {u['_id']: identity(u, numbers.get(u['_id'])) for u in db.db().users.find({'_id': {'$in': ids}})}


def is_registered(organization_id: str, patient_id: str) -> bool:
    found = db.db().org_patients.find_one({'org_id': organization_id, 'patient_id': patient_id}, {'_id': 1})
    return found is not None


def find(organization_id: str, patient_id: str) -> dict:
    row = db.db().users.find_one({'_id': patient_id, 'role': 'patient'})
    if not row or not is_registered(organization_id, patient_id):
        raise not_found('That patient')
    return row


def search(organization_id: str, term: str) -> dict:
    """Patients by name, phone or hospital number."""
    numbers = {
        r['patient_id']: r['mrn']
        for r in db.db().org_patients.find({'org_id': organization_id}, {'patient_id': 1, 'mrn': 1})
    }
    query: dict = {'_id': {'$in': list(numbers)}, 'role': 'patient'}
    if term := term.strip():
        by_number = [pid for pid, mrn in numbers.items() if term.upper() in mrn]
        query['$or'] = [{'name': {'$regex': re.escape(term), '$options': 'i'}}, {'_id': {'$in': by_number}}]
        phone = clinic.digits(term)
        if len(phone) >= MIN_PHONE_DIGITS:
            query['$or'].append({'phone_digits': {'$regex': phone}})
    rows = db.db().users.find(query).sort('name', 1).limit(SHOWN)
    return {'total': len(numbers), 'patients': [identity(u, numbers[u['_id']]) for u in rows]}


def past_visits(organization_id: str, patient_id: str) -> list[dict]:
    """Dates and doctors only, for the front desk."""
    return list(
        db.db()
        .encounters.find(
            {'org_id': organization_id, 'patient_id': patient_id},
            {'day': 1, 'clinician': 1, 'status': 1, 'token': 1},
        )
        .sort('arrived_at', -1)
        .limit(VISITS_SHOWN)
    )


def _contact(details: dict) -> dict:
    """The part of a patient's account that the front desk fills in."""
    born = details['date_of_birth']
    return {
        'name': details['name'],
        'initials': initials(details['name']),
        'phone': details['phone'],
        'phone_digits': clinic.digits(details['phone']),
        'date_of_birth': born.isoformat() if born else None,
        'sex': details['sex'],
        'address': details['address'],
        'emergency_contact': details['emergency_contact'],
    }


def register(organization_id: str, details: dict, by: dict, *, confirm_new: bool) -> dict:
    if not confirm_new:
        _refuse_duplicate(organization_id, details)
    patient = {
        '_id': db.new_id(),
        **_contact(details),
        'email': None,
        'contact_email': details['email'] or None,
        'password_hash': None,
        'role': 'patient',
        'language': 'en',
        'status': 'active',
        'is_demo': by['is_demo'],
        'organization_id': organization_id,
        'clinical_rev': 0,
        'created_at': db.now(),
        'registered_by': by['id'],
    }
    with db.transaction() as session:
        db.db().users.insert_one(patient, session=session)
        mrn = clinic.register_patient(organization_id, patient['_id'], by, session)
        audit.record(patient['_id'], by, 'Registered', f'Hospital number {mrn}', session=session)
    return identity(patient, mrn)


def _refuse_duplicate(organization_id: str, details: dict) -> None:
    here = db.db().org_patients.distinct('patient_id', {'org_id': organization_id})
    same = db.db().users.find_one(
        {
            '_id': {'$in': here},
            'phone_digits': clinic.digits(details['phone']),
            'name': {'$regex': f'^{re.escape(details["name"])}$', '$options': 'i'},
        }
    )
    if same:
        raise AppError(
            409,
            f'{same["name"]} is already registered with this phone number.',
            'possible_duplicate',
            {'patient_id': same['_id']},
        )


def edit(organization_id: str, patient_id: str, details: dict, by: dict) -> dict:
    row, changes = find(organization_id, patient_id), _contact(details)
    if not row.get('password_hash'):
        changes['contact_email'] = details['email'] or None
        if changes['contact_email'] != row.get('contact_email'):
            invitations.withdraw_claims(patient_id)  # the old address may belong to someone else
    elif details['email'] != row['email']:
        raise conflict('This patient has a login. They change their own email in settings.')
    db.db().users.update_one({'_id': patient_id}, {'$set': changes})
    audit.record(patient_id, by, 'Contact details updated')
    return identities(organization_id, [patient_id])[patient_id]
