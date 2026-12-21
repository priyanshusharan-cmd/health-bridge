"""Erasing an account and everything that belongs to it."""
from ..core import db

PATIENT_COLLECTIONS = ['intakes', 'records', 'record_versions', 'upload_jobs', 'briefs', 'conversations', 'messages',
                       'instructions', 'care_tasks', 'medications', 'allergies', 'vitals', 'appointments', 'audit']


def erase_user(user: dict) -> None:
    database = db.db()
    uid = user['id']
    if user['role'] == 'patient':
        record_ids = [r['_id'] for r in database.records.find({'patient_id': uid}, {'_id': 1, 'file_id': 1})]
        for record in database.records.find({'patient_id': uid, 'file_id': {'$ne': None}}, {'file_id': 1}):
            try:
                db.files().delete(record['file_id'])
            except Exception:
                pass
        conversation_ids = [c['_id'] for c in database.conversations.find({'patient_id': uid}, {'_id': 1})]
        database.messages.delete_many({'conversation_id': {'$in': conversation_ids}})
        database.record_versions.delete_many({'record_id': {'$in': record_ids}})
        for name in PATIENT_COLLECTIONS:
            database[name].delete_many({'patient_id': uid})
        database.care_team.delete_many({'patient_id': uid})
    else:
        database.care_team.delete_many({'clinician_id': uid})
        database.availability.delete_one({'_id': uid})
        database.invitations.delete_many({'clinician_id': uid, 'accepted_by': None})
        database.appointments.update_many({'clinician_id': uid, 'status': 'booked'}, {'$set': {'status': 'cancelled', 'cancelled': {'reason': 'Clinician account closed.', 'at': db.now()}}})
        database.organizations.delete_many({'owner_id': uid})
    database.notifications.delete_many({'user_id': uid})
    database.sessions.delete_many({'user_id': uid})
    database.users.delete_one({'_id': uid})
