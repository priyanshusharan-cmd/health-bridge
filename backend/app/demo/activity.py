"""Six weeks of finished visits, then the clinic as it stands right now."""

from __future__ import annotations

import random
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from ..core.people import person
from ..core.security import initials
from ..services import billing, visits
from .batch import Batch
from .people import ANITHA, ARJUN, ASHA, CLINIC_ID, IMRAN, JOSEPH, KABIR, MEERA, WALK_INS, signed
from .timeline import SUNDAY, Timeline

HISTORY_DAYS = 42
CONSULT_FEE = {MEERA: 'CONSULT', ARJUN: 'CONSULT-ORTHO'}


@dataclass(frozen=True)
class Case:
    complaint: str
    diagnosis: str
    advice: str
    medicines: tuple[tuple[str, str, tuple[int, int, int], int], ...] = ()  # name, dose, 1-0-1, days


@dataclass(frozen=True)
class DayPattern:
    """How one doctor's ordinary day goes."""

    opens: tuple[int, int]
    busiest: int
    extra: str
    extra_chance: float
    cases: tuple[Case, ...] = field(default=())


FEVER = Case(
    'Fever and body ache for three days',
    'Viral fever',
    'Rest, drink plenty of water, and come back if the fever lasts beyond three more days.',
    (('Paracetamol', '650 mg', (1, 1, 1), 3),),
)
PRESSURE = Case(
    'Blood pressure review',
    'Essential hypertension',
    'Take the tablet every morning and note your blood pressure twice a week.',
    (('Amlodipine', '5 mg', (1, 0, 0), 30),),
)
COUGH = Case(
    'Cough and sore throat',
    'Upper respiratory infection',
    'Warm fluids and salt-water gargles. Come back if you get breathless.',
    (('Cetirizine', '10 mg', (0, 0, 1), 5),),
)
BACK = Case(
    'Lower back pain after lifting',
    'Mechanical low back pain',
    'Keep walking, avoid lifting for two weeks, and do the back stretches daily.',
    (('Paracetamol', '650 mg', (1, 0, 1), 5),),
)
ANKLE = Case(
    'Ankle twisted while running',
    'Lateral ankle sprain, right',
    'Ice the ankle, keep it raised, and wear the support for ten days.',
)
SHOULDER = Case(
    'Shoulder stiffness',
    'Adhesive capsulitis, left shoulder',
    'Do the pendulum exercises three times a day.',
    (('Etoricoxib', '60 mg', (0, 0, 1), 7),),
)
TIREDNESS = Case(
    'Tired for two weeks',
    'Fatigue, cause to be found',
    'Get the blood test done at City Diagnostics before your next visit. Come back sooner if you get more breathless or feel faint.',
)
PATTERNS = {
    MEERA: DayPattern((9, 40), 4, 'PROC-ECG', 0.2, (FEVER, PRESSURE, COUGH)),
    ARJUN: DayPattern((10, 5), 6, 'PROC-DRS', 0.25, (BACK, ANKLE, SHOULDER)),
}


