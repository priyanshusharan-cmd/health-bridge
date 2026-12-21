"""Shared clinical bookkeeping: the patient's source revision and brief invalidation."""

from datetime import date

from ..core import clock, db


def revision(patient_id: str, session=None) -> int:
    row = db.db().users.find_one({'_id': patient_id}, {'clinical_rev': 1}, session=session)
    return int((row or {}).get('clinical_rev', 0))


def mark_outdated(patient_id: str, reason: str, session=None) -> int:
    """Something the brief depends on changed: bump the revision and retire current briefs."""
    db.db().users.update_one({'_id': patient_id}, {'$inc': {'clinical_rev': 1}}, session=session)
    result = db.db().briefs.update_many(
        {'patient_id': patient_id, 'status': {'$in': ['pending', 'approved', 'flagged']}},
        {'$set': {'status': 'outdated', 'outdated_reason': reason, 'outdated_at': db.now()}},
        session=session,
    )
    return result.modified_count


def age(date_of_birth: str | None) -> int | None:
    if not date_of_birth:
        return None
    try:
        born = date.fromisoformat(date_of_birth)
    except ValueError:
        return None
    today = clock.today()
    return today.year - born.year - ((today.month, today.day) < (born.month, born.day))
