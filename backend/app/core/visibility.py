"""What a patient may see of what clinicians write.

Screens hide these fields too, but the server is what decides: anything labelled "the patient does
not see it" in the app must never leave the API in a patient's response.
"""

from __future__ import annotations

PRIVATE_NOTE = ('history', 'examination', 'assessment', 'plan')


def brief(row: dict | None, user: dict) -> dict | None:
    if not row or user['role'] != 'patient':
        return row
    return {**row, 'reviews': [{k: v for k, v in r.items() if k != 'note'} for r in row.get('reviews', [])]}


def instruction(row: dict, user: dict) -> dict:
    return (
        row
        if user['role'] != 'patient'
        else {k: v for k, v in row.items() if k not in ('original', 'override_reason')}
    )


def encounter(row: dict, user: dict) -> dict:
    if user['role'] != 'patient':
        return row
    note = {k: ('' if k in PRIVATE_NOTE else v) for k, v in row['note'].items()}
    triage = {**row['triage'], 'note': ''} if row.get('triage') else None
    return {**row, 'note': note, 'triage': triage, 'allergy_override': None}