class Clinic:
    """Writes visits, bills and tests the way the front desk, doctors and laboratory do."""

    def __init__(self, batch: Batch, t: Timeline, services: dict[str, dict]):
        self.batch, self.t, self.services = batch, t, services
        self.rng = random.Random(CLINIC_ID)  # the same clinic every day, so screenshots and tests agree

    def visit(
        self,
        doctor_id: str,
        patient_id: str,
        case: Case,
        status: str,
        arrived: datetime,
        *,
        measured: datetime | None = None,
        started: datetime | None = None,
        finished: datetime | None = None,
        day: str | None = None,
    ) -> dict:
        day = day or arrived.astimezone(self.t.zone).date().isoformat()
        doctor, signed_off = signed(doctor_id), status == 'completed'
        self.batch.care_team.add((doctor_id, patient_id))
        return self.batch.add(
            'encounters',
            {
                'org_id': CLINIC_ID,
                'patient_id': patient_id,
                'clinician_id': doctor_id,
                'clinician': doctor,
                'appointment_id': None,
                'kind': 'walk_in',
                'day': day,
                'token': self.batch.number(f'token:{CLINIC_ID}:{doctor_id}:{day}'),
                'status': status,
                'open': status in visits.OPEN,
                'urgent': False,
                'complaint': case.complaint,
                'arrived_at': arrived,
                'checked_in_by': signed(JOSEPH),
                'ready_at': measured,
                'triage': {'note': '', 'by': signed(ANITHA), 'at': measured} if measured else None,
                'started_at': started,
                'completed_at': finished,
                'note': _note(case) if signed_off else {**visits.EMPTY_NOTE, 'complaint': case.complaint},
                'note_rev': int(signed_off),
                'signed_by': doctor if signed_off else None,
                'signed_at': finished if signed_off else None,
                'addenda': [],
                'left': {'reason': 'Could not wait', 'by': None, 'at': finished}
                if status == 'left'
                else None,
            },
        )

    def bill(
        self,
        visit: dict,
        codes: list[str],
        when: datetime,
        paid_by: str | None,
        orders: tuple[dict, ...] = (),
    ) -> None:
        """One line per service; the last lines belong to the test orders given, in the same order."""
        refs = [None] * (len(codes) - len(orders)) + [o['_id'] for o in orders]
        row = billing.build(
            CLINIC_ID,
            visit['patient_id'],
            signed(JOSEPH),
            [billing.line(self.services[c], ref=ref) for c, ref in zip(codes, refs, strict=True)],
            visit['_id'],
            self.batch.number(f'invoice:{CLINIC_ID}:{when.year}'),
            when,
        )
        if paid_by:
            receipt = f'RCT-{self.batch.number(f"receipt:{CLINIC_ID}"):06d}'
            row |= {
                'payments': [
                    {
                        'id': f'{row["_id"]}-1',
                        'receipt': receipt,
                        'amount': row['total'],
                        'method': paid_by,
                        'reference': '',
                        'key': row['_id'],
                        'by': person(signed(JOSEPH)),
                        'at': when,
                    }
                ],
                'paid': row['total'],
                'balance': 0,
                'status': 'paid',
            }
        self.batch.add('invoices', row)

    def order(
        self,
        visit: dict,
        code: str,
        status: str,
        ordered: datetime,
        *,
        results: tuple[tuple[str, str, str, str, str], ...] = (),
        urgent: bool = False,
    ) -> dict:
        service, technician = self.services[code], signed(IMRAN)
        return self.batch.add(
            'lab_orders',
            {
                'org_id': CLINIC_ID,
                'patient_id': visit['patient_id'],
                'encounter_id': visit['_id'],
                'clinician_id': visit['clinician_id'],
                'ordered_by': visit['clinician'],
                'service_id': service['_id'],
                'code': service['code'],
                'name': service['name'],
                'analytes': service['analytes'],
                'note': '',
                'urgent': urgent,
                'accession': f'L{self.batch.number(f"lab:{CLINIC_ID}"):06d}',
                'status': status,
                'ordered_at': ordered,
                'collected': None
                if status == 'ordered'
                else {'by': technician, 'at': ordered + timedelta(minutes=15)},
                'results': [
                    dict(zip(('name', 'value', 'unit', 'interval', 'flag'), row, strict=True))
                    for row in results
                ],
                'comment': '',
                'resulted': {'by': technician, 'at': ordered + timedelta(minutes=70)} if results else None,
                'released': None,
                'record_id': None,
                'cancelled': None,
            },
        )

    def vitals(self, visit: dict) -> None:
        taken, rng = visit['ready_at'], self.rng
        for kind, unit, reading in (
            (
                'blood_pressure',
                'mmHg',
                {'systolic': rng.randint(116, 142), 'diastolic': rng.randint(72, 90)},
            ),
            ('heart_rate', 'bpm', {'value': rng.randint(68, 96)}),
            ('temperature', '°C', {'value': round(36.4 + rng.random(), 1)}),
        ):
            self.batch.add(
                'vitals',
                {
                    'patient_id': visit['patient_id'],
                    'encounter_id': visit['_id'],
                    'type': kind,
                    'unit': unit,
                    'value': None,
                    'systolic': None,
                    'diastolic': None,
                    **reading,
                    'context': 'resting',
                    'note': '',
                    'measured_at': taken,
                    'recorded_by': signed(ANITHA),
                    'created_at': taken,
                },
            )


