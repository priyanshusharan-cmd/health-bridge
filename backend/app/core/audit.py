"""Append-only activity trails: one per patient, and one per clinic."""

from . import db
from .people import author, person


def record(
    patient_id: str,
    actor: dict | None,
    action: str,
    detail: str = '',
    *,
    session=None,
    ref: dict | None = None,
) -> None:
    db.db().audit.insert_one(
        {
            '_id': db.new_id(),
            'patient_id': patient_id,
            'actor': author(actor) if actor else {'id': None, 'name': 'HealthBridge', 'role': 'system'},
            'action': action,
            'detail': detail[:500],
            'ref': ref,
            'created_at': db.now(),
        },
        session=session,
    )


def record_clinic(admin: dict, action: str, detail: str) -> None:
    """An administrative change, shown in the clinic's own activity list."""
    db.db().org_audit.insert_one(
        {
            '_id': db.new_id(),
            'org_id': admin['organization']['id'],
            'actor': person(admin),
            'action': action,
            'detail': detail[:300],
            'at': db.now(),
        }
    )
