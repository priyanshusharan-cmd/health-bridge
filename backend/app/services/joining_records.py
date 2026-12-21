"""Adding a record the clinic made to an account its patient already has.

The front desk registers people without a login. Someone who has an account from another clinic opens the
clinic's link while signed in, and that record moves into their account. Families share email addresses, and
two people's records must never mix, so the date of birth has to be known on both sides and agree.
"""

from __future__ import annotations

from ..core import audit, db, events
from ..core.errors import AppError, conflict, invalid
from . import clinical, invitations

ONCE_EACH = {
    'org_patients': 'org_id',
    'care_team': 'clinician_id',
}  # one row for each of these and the patient
FILLED_IN = ('phone', 'phone_digits', 'address', 'emergency_contact')


def add(invitation: dict, account: dict) -> None:
    """`account` is the signed-in patient, whose email the link was sent to."""
    if account['role'] != 'patient':
        raise invalid('Only patient accounts can have a clinic record.')
    with db.transaction() as session:
        record = db.db().users.find_one(invitations.unclaimed(invitation), session=session)
        if not record:
            raise invitations.expired()
        _same_person(record, account)
        old, new = record['_id'], account['id']
        if db.db().encounters.find_one({'patient_id': old, 'open': True}, {'_id': 1}, session=session):
            raise conflict('Your visit is still in progress. Open this link again when it has finished.')
        invitations.use(invitation, new, session)
        _renumber(old, new, session)
        _drop_repeats(old, new, session)
        for name in (*db.OF_PATIENT, *db.OF_CLINIC):
            db.db()[name].update_many({'patient_id': old}, {'$set': {'patient_id': new}}, session=session)
        _keep_one_set_of_instructions(new, session)
        _readdress_notifications(old, new, session)
        db.db().users.delete_one({'_id': old}, session=session)
        _fill_in(new, record, session)
        clinical.mark_outdated(new, 'A clinic added its record.', session)
        clinic = db.db().organizations.find_one({'_id': invitation['organization_id']}, {'name': 1})
        audit.record(new, None, 'Clinic record added', f'From {clinic["name"]}.', session=session)
    events.changed(new, 'overview', 'records', 'visits', 'appointments')


def _same_person(record: dict, account: dict) -> None:
    if not account.get('date_of_birth'):
        raise AppError(
            409, 'Add your date of birth in Settings first, then open this link again.', 'birth_date_needed'
        )
    if not record.get('date_of_birth'):
        raise conflict('The clinic has no date of birth on your record. Ask the front desk to add it first.')
    if record['date_of_birth'] != account['date_of_birth']:
        raise conflict(
            'The date of birth in your account does not match the clinic’s record. Check yours in Settings, or ask '
            'the front desk to check theirs.'
        )


def _renumber(old: str, new: str, session) -> None:
    """Instructions and summaries are numbered per patient, so the ones that move carry on from the account's."""
    for name in ('instructions', 'briefs'):
        have = db.db()[name].count_documents({'patient_id': new}, session=session)
        db.db()[name].update_many({'patient_id': old}, {'$inc': {'version': have}}, session=session)


def _drop_repeats(old: str, new: str, session) -> None:
    """The account may already be at this clinic or with this doctor. Its own row stays."""
    for name, other in ONCE_EACH.items():
        have = db.db()[name].distinct(other, {'patient_id': new}, session=session)
        db.db()[name].delete_many({'patient_id': old, other: {'$in': have}}, session=session)


def _keep_one_set_of_instructions(patient_id: str, session) -> None:
    """A patient follows one set at a time: the newest."""
    current = {'patient_id': patient_id, 'status': 'published'}
    newest = db.db().instructions.find_one(current, sort=[('published_at', -1)], session=session)
    if newest:
        db.db().instructions.update_many(
            {**current, '_id': {'$ne': newest['_id']}},
            {'$set': {'status': 'superseded', 'superseded_at': db.now()}},
            session=session,
        )


def _readdress_notifications(old: str, new: str, session) -> None:
    db.db().notifications.update_many({'user_id': old}, {'$set': {'user_id': new}}, session=session)
    link = {'$replaceOne': {'input': '$link', 'find': old, 'replacement': new}}
    db.db().notifications.update_many(
        {'patient_id': old}, [{'$set': {'patient_id': new, 'link': link}}], session=session
    )


def _fill_in(patient_id: str, record: dict, session) -> None:
    """Contact details the clinic knew and the account did not have."""
    account = db.db().users.find_one({'_id': patient_id}, session=session)
    missing = {key: record[key] for key in FILLED_IN if record.get(key) and not account.get(key)}
    if missing:
        db.db().users.update_one({'_id': patient_id}, {'$set': missing}, session=session)
