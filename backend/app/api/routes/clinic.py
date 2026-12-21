"""Running the clinic: patient directory, queue, consultations and the waiting-room board."""

from __future__ import annotations

import re
from datetime import UTC, date, datetime, time, timedelta
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from pydantic import BaseModel, Field, field_validator, model_validator

from ...core import audit, clock, db, events, visibility
from ...core.errors import AppError, conflict, forbidden, not_found
from ...core.people import author
from ...core.ratelimit import client_ip, hit
from ...core.security import initials
from ...services import clinic, clinical, lab, visits
from ...services import invitations as invites
from ..deps import allow, clinician, current_user, ensure_access, forget_user, log_view, org_id, registered
from ..fields import clean_email
from .health import VITALS, VitalIn

router = APIRouter(tags=['clinic'])


# ---------- Directory ----------


class PatientIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    phone: str = Field(min_length=6, max_length=24)
    date_of_birth: date | None = None
    sex: Literal['female', 'male', 'other', 'unspecified'] = 'unspecified'
    email: str = Field(default='', max_length=200)
    address: str = Field(default='', max_length=240)
    emergency_contact: str = Field(default='', max_length=160)
    confirm_new: bool = False

    @field_validator('name')
    @classmethod
    def tidy(cls, value: str) -> str:
        return ' '.join(value.split())

    @field_validator('email')
    @classmethod
    def valid_email(cls, value: str) -> str:
        return clean_email(value) if value.strip() else ''

    @field_validator('phone')
    @classmethod
    def valid_phone(cls, value: str) -> str:
        if not 6 <= len(re.sub(r'\D', '', value)) <= 15:
            raise ValueError('Enter a phone number with 6 to 15 digits.')
        return value.strip()

    @field_validator('date_of_birth')
    @classmethod
    def plausible(cls, value):
        if value and (value > clock.today() or value.year < 1900):
            raise ValueError('Enter a real date of birth.')
        return value


def digits(phone: str) -> str:
    return re.sub(r'\D', '', phone)[-10:]


def identity(user: dict, mrn: str | None = None) -> dict:
    return {
        'id': user['_id'],
        'name': user['name'],
        'initials': user.get('initials', ''),
        'phone': user.get('phone', ''),
        'sex': user.get('sex'),
        'date_of_birth': user.get('date_of_birth'),
        'age': clinical.age(user.get('date_of_birth')),
        'mrn': mrn,
        'has_login': bool(user.get('password_hash')),
        'email': user.get('email') or '',
        'address': user.get('address', ''),
        'emergency_contact': user.get('emergency_contact', ''),
    }


def identities(organization_id: str, ids: list[str]) -> dict[str, dict]:
    mrns = {
        r['patient_id']: r['mrn']
        for r in db.db().org_patients.find({'org_id': organization_id, 'patient_id': {'$in': ids}})
    }
    return {u['_id']: identity(u, mrns.get(u['_id'])) for u in db.db().users.find({'_id': {'$in': ids}})}


def org_patient(user: dict, patient_id: str) -> dict:
    row = db.db().users.find_one({'_id': patient_id, 'role': 'patient'})
    if not row or not registered(org_id(user), patient_id):
        raise not_found('That patient')
    return row


@router.get('/directory')
def directory(q: str = '', user=Depends(allow('directory'))):
    """Everyone registered at this clinic, by name, phone or hospital number. Identity only, never the chart."""
    oid, term = org_id(user), q.strip()[:80]
    rows = {r['patient_id']: r['mrn'] for r in db.db().org_patients.find({'org_id': oid})}
    query: dict = {'_id': {'$in': list(rows)}, 'role': 'patient'}
    if term:
        options = [{'name': {'$regex': re.escape(term), '$options': 'i'}}]
        if len(digits(term)) >= 4:
            options.append({'phone_digits': {'$regex': digits(term)}})
        by_number = [pid for pid, mrn in rows.items() if term.upper() in mrn]
        query['$or'] = [*options, {'_id': {'$in': by_number}}]
    return {
        'total': len(rows),
        'patients': [
            identity(u, rows[u['_id']]) for u in db.db().users.find(query).sort('name', 1).limit(60)
        ],
    }


