"""The demo clinic's staff and patients. Every person here is invented."""

from __future__ import annotations

from dataclasses import dataclass

CLINIC_ID = 'org-greenleaf'
CLINIC_NAME = 'Greenleaf Clinic'
MEERA, ARJUN = 'demo-meera', 'demo-arjun'
RITU, JOSEPH, ANITHA, IMRAN = 'demo-ritu', 'demo-joseph', 'demo-anitha', 'demo-imran'
ASHA, KABIR, LAKSHMI, FARHAN, NEHA = (
    'demo-asha',
    'demo-kabir',
    'demo-lakshmi',
    'demo-farhan',
    'demo-neha',
)

# Whose account each role on the sign-in page opens, in the order shown
OPENS = {
    'admin': RITU,
    'clinician': MEERA,
    'reception': JOSEPH,
    'nurse': ANITHA,
    'lab': IMRAN,
    'patient': ASHA,
}


@dataclass(frozen=True)
class StaffMember:
    id: str
    name: str
    email: str
    role: str
    department: str
    specialty: str = ''
    is_admin: bool = False


@dataclass(frozen=True)
class DemoPatient:
    id: str
    name: str
    email: str
    born: str
    sex: str
    language: str
    phone: str
    reason: str
    mode: str = 'in_person'


STAFF = [
    StaffMember(RITU, 'Ritu Deshmukh', 'admin@healthbridge.demo', 'admin', 'Administration', is_admin=True),
    StaffMember(
        MEERA,
        'Dr. Meera Shah',
        'doctor@healthbridge.demo',
        'clinician',
        'General medicine',
        'General medicine',
    ),
    StaffMember(
        ARJUN, 'Dr. Arjun Nair', 'arjun@healthbridge.demo', 'clinician', 'Orthopaedics', 'Orthopaedics'
    ),
    StaffMember(JOSEPH, 'Joseph D’Souza', 'frontdesk@healthbridge.demo', 'reception', 'Front desk'),
    StaffMember(ANITHA, 'Anitha Reddy', 'nurse@healthbridge.demo', 'nurse', 'General medicine'),
    StaffMember(IMRAN, 'Imran Sheikh', 'lab@healthbridge.demo', 'lab', 'Laboratory'),
]

PATIENTS = [
    DemoPatient(
        ASHA,
        'Asha Rao',
        'patient@healthbridge.demo',
        '1992-03-14',
        'female',
        'en',
        '+91 98450 21734',
        'Tiredness, blood report',
    ),
    DemoPatient(
        KABIR,
        'Kabir Mehta',
        'kabir@healthbridge.demo',
        '1984-07-02',
        'male',
        'hi',
        '+91 99020 44811',
        'Follow-up after discharge',
    ),
    DemoPatient(
        LAKSHMI,
        'Lakshmi Iyer',
        'lakshmi@healthbridge.demo',
        '1965-01-22',
        'female',
        'ta',
        '+91 94480 10356',
        'Knee pain',
    ),
    DemoPatient(
        FARHAN,
        'Farhan Qureshi',
        'farhan@healthbridge.demo',
        '1998-11-09',
        'male',
        'ur',
        '+91 97411 58620',
        'Acidity review',
        'video',
    ),
    DemoPatient(
        NEHA,
        'Neha Kulkarni',
        'neha@healthbridge.demo',
        '1981-05-30',
        'female',
        'mr',
        '+91 98860 37219',
        'Thyroid follow-up',
    ),
]

WALK_INS = [  # name, born, sex
    ('Savitri Hegde', '1958-04-11', 'female'),
    ('Rohan Pillai', '1996-08-23', 'male'),
    ('Fatima Ansari', '1987-12-02', 'female'),
    ('Gurpreet Singh', '1974-03-19', 'male'),
    ('Ananya Bose', '2001-06-07', 'female'),
    ('Venkatesh Murthy', '1962-10-28', 'male'),
    ('Maria Fernandes', '1979-01-15', 'female'),
    ('Suresh Patil', '1969-07-04', 'male'),
    ('Divya Krishnan', '1993-09-21', 'female'),
    ('Harish Gowda', '1984-02-12', 'male'),
    ('Zoya Khan', '1999-05-26', 'female'),
    ('Prakash Jain', '1955-11-30', 'male'),
]

_ROLES = {p.id: (p.name, p.role) for p in STAFF} | {p.id: (p.name, 'patient') for p in PATIENTS}


def signed(person_id: str) -> dict:
    """How this person appears on the documents they write."""
    name, role = _ROLES[person_id]
    return {'id': person_id, 'name': name, 'role': role}
