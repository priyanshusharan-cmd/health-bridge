"""Who may open which patient, and the log of who did."""

from __future__ import annotations

from ..core import cache, db, permissions
from ..core.errors import forbidden, not_found
from ..core.people import author
from ..services.directory import is_registered
from .deps import org_id

VIEW_LOG_SECONDS = 3600

# What the patient reads in "Who opened your record"
OPENED = {
    'chart': 'chart',
    'care': 'medicines, allergies and readings',
    'schedule': 'appointments',
    'billing': 'bills',
}


def on_care_team(user: dict, patient_id: str) -> bool:
    return (
        user['role'] == 'clinician'
        and db.db().care_team.count_documents({'clinician_id': user['id'], 'patient_id': patient_id}, limit=1)
        > 0
    )


def can_access(user: dict, patient_id: str, area: str = 'chart') -> bool:
    """`chart` covers records, briefs, notes and messages. Other areas follow the role's grants."""
    if user['role'] == 'patient':
        return user['id'] == patient_id
    if on_care_team(user, patient_id):
        return True
    return (
        area != 'chart'
        and bool(user.get('organization'))
        and permissions.has(user, area)
        and is_registered(org_id(user), patient_id)
    )


def ensure_access(user: dict, patient_id: str, area: str = 'chart') -> None:
    """Refuse people without access, and note everyone else in the patient's access log."""
    if can_access(user, patient_id, area):
        whole_chart = user['role'] == 'clinician' and area == 'care'
        log_view(user, patient_id, OPENED['chart' if whole_chart else area])
        return
    if user['role'] == 'patient':
        raise forbidden('You can only see your own records.')
    raise forbidden(
        'This patient is not on your care list.'
        if user['role'] == 'clinician'
        else 'Your role does not include this part of the record.'
    )


def log_view(user: dict, patient_id: str, what: str) -> None:
    """Note that a staff member opened this patient's information, once per person and hour."""
    if user['role'] == 'patient':
        return
    if cache.r().set(cache.key('viewed', user['id'], patient_id, what), '1', ex=VIEW_LOG_SECONDS, nx=True):
        db.db().access_log.insert_one(
            {
                '_id': db.new_id(),
                'org_id': (user.get('organization') or {}).get('id'),
                'patient_id': patient_id,
                'user': author(user),
                'what': what,
                'at': db.now(),
            }
        )


def patient_or_404(patient_id: str) -> dict:
    row = db.db().users.find_one({'_id': patient_id, 'role': 'patient', 'status': {'$ne': 'closed'}})
    if not row:
        raise not_found('That patient')
    return row
