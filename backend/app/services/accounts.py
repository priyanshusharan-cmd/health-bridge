"""Closing an account.

A patient's own material is erased. Signed visit notes, laboratory reports issued by the clinic and
invoices are the clinic's records, which it has to keep, so those stay under the patient's name with
no login attached. A clinic cannot be left without an administrator.
"""

import contextlib

from gridfs.errors import NoFile

from ..core import db
from ..core.errors import conflict
from . import two_step

PATIENT_COLLECTIONS = [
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
]


def erase_user(user: dict) -> None:
    database = db.db()
    uid = user['id']
    two_step.forget_devices(uid)
    if user['role'] == 'patient':
        record_ids = [r['_id'] for r in database.records.find({'patient_id': uid}, {'_id': 1, 'file_id': 1})]
        for record in database.records.find({'patient_id': uid, 'file_id': {'$ne': None}}, {'file_id': 1}):
            with contextlib.suppress(NoFile):
                db.files().delete(record['file_id'])
        conversation_ids = [c['_id'] for c in database.conversations.find({'patient_id': uid}, {'_id': 1})]
        database.messages.delete_many({'conversation_id': {'$in': conversation_ids}})
        database.record_versions.delete_many({'record_id': {'$in': record_ids}})
        for name in PATIENT_COLLECTIONS:
            database[name].delete_many({'patient_id': uid})
        database.care_team.delete_many({'patient_id': uid})
        database.invitations.delete_many({'$or': [{'accepted_by': uid}, {'patient_id': uid}]})
        kept = database.encounters.find_one({'patient_id': uid}, {'_id': 1}) or database.invoices.find_one(
            {'patient_id': uid}, {'_id': 1}
        )
        if kept:
            database.notifications.delete_many({'user_id': uid})
            database.sessions.delete_many({'user_id': uid})
            database.users.update_one(
                {'_id': uid},
                {
                    '$set': {
                        'status': 'closed',
                        'email': None,
                        'password_hash': None,
                        'phone': '',
                        'phone_digits': '',
                        'address': '',
                        'emergency_contact': '',
                        'closed_at': db.now(),
                    },
                    '$unset': {'two_step': '', 'two_step_pending': ''},
                },
            )
            return
        database.org_patients.delete_many({'patient_id': uid})
    else:
        colleagues = {
            'organization_id': (user.get('organization') or {}).get('id'),
            '_id': {'$ne': uid},
            'role': {'$ne': 'patient'},
            'status': {'$nin': ['deactivated', 'closed']},
        }
        others = database.users.count_documents(colleagues)
        if (
            others
            and user.get('is_admin')
            and not database.users.count_documents({**colleagues, 'is_admin': True})
        ):
            raise conflict(
                'You are the only administrator. Give a colleague administrator access before closing your account.',
                'last_admin',
            )
        if database.encounters.find_one({'clinician_id': uid, 'open': True}, {'_id': 1}):
            raise conflict("You have patients waiting. Complete today's queue first.")
        database.care_team.delete_many({'clinician_id': uid})
        database.availability.delete_one({'_id': uid})
        database.invitations.delete_many({'clinician_id': uid, 'accepted_by': None})
        database.appointments.update_many(
            {'clinician_id': uid, 'status': 'booked'},
            {
                '$set': {
                    'status': 'cancelled',
                    'cancelled': {'reason': 'Clinician account closed.', 'at': db.now()},
                }
            },
        )
        signed = database.encounters.find_one({'clinician_id': uid}, {'_id': 1})
        if others or signed:
            database.sessions.delete_many({'user_id': uid})
            database.users.update_one(
                {'_id': uid},
                {
                    '$set': {
                        'status': 'closed',
                        'email': None,
                        'password_hash': None,
                        'phone': '',
                        'closed_at': db.now(),
                    },
                    '$unset': {'two_step': '', 'two_step_pending': ''},
                },
            )
            return
        database.organizations.delete_many({'owner_id': uid})
    database.notifications.delete_many({'user_id': uid})
    database.sessions.delete_many({'user_id': uid})
    database.users.delete_one({'_id': uid})