def _note(case: Case) -> dict:
    return {
        **visits.EMPTY_NOTE,
        'complaint': case.complaint,
        'assessment': case.diagnosis,
        'plan': case.advice,
        'advice': case.advice,
        'diagnoses': [{'text': case.diagnosis, 'code': '', 'provisional': False}],
        'prescription': [
            {
                'name': name,
                'dose': dose,
                'schedule': list(schedule),
                'timing': 'after_food',
                'as_needed': False,
                'days': days,
                'notes': '',
            }
            for name, dose, schedule, days in case.medicines
        ],
    }


def fill(batch: Batch, t: Timeline, services: dict[str, dict]) -> None:
    clinic = Clinic(batch, t, services)
    people = _walk_ins(clinic)
    _history(clinic, {MEERA: people[:3], ARJUN: people[3:]})
    _earlier_visits(clinic)
    _today(clinic, people)


def _walk_ins(clinic: Clinic) -> list[str]:
    """Patients the front desk registered; they have no login of their own."""
    batch, ids = clinic.batch, []
    for i, (name, born, sex) in enumerate(WALK_INS, 1):
        phone = f'9{clinic.rng.randint(100000000, 999999999)}'
        registered = clinic.t.ago(days=63 - i * 3)
        row = batch.add(
            'users',
            {
                '_id': f'demo-walkin-{i}',
                'email': None,
                'name': name,
                'initials': initials(name),
                'password_hash': None,
                'role': 'patient',
                'status': 'active',
                'language': 'en',
                'phone': f'+91 {phone}',
                'phone_digits': phone,
                'date_of_birth': born,
                'sex': sex,
                'address': 'Bengaluru',
                'organization_id': CLINIC_ID,
                'is_demo': True,
                'clinical_rev': 0,
                'created_at': registered,
            },
        )
        register(batch, row['_id'], registered)
        ids.append(row['_id'])
    return ids


def register(batch: Batch, patient_id: str, when: datetime) -> None:
    batch.add(
        'org_patients',
        {
            'org_id': CLINIC_ID,
            'patient_id': patient_id,
            'mrn': f'HB{batch.number(f"mrn:{CLINIC_ID}"):06d}',
            'registered_by': person(signed(JOSEPH)),
            'created_at': when,
        },
    )


def _history(clinic: Clinic, lists: dict[str, list[str]]) -> None:
    t, rng = clinic.t, clinic.rng
    today = t.now.astimezone(t.zone).date()
    for back in range(HISTORY_DAYS, 0, -1):
        if (today - timedelta(days=back)).weekday() == SUNDAY:
            continue
        for doctor_id, pattern in PATTERNS.items():
            clock = t.at(back, *pattern.opens)
            for _ in range(rng.randint(1, pattern.busiest)):
                case, patient = rng.choice(pattern.cases), rng.choice(lists[doctor_id])
                arrived = clock - timedelta(minutes=rng.randint(6, 38))
                if rng.random() < 0.05:
                    clinic.visit(doctor_id, patient, case, 'left', arrived, finished=clock)
                    continue
                end = clock + timedelta(minutes=rng.randint(7, 19))
                visit = clinic.visit(
                    doctor_id,
                    patient,
                    case,
                    'completed',
                    arrived,
                    measured=arrived + timedelta(minutes=5),
                    started=clock,
                    finished=end,
                )
                codes = [CONSULT_FEE[doctor_id]]
                if rng.random() < pattern.extra_chance:
                    codes.append(pattern.extra)
                paid_by = rng.choice(['upi', 'upi', 'upi', 'cash', 'cash', 'card'])
                clinic.bill(visit, codes, arrived, paid_by if rng.random() > 0.04 else None)
                clock = end + timedelta(minutes=rng.randint(2, 14))