@router.post('/directory', status_code=201)
def register(body: PatientIn, user=Depends(allow('desk'))):
    oid = org_id(user)
    if body.email and db.db().users.find_one({'email': body.email}, {'_id': 1}):
        raise AppError(
            409,
            'An account with this email already exists. Send that person an invitation instead of registering them again.',
            'email_taken',
            {'email': 'Already has an account.'},
        )
    if not body.confirm_new:
        here = [r['patient_id'] for r in db.db().org_patients.find({'org_id': oid}, {'patient_id': 1})]
        same = db.db().users.find_one(
            {
                '_id': {'$in': here},
                'phone_digits': digits(body.phone),
                'name': {'$regex': f'^{re.escape(body.name)}$', '$options': 'i'},
            }
        )
        if same:
            raise AppError(
                409,
                f'{same["name"]} is already registered with this phone number.',
                'possible_duplicate',
                {'patient_id': same['_id']},
            )
    pid = db.new_id()
    with db.transaction() as session:
        db.db().users.insert_one(
            {
                '_id': pid,
                'email': body.email or None,
                'name': body.name,
                'initials': initials(body.name),
                'password_hash': None,
                'role': 'patient',
                'language': 'en',
                'phone': body.phone,
                'phone_digits': digits(body.phone),
                'date_of_birth': body.date_of_birth.isoformat() if body.date_of_birth else None,
                'sex': body.sex,
                'address': body.address.strip(),
                'emergency_contact': body.emergency_contact.strip(),
                'status': 'active',
                'is_demo': user['is_demo'],
                'organization_id': oid,
                'clinical_rev': 0,
                'created_at': db.now(),
                'registered_by': user['id'],
            },
            session=session,
        )
        mrn = clinic.register_patient(oid, pid, user, session)
        audit.record(pid, user, 'Registered', f'Hospital number {mrn}', session=session)
    return identity(db.db().users.find_one({'_id': pid}), mrn)


@router.get('/directory/{patient_id}')
def patient_identity(patient_id: str, user=Depends(allow('directory'))):
    row = org_patient(user, patient_id)
    log_view(user, patient_id, 'contact details')
    past = list(
        db.db()
        .encounters.find(
            {'org_id': org_id(user), 'patient_id': patient_id},
            {'day': 1, 'clinician': 1, 'status': 1, 'token': 1},
        )
        .sort('arrived_at', -1)
        .limit(20)
    )
    return {**identities(org_id(user), [patient_id])[row['_id']], 'visits': db.serialize(past)}


@router.patch('/directory/{patient_id}')
def edit_patient(patient_id: str, body: PatientIn, user=Depends(allow('desk'))):
    row = org_patient(user, patient_id)
    if body.email != (row.get('email') or '') and row.get('password_hash'):
        raise conflict('This patient has a login. They change their own email in settings.')
    if body.email and db.db().users.find_one({'email': body.email, '_id': {'$ne': patient_id}}, {'_id': 1}):
        raise AppError(409, 'Another account uses this email.', 'email_taken', {'email': 'Already in use.'})
    db.db().users.update_one(
        {'_id': patient_id},
        {
            '$set': {
                'name': body.name,
                'initials': initials(body.name),
                'phone': body.phone,
                'phone_digits': digits(body.phone),
                'sex': body.sex,
                'email': body.email or None,
                'date_of_birth': body.date_of_birth.isoformat() if body.date_of_birth else None,
                'address': body.address.strip(),
                'emergency_contact': body.emergency_contact.strip(),
            }
        },
    )
    forget_user(patient_id)
    audit.record(patient_id, user, 'Contact details updated', '')
    events.changed(patient_id, 'overview', actor_id=user['id'])
    return identities(org_id(user), [patient_id])[patient_id]


