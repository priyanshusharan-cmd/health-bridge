"""Clinic invitations: a clinician invites a patient by email; the patient joins their care list."""

from __future__ import annotations

from datetime import timedelta

from ..core import audit, db, events, permissions
from ..core.errors import AppError, conflict, invalid
from ..core.security import new_token, token_hash
from . import clinic

INVITE_DAYS = 7
MAX_PENDING = 50


def status_of(row: dict) -> str:
    if row.get('revoked_at'):
        return 'revoked'
    if row.get('accepted_by'):
        return 'accepted'
    if row['expires_at'] <= db.now():
        return 'expired'
    return 'pending'


def expired() -> AppError:
    return AppError(
        422,
        'This invitation link has expired or was already used. Ask your clinic for a new one.',
        'invitation_invalid',
    )


def create(clinician: dict, email: str, name: str = '') -> tuple[dict, str]:
    pending = db.db().invitations.count_documents(
        {
            'clinician_id': clinician['id'],
            'kind': {'$in': [None, 'patient']},
            'accepted_by': None,
            'revoked_at': None,
            'expires_at': {'$gt': db.now()},
        }
    )
    if pending >= MAX_PENDING:
        raise conflict(f'You have {MAX_PENDING} invitations waiting. Revoke some before sending more.')
    existing = db.db().users.find_one({'email': email})
    if existing and existing['role'] != 'patient':
        raise invalid('That email belongs to a clinic account, not a patient.')
    if existing and db.db().care_team.find_one(
        {'clinician_id': clinician['id'], 'patient_id': existing['_id']}
    ):
        raise conflict(f'{existing["name"]} is already on your care list.')
    token = new_token()
    row = {
        '_id': db.new_id(),
        'token_hash': token_hash(token),
        'email': email,
        'name': name,
        'kind': 'patient',
        'clinician_id': clinician['id'],
        'clinician_name': clinician['name'],
        'organization_id': (clinician.get('organization') or {}).get('id'),
        'created_at': db.now(),
        'expires_at': db.now() + timedelta(days=INVITE_DAYS),
        'accepted_by': None,
        'accepted_at': None,
        'revoked_at': None,
    }
    db.db().invitations.insert_one(row)
    return row, token


def _issue(by: dict, email: str, name: str, **extra) -> tuple[dict, str]:
    token = new_token()
    row = {
        '_id': db.new_id(),
        'token_hash': token_hash(token),
        'email': email,
        'name': name,
        'clinician_id': by['id'],
        'clinician_name': by['name'],
        'organization_id': by['organization']['id'],
        'created_at': db.now(),
        'expires_at': db.now() + timedelta(days=INVITE_DAYS),
        'accepted_by': None,
        'accepted_at': None,
        'revoked_at': None,
        **extra,
    }
    db.db().invitations.insert_one(row)
    return row, token


def create_staff(
    admin: dict, email: str, name: str, role: str, department: str, is_admin: bool
) -> tuple[dict, str]:
    if db.db().users.find_one({'email': email}, {'_id': 1}):
        raise conflict(
            'That email already has a HealthBridge account. Use a work address that is not registered yet.',
            'email_taken',
        )
    db.db().invitations.update_many(
        {
            'organization_id': admin['organization']['id'],
            'kind': 'staff',
            'email': email,
            'accepted_by': None,
        },
        {'$set': {'revoked_at': db.now()}},
    )
    return _issue(
        admin,
        email,
        name,
        kind='staff',
        role=role,
        department=department.strip(),
        is_admin=is_admin or role == 'admin',
    )


def create_claim(staff: dict, patient: dict) -> tuple[dict, str]:
    """A link for a patient the front desk registered, so they can take over their own record."""
    db.db().invitations.update_many(
        {'kind': 'claim', 'patient_id': patient['_id'], 'accepted_by': None},
        {'$set': {'revoked_at': db.now()}},
    )
    return _issue(staff, patient['email'], patient['name'], kind='claim', patient_id=patient['_id'])


def find_valid(token: str, email: str | None = None) -> dict:
    row = db.db().invitations.find_one({'token_hash': token_hash(token.strip())}) if token.strip() else None
    if not row or status_of(row) != 'pending':
        raise expired()
    if email is not None and row['email'] != email:
        raise AppError(
            422,
            'This invitation was sent to a different email address. Use the address it was sent to.',
            'invitation_email',
        )
    return row


def describe(token: str) -> dict:
    row = db.db().invitations.find_one({'token_hash': token_hash(token.strip())})
    if not row:
        return {'valid': False}
    org = (
        db.db().organizations.find_one({'_id': row.get('organization_id')})
        if row.get('organization_id')
        else None
    )
    clinician = db.db().users.find_one({'_id': row['clinician_id']}, {'name': 1, 'specialty': 1})
    local, _, domain = row['email'].partition('@')
    return {
        'valid': status_of(row) == 'pending',
        'status': status_of(row),
        'kind': row.get('kind', 'patient'),
        'role': permissions.ROLE_LABEL.get(row.get('role', ''), None),
        'clinic': org['name'] if org else None,
        'clinician': clinician['name'] if clinician else row.get('clinician_name'),
        'specialty': (clinician or {}).get('specialty', ''),
        'email': row['email'],
        'email_hint': f'{local[:2]}{"•" * max(len(local) - 2, 1)}@{domain}',
        'name': row.get('name', ''),
        'expires_at': db.serialize(row['expires_at']),
    }


def use(row: dict, user_id: str, session=None) -> None:
    claimed = db.db().invitations.update_one(
        {'_id': row['_id'], 'accepted_by': None, 'revoked_at': None},
        {'$set': {'accepted_by': user_id, 'accepted_at': db.now()}},
        session=session,
    )
    if claimed.modified_count != 1:
        raise AppError(422, 'This invitation was already used.', 'invitation_invalid')


def accept(row: dict, patient: dict, session=None) -> None:
    patient_id = patient.get('_id') or patient.get('id')
    if row.get('kind', 'patient') != 'patient':
        raise invalid('This link sets up a new login. Sign out, then open it again.')
    if patient.get('role') != 'patient':
        raise invalid('Only patient accounts can accept a clinic invitation.')
    use(row, patient_id, session)
    clinic.join_care_team(row.get('organization_id'), row['clinician_id'], patient_id, session)
    if row.get('organization_id'):
        clinic.register_patient(row['organization_id'], patient_id, None, session)
    audit.record(
        patient_id,
        None,
        'Joined care team',
        f'Accepted the invitation from {row.get("clinician_name", "a clinician")}.',
        session=session,
    )
    events.notify(
        [row['clinician_id']],
        'invitation.accepted',
        f'{patient["name"]} joined your care list',
        'They accepted your invitation.',
        patient_id=patient_id,
        link=f'/patients/{patient_id}',
        session=session,
    )