def _earlier_visits(clinic: Clinic) -> None:
    """The visits that Asha's and Kabir's charts refer to."""
    t = clinic.t
    first = clinic.visit(
        MEERA,
        ASHA,
        TIREDNESS,
        'completed',
        t.at(14, 10),
        measured=t.at(14, 10, 8),
        started=t.at(14, 10, 15),
        finished=t.at(14, 10, 30),
    )
    clinic.bill(first, ['CONSULT', 'PROC-ECG'], t.at(14, 10, 35), 'upi')

    review = clinic.visit(
        MEERA,
        KABIR,
        PRESSURE,
        'completed',
        t.at(1, 11, 20),
        measured=t.at(1, 11, 28),
        started=t.at(1, 11, 35),
        finished=t.at(1, 11, 50),
    )
    tests = ('LAB-A1C', 'LAB-LIP')
    orders = tuple(clinic.order(review, code, 'ordered', t.ago(hours=3)) for code in tests)
    clinic.bill(review, ['CONSULT', *tests], t.at(1, 11, 55), None, orders)


def _today(clinic: Clinic, people: list[str]) -> None:
    t = clinic.t

    def arrive(
        doctor_id: str,
        patient_id: str,
        case: Case,
        status: str,
        minutes_ago: int,
        paid_by: str | None = None,
        *,
        started: int | None = None,
        finished: int | None = None,
    ) -> dict:
        arrived = t.ago(minutes=minutes_ago)
        visit = clinic.visit(
            doctor_id,
            patient_id,
            case,
            status,
            arrived,
            measured=None if status == 'waiting' else arrived + timedelta(minutes=6),
            started=t.ago(minutes=started) if started else None,
            finished=t.ago(minutes=finished) if finished else None,
            day=t.iso_today,  # also just after midnight, when the first arrivals were yesterday
        )
        if visit['ready_at']:
            clinic.vitals(visit)
        clinic.bill(visit, [CONSULT_FEE[doctor_id]], arrived, paid_by)
        return visit

    back = arrive(ARJUN, people[3], BACK, 'completed', 88, 'upi', started=66, finished=52)
    arrive(ARJUN, people[4], ANKLE, 'completed', 61, 'cash', started=50, finished=33)
    arrive(ARJUN, people[5], SHOULDER, 'in_consult', 44, 'upi', started=9)
    arrive(ARJUN, people[6], BACK, 'ready', 31)
    arrive(ARJUN, people[7], SHOULDER, 'waiting', 12)
    pressure = arrive(MEERA, people[0], PRESSURE, 'completed', 74, 'cash', started=58, finished=41)
    arrive(MEERA, people[1], FEVER, 'ready', 26, 'upi')
    arrive(MEERA, people[2], COUGH, 'waiting', 8)

    clinic.order(
        pressure,
        'LAB-CBC',
        'resulted',
        t.ago(minutes=95),
        results=(
            ('Haemoglobin', '11.4', 'g/dL', '12 – 15.5', 'L'),
            ('Total WBC count', '7800', '/µL', '4000 – 10000', ''),
            ('Platelet count', '2.4', 'lakh/µL', '1.5 – 4.1', ''),
            ('MCV', '81', 'fL', '83 – 101', 'L'),
        ),
    )
    clinic.order(back, 'LAB-GLU', 'collected', t.ago(minutes=50), urgent=True)