@router.post('/directory/{patient_id}/invite', status_code=201)
def invite_to_login(
    patient_id: str, request: Request, background: BackgroundTasks, user=Depends(allow('desk'))
):
    """A link that lets a desk-registered patient set their own password and see their record."""
    from .invitations import deliver, invite_url

    row = org_patient(user, patient_id)
    if row.get('password_hash'):
        raise conflict('This patient already has a login.')
    if not row.get('email'):
        raise AppError(
            422,
            'Add an email address first. The link only works for that address.',
            'email_needed',
            {'email': 'Needed for the link.'},
        )
    invitation, token = invites.create_claim(user, row)
    url = invite_url(request, token)
    return {
        'url': url,
        'emailed': deliver(background, user, invitation, url),
        'email': row['email'],
        'expires_at': db.serialize(invitation['expires_at']),
    }


# ---------- Queue ----------


class CheckInIn(BaseModel):
    patient_id: str
    clinician_id: str
    appointment_id: str | None = None
    complaint: str = Field(default='', max_length=300)
    urgent: bool = False


class TriageIn(BaseModel):
    readings: list[VitalIn] = Field(default_factory=list, max_length=8)
    note: str = Field(default='', max_length=600)
    urgent: bool = False

    @model_validator(mode='after')
    def something(self):
        if not self.readings and not self.note.strip():
            raise ValueError('Enter at least one measurement or a note.')
        if len({r.type for r in self.readings}) != len(self.readings):
            raise ValueError('Enter each measurement once.')
        return self


class ReasonIn(BaseModel):
    reason: str = Field(min_length=3, max_length=300)


def encounter_or_404(encounter_id: str, user: dict) -> dict:
    row = db.db().encounters.find_one({'_id': encounter_id})
    if not row or not user.get('organization') or row['org_id'] != org_id(user):
        raise not_found('That visit')
    return row


def queue_card(row: dict, people: dict[str, dict]) -> dict:
    """What the desk, nurse and board need. Notes and diagnoses stay out of it."""
    keep = (
        '_id',
        'token',
        'status',
        'kind',
        'urgent',
        'complaint',
        'arrived_at',
        'ready_at',
        'started_at',
        'completed_at',
        'clinician',
        'triage',
        'left',
        'day',
    )
    return {**db.serialize({k: row.get(k) for k in keep}), 'patient': people.get(row['patient_id'])}


@router.get('/doctors')
def doctors(user=Depends(current_user)):
    """Doctors a person can be booked with: the clinic's own, or for a patient, those at clinics they are registered with."""
    if user['role'] == 'patient':
        orgs = [r['org_id'] for r in db.db().org_patients.find({'patient_id': user['id']}, {'org_id': 1})]
    else:
        orgs = [org_id(user)] if user.get('organization') else []
    names = {o['_id']: o['name'] for o in db.db().organizations.find({'_id': {'$in': orgs}}, {'name': 1})}
    rows = (
        db.db()
        .users.find(
            {
                'organization_id': {'$in': orgs},
                'role': 'clinician',
                'status': {'$nin': ['deactivated', 'closed']},
            }
        )
        .sort('name', 1)
    )
    out = [
        {
            'id': u['_id'],
            'name': u['name'],
            'initials': u.get('initials', ''),
            'specialty': u.get('specialty', ''),
            'department': u.get('department', ''),
            'clinic': names.get(u['organization_id']),
        }
        for u in rows
    ]
    if user['role'] == 'patient':  # their own doctors first
        own = set(events.care_team(user['id']))
        out.sort(key=lambda d: d['id'] not in own)
    return out


