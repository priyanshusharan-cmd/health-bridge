"""Who may do what.

Each staff role gets only the areas its job needs. `is_admin` is separate from the role, so a doctor
can also run the clinic. Reading a patient's chart is never granted by an organisation role: it
requires being on that patient's care team.
"""

from __future__ import annotations

STAFF_ROLES = ('clinician', 'nurse', 'reception', 'lab', 'admin')
ROLE_LABEL = {
    'clinician': 'Doctor',
    'nurse': 'Nurse',
    'reception': 'Front desk',
    'lab': 'Laboratory',
    'admin': 'Administrator',
    'patient': 'Patient',
}

GRANTS: dict[str, frozenset[str]] = {
    # directory: find and register patients   schedule: book for anyone   queue: see today's visits
    # triage: measurements before the doctor  care: medicines, allergies, readings, visit details
    'clinician': frozenset({'directory', 'queue', 'consult', 'triage'}),
    'nurse': frozenset({'directory', 'queue', 'triage', 'care'}),
    'reception': frozenset({'directory', 'queue', 'schedule', 'billing', 'desk'}),
    'lab': frozenset({'lab'}),
    'admin': frozenset(),
    'patient': frozenset(),
}
ADMIN = frozenset(
    {'directory', 'queue', 'schedule', 'billing', 'desk', 'staff', 'catalogue', 'reports', 'clinic'}
)


def grants(user: dict) -> frozenset[str]:
    base = GRANTS.get(user.get('role', ''), frozenset())
    return base | ADMIN if user.get('is_admin') and user.get('role') != 'patient' else base


def has(user: dict, area: str) -> bool:
    return area in grants(user)
