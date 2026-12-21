"""Changing the email of an account, and closing it.

When an account closes, a patient's own material is erased. Signed visit notes, laboratory reports issued by the clinic and
invoices are the clinic's records, which it has to keep, so those stay under the patient's name with
no login attached. A clinic with colleagues cannot be left without an administrator, and one that has
registered patients is never deleted.
"""

from __future__ import annotations

import contextlib

from gridfs.errors import NoFile
from pymongo.errors import DuplicateKeyError

from ..core import audit, db
from ..core.errors import conflict
from . import scheduling, two_step

OF_PATIENT = (
    'intakes',
    'records',
    'record_versions',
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
    'care_team',
)
NO_LOGIN = {
    'status': 'closed',
    'email': None,
    'contact_email': None,
    'password_hash': None,
    'phone': '',
    'phone_digits': '',
    'address': '',
    'emergency_contact': '',
}


def change_email(user: dict, email: str) -> None:
    """The caller has already checked that this person reads mail sent to the new address."""
    try:
        moved = db.db().users.update_one(
            {'_id': user['id'], 'email': user['email'], 'status': 'active'},
            {'$set': {'email': email, 'email_verified_at': db.now()}},
        )
    except DuplicateKeyError:
        moved = None
    if not moved or not moved.modified_count:
        raise conflict('That email cannot be used. Start again with another one.', 'email_taken')
    if user['role'] == 'patient':
        audit.record(user['id'], user, 'Sign-in email changed')
    else:
        audit.record_clinic(user, 'Sign-in email changed', user['name'])


def erase_user(user: dict) -> None:
    uid = user['id']
    name_stays = _erase_patient(uid) if user['role'] == 'patient' else _leave_clinic(user)
    two_step.forget_devices(uid)
    db.db().notifications.delete_many({'user_id': uid})
    db.db().sessions.delete_many({'user_id': uid})
    if name_stays:
        db.db().users.update_one(
            {'_id': uid},
            {
                '$set': {**NO_LOGIN, 'closed_at': db.now()},
                '$unset': {'two_step': '', 'two_step_pending': ''},
            },
        )
    else:
        db.db().users.delete_one({'_id': uid})


def _erase_patient(uid: str) -> bool:
    """Returns whether a clinic has visits or bills it must keep under this name."""
    database, theirs = db.db(), {'patient_id': uid}
    records = list(database.records.find(theirs, {'file_id': 1}))
    for record in records:
        if record.get('file_id'):
            with contextlib.suppress(NoFile):
                db.files().delete(record['file_id'])
    database.record_versions.delete_many({'record_id': {'$in': [r['_id'] for r in records]}})
    conversations = database.conversations.distinct('_id', theirs)
    database.messages.delete_many({'conversation_id': {'$in': conversations}})
    for name in OF_PATIENT:
        database[name].delete_many(theirs)
    database.invitations.delete_many({'$or': [{'accepted_by': uid}, theirs]})
    if database.encounters.find_one(theirs, {'_id': 1}) or database.invoices.find_one(theirs, {'_id': 1}):
        return True
    database.org_patients.delete_many(theirs)
    return False


def _leave_clinic(user: dict) -> bool:
    """Returns whether the clinic goes on, and with it the notes this person signed."""
    database, uid, org_id = db.db(), user['id'], user['organization']['id']
    colleagues = {'organization_id': org_id, '_id': {'$ne': uid}, 'role': {'$ne': 'patient'}}
    working = {**colleagues, 'status': {'$nin': ['deactivated', 'closed']}}
    if (
        user.get('is_admin')
        and database.users.find_one(working, {'_id': 1})
        and not database.users.find_one({**working, 'is_admin': True}, {'_id': 1})
    ):
        raise conflict(
            'You are the only administrator. Give a colleague administrator access before closing your account.',
            'last_admin',
        )
    if database.encounters.find_one({'clinician_id': uid, 'open': True}, {'_id': 1}):
        raise conflict("You have patients waiting. Complete today's queue first.")
    scheduling.stop_seeing_patients(user, by=user)
    database.care_team.delete_many({'clinician_id': uid})
    database.availability.delete_one({'_id': uid})
    database.invitations.delete_many({'clinician_id': uid, 'accepted_by': None})
    if database.users.find_one(colleagues, {'_id': 1}) or database.org_patients.find_one(
        {'org_id': org_id}, {'_id': 1}
    ):
        return True
    _delete_clinic(org_id)
    return False


def _delete_clinic(org_id: str) -> None:
    """Only for a clinic that never registered anyone and has no other staff."""
    database = db.db()
    database.services.delete_many({'org_id': org_id})
    database.org_audit.delete_many({'org_id': org_id})
    database.invitations.delete_many({'organization_id': org_id})
    database.organizations.delete_one({'_id': org_id})