@router.get('/queue')
def queue(day: date | None = None, user=Depends(allow('queue'))):
    org = clinic.org_or_404(org_id(user))
    tz = clinic.clinic_zone(org)
    chosen = day or datetime.now(tz).date()
    begin = datetime.combine(chosen, time.min, tz).astimezone(UTC)
    mine = {'clinician_id': user['id']} if user['role'] == 'clinician' and not user['is_admin'] else {}
    rows = list(
        db.db()
        .encounters.find(
            {'org_id': org['_id'], '$or': [{'day': chosen.isoformat()}, {'status': 'in_consult'}], **mine}
        )
        .sort('token', 1)
    )
    doctor_ids = [
        u['_id'] for u in db.db().users.find({'organization_id': org['_id'], 'role': 'clinician'}, {'_id': 1})
    ]
    booked = list(
        db.db()
        .appointments.find(
            {
                'clinician_id': mine.get('clinician_id') or {'$in': doctor_ids},
                'status': 'booked',
                'encounter_id': {'$in': [None]},
                'starts_at': {'$gte': begin, '$lt': begin + timedelta(days=1)},
            }
        )
        .sort('starts_at', 1)
    )
    people = identities(org['_id'], list({r['patient_id'] for r in rows} | {b['patient_id'] for b in booked}))
    invoices = {}
    if 'billing' in user['permissions']:
        invoices = {
            i['encounter_id']: {'id': i['_id'], 'status': i['status'], 'balance': i['balance']}
            for i in db.db().invoices.find(
                {'encounter_id': {'$in': [r['_id'] for r in rows]}, 'status': {'$ne': 'void'}}
            )
        }
    names = {u['_id']: u['name'] for u in db.db().users.find({'_id': {'$in': doctor_ids}}, {'name': 1})}
    order = {'in_consult': 0, 'ready': 1, 'waiting': 1, 'completed': 2, 'left': 3}
    rows.sort(
        key=lambda r: (order[r['status']], not r['urgent'] if order[r['status']] == 1 else False, r['token'])
    )
    return {
        'day': chosen.isoformat(),
        'timezone': str(tz),
        'encounters': [{**queue_card(r, people), 'invoice': invoices.get(r['_id'])} for r in rows],
        'expected': [
            {
                **db.serialize({k: b.get(k) for k in ('_id', 'starts_at', 'mode', 'reason', 'clinician_id')}),
                'clinician_name': names.get(b['clinician_id']),
                'patient': people.get(b['patient_id']),
            }
            for b in booked
        ],
        'board_url': f'/board/{org["board_key"]}' if org.get('board_key') else None,
    }


@router.post('/queue', status_code=201)
def check_in(body: CheckInIn, user=Depends(allow('desk'))):
    org = clinic.org_or_404(org_id(user))
    patient, doctor, appointment = (
        org_patient(user, body.patient_id),
        clinic.doctor_or_404(org['_id'], body.clinician_id),
        None,
    )
    if body.appointment_id:
        appointment = db.db().appointments.find_one(
            {
                '_id': body.appointment_id,
                'patient_id': body.patient_id,
                'clinician_id': body.clinician_id,
                'status': 'booked',
            }
        )
        if not appointment or appointment.get('encounter_id'):
            raise conflict('This booking was already checked in or cancelled.')
    row = visits.check_in(
        org,
        patient,
        doctor,
        user,
        appointment=appointment,
        complaint=body.complaint or (appointment or {}).get('reason', ''),
        urgent=body.urgent,
    )
    return queue_card(row, identities(org['_id'], [body.patient_id]))


@router.post('/encounters/{encounter_id}/triage')
def triage(encounter_id: str, body: TriageIn, user=Depends(allow('triage'))):
    row = encounter_or_404(encounter_id, user)
    if row['status'] not in visits.OPEN:
        raise conflict('This visit is finished.')
    readings = [
        {
            'type': r.type,
            'unit': VITALS[r.type][0],
            'value': r.value,
            'systolic': r.systolic,
            'diastolic': r.diastolic,
        }
        for r in body.readings
    ]
    return queue_card(
        visits.triage(row, user, readings, body.note, body.urgent),
        identities(row['org_id'], [row['patient_id']]),
    )


@router.post('/encounters/{encounter_id}/leave')
def leave(encounter_id: str, body: ReasonIn, user=Depends(allow('desk'))):
    row = encounter_or_404(encounter_id, user)
    return queue_card(visits.leave(row, user, body.reason), identities(row['org_id'], [row['patient_id']]))


# ---------- Consultation ----------


