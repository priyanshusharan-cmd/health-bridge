"""Append-only activity trail per patient."""

from . import db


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
            'actor': {'id': actor['id'], 'name': actor['name'], 'role': actor['role']}
            if actor
            else {'id': None, 'name': 'HealthBridge', 'role': 'system'},
            'action': action,
            'detail': detail[:500],
            'ref': ref,
            'created_at': db.now(),
        },
        session=session,
    )
