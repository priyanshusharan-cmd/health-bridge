"""Which doctors look after which patients. Being on the care team is what lets a doctor open a chart."""

from __future__ import annotations

from . import db

WORKING_DOCTOR = {'role': 'clinician', 'status': {'$nin': ['deactivated', 'closed']}}


def doctors(patient_id: str) -> list[str]:
    """The patient's doctors who still work as doctors. A change of role or a closed account ends access."""
    ids = db.db().care_team.distinct('clinician_id', {'patient_id': patient_id})
    return db.db().users.distinct('_id', {'_id': {'$in': ids}, **WORKING_DOCTOR})


def patients(user: dict) -> list[str]:
    if user['role'] != 'clinician':
        return []
    return db.db().care_team.distinct('patient_id', {'clinician_id': user['id']})


def has(clinician_id: str, patient_id: str) -> bool:
    return bool(
        db.db().care_team.find_one({'clinician_id': clinician_id, 'patient_id': patient_id}, {'_id': 1})
    )


def join(org_id: str | None, clinician_id: str, patient_id: str, session=None) -> None:
    db.db().care_team.update_one(
        {'clinician_id': clinician_id, 'patient_id': patient_id},
        {'$setOnInsert': {'_id': db.new_id(), 'organization_id': org_id, 'created_at': db.now()}},
        upsert=True,
        session=session,
    )


def leave(clinician_id: str, patient_id: str) -> None:
    db.db().care_team.delete_one({'clinician_id': clinician_id, 'patient_id': patient_id})