class RxItem(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    dose: str = Field(default='', max_length=60)
    schedule: list[int] = Field(default_factory=lambda: [1, 0, 0], min_length=3, max_length=3)
    timing: Literal['before_food', 'after_food', 'with_food', 'any'] = 'after_food'
    as_needed: bool = False
    days: int | None = Field(default=None, ge=1, le=365)
    notes: str = Field(default='', max_length=200)

    @model_validator(mode='after')
    def taken(self):
        self.name = ' '.join(self.name.split())
        if any(v < 0 or v > 6 for v in self.schedule):
            raise ValueError('Use counts from 0 to 6.')
        if not self.as_needed and not any(self.schedule):
            raise ValueError(f'Say when to take {self.name}.')
        return self


class Diagnosis(BaseModel):
    text: str = Field(min_length=2, max_length=160)
    code: str = Field(default='', max_length=12)
    provisional: bool = False


class NoteIn(BaseModel):
    rev: int
    complaint: str = Field(default='', max_length=2000)
    history: str = Field(default='', max_length=6000)
    examination: str = Field(default='', max_length=6000)
    assessment: str = Field(default='', max_length=6000)
    plan: str = Field(default='', max_length=6000)
    advice: str = Field(default='', max_length=6000)
    diagnoses: list[Diagnosis] = Field(default_factory=list, max_length=12)
    prescription: list[RxItem] = Field(default_factory=list, max_length=25)
    follow_up_on: date | None = None


class SignIn(BaseModel):
    rev: int
    allergy_reason: str = Field(default='', max_length=400)


class OrderIn(BaseModel):
    service_ids: list[str] = Field(min_length=1, max_length=20)
    note: str = Field(default='', max_length=300)
    urgent: bool = False


class AddendumIn(BaseModel):
    text: str = Field(min_length=3, max_length=3000)


def full_view(row: dict, user: dict) -> dict:
    org = db.db().organizations.find_one({'_id': row['org_id']}) or {}
    orders = db.db().lab_orders.find({'encounter_id': row['_id']}, {'analytes': 0}).sort('ordered_at', 1)
    vitals = db.db().vitals.find({'encounter_id': row['_id']}).sort('type', 1)
    out = db.serialize({k: v for k, v in visibility.encounter(row, user).items() if k != 'open'})
    return {
        **out,
        'patient': identities(row['org_id'], [row['patient_id']]).get(row['patient_id']),
        'orders': db.serialize(list(orders)),
        'vitals': db.serialize(list(vitals)),
        'clinic': {k: org.get(k, '') for k in ('name', 'city', 'address', 'phone', 'registration_no')},
        'allergy_matches': visits.allergy_matches(row['patient_id'], row['note']['prescription'])
        if user['role'] == 'clinician' and row['status'] == 'in_consult'
        else [],
    }


@router.get('/encounters/{encounter_id}')
def read_encounter(encounter_id: str, user=Depends(current_user)):
    row = db.db().encounters.find_one({'_id': encounter_id})
    if not row:
        raise not_found('That visit')
    ensure_access(user, row['patient_id'])
    if user['role'] == 'patient' and row['status'] != 'completed':
        raise forbidden('Your visit summary appears once the doctor has signed it.')
    log_view(user, row['patient_id'], 'visit note')
    return full_view(row, user)


@router.get('/patients/{patient_id}/encounters')
def patient_encounters(patient_id: str, user=Depends(current_user)):
    ensure_access(user, patient_id)
    query: dict = {'patient_id': patient_id}
    if user['role'] == 'patient':
        query['status'] = 'completed'
    rows = db.db().encounters.find(query).sort('arrived_at', -1).limit(60)
    return [
        db.serialize(
            {
                '_id': r['_id'],
                'day': r['day'],
                'status': r['status'],
                'clinician': r['clinician'],
                'complaint': r['complaint'],
                'diagnoses': r['note']['diagnoses'],
                'medicines': [m['name'] for m in r['note']['prescription']],
                'follow_up_on': r['note'].get('follow_up_on'),
                'signed_at': r['signed_at'],
            }
        )
        for r in rows
    ]


@router.post('/encounters/{encounter_id}/start')
def start(encounter_id: str, user=Depends(clinician)):
    return full_view(visits.start(encounter_or_404(encounter_id, user), user), user)


@router.post('/encounters/{encounter_id}/pause')
def pause(encounter_id: str, user=Depends(clinician)):
    visits.pause(encounter_or_404(encounter_id, user), user)
    return {'ok': True}


@router.put('/encounters/{encounter_id}/note')
def save_note(encounter_id: str, body: NoteIn, user=Depends(clinician)):
    note = body.model_dump(exclude={'rev'}, mode='json')
    row = visits.save_note(encounter_or_404(encounter_id, user), user, note, body.rev)
    return {
        'rev': row['note_rev'],
        'allergy_matches': visits.allergy_matches(row['patient_id'], note['prescription']),
    }


@router.post('/encounters/{encounter_id}/sign')
def sign(encounter_id: str, body: SignIn, user=Depends(clinician)):
    return full_view(
        visits.sign(encounter_or_404(encounter_id, user), user, body.rev, body.allergy_reason), user
    )


@router.post('/encounters/{encounter_id}/orders', status_code=201)
def order_tests(encounter_id: str, body: OrderIn, user=Depends(clinician)):
    row = encounter_or_404(encounter_id, user)
    if row['clinician_id'] != user['id'] or row['status'] not in ('in_consult', 'completed'):
        raise conflict('Start the consultation before ordering tests.')
    return db.serialize(lab.order_tests(row, user, body.service_ids, body.note, body.urgent))


@router.post('/encounters/{encounter_id}/addenda', status_code=201)
def addendum(encounter_id: str, body: AddendumIn, user=Depends(clinician)):
    row = encounter_or_404(encounter_id, user)
    ensure_access(user, row['patient_id'])
    if row['status'] != 'completed':
        raise conflict('Add to the note itself while the visit is open.')
    db.db().encounters.update_one(
        {'_id': encounter_id},
        {'$push': {'addenda': {'text': body.text.strip(), 'by': author(user), 'at': db.now()}}},
    )
    audit.record(
        row['patient_id'], user, 'Note addendum', body.text.strip()[:120], ref={'encounter_id': encounter_id}
    )
    return full_view(db.db().encounters.find_one({'_id': encounter_id}), user)


# ---------- The patient's own place in line ----------


@router.get('/me/queue')
def my_place(user=Depends(current_user)):
    row = db.db().encounters.find_one({'patient_id': user['id'], 'open': True}, sort=[('arrived_at', -1)])
    if not row:
        return {'visit': None}
    now_serving = db.db().encounters.find_one(
        {'org_id': row['org_id'], 'clinician_id': row['clinician_id'], 'status': 'in_consult'}, {'token': 1}
    )
    return {
        'visit': {
            **db.serialize(
                {k: row[k] for k in ('_id', 'token', 'status', 'arrived_at', 'clinician', 'urgent')}
            ),
            'ahead': visits.ahead_of(row) if row['status'] != 'in_consult' else 0,
            'now_serving': now_serving['token'] if now_serving else None,
            'clinic': clinic.org_or_404(row['org_id'])['name'],
        }
    }


@router.get('/board/{board_key}')
def board(board_key: str, request: Request):
    """Waiting-room screen. Shows token numbers only; no names and nothing clinical."""
    hit('board', client_ip(request), 240, 600)
    org = db.db().organizations.find_one({'board_key': board_key})
    if not org:
        raise not_found('That board')
    day = clinic.local_day(org)
    rows = list(
        db.db()
        .encounters.find(
            {'org_id': org['_id'], 'day': day, 'open': True},
            {'token': 1, 'status': 1, 'clinician': 1, 'clinician_id': 1, 'urgent': 1},
        )
        .sort([('urgent', -1), ('token', 1)])
    )
    rooms: dict[str, dict] = {}
    for r in rows:
        room = rooms.setdefault(
            r['clinician_id'], {'doctor': r['clinician']['name'], 'now': None, 'next': []}
        )
        if r['status'] == 'in_consult':
            room['now'] = r['token']
        else:
            room['next'].append(r['token'])
    return {'clinic': org['name'], 'day': day, 'rooms': sorted(rooms.values(), key=lambda x: x['doctor'])}
