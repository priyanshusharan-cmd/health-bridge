"""Laboratory worklist, billing desk and clinic administration."""

from __future__ import annotations

import statistics
from datetime import UTC, date, datetime, time, timedelta
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from pydantic import BaseModel, Field, field_validator, model_validator

from ...core import cache, db, permissions
from ...core.errors import AppError, conflict, invalid, not_found
from ...core.people import person
from ...core.ratelimit import hit
from ...services import billing, clinic, lab, mail, two_step
from ...services import invitations as invites
from ..deps import allow, current_user, end_all_sessions, ensure_access, forget_user, org_id
from .auth import clean_email
from .clinic import ReasonIn, identities, org_patient
from .invitations import deliver, invite_url

router = APIRouter(tags=['operations'])


# ---------- Laboratory ----------


class ResultsIn(BaseModel):
    values: dict[str, str] = Field(max_length=40)
    comment: str = Field(default='', max_length=600)


def order_or_404(order_id: str, organization_id: str) -> dict:
    row = db.db().lab_orders.find_one({'_id': order_id, 'org_id': organization_id})
    if not row:
        raise not_found('That test')
    return row


@router.get('/lab/orders')
def worklist(view: Literal['open', 'released', 'cancelled'] = 'open', user=Depends(allow('lab'))):
    oid = org_id(user)
    status = {
        'open': {'$in': ['ordered', 'collected', 'resulted']},
        'released': 'released',
        'cancelled': 'cancelled',
    }[view]
    rows = list(
        db.db()
        .lab_orders.find({'org_id': oid, 'status': status})
        .sort([('urgent', -1), ('ordered_at', 1 if view == 'open' else -1)])
        .limit(200)
    )
    people = identities(oid, list({r['patient_id'] for r in rows}))
    out = []
    for r in rows:
        person = people.get(r['patient_id']) or {}
        for a in r['analytes']:
            a['interval'] = lab.interval_text(*lab.interval(a, person.get('sex')))
        out.append(
            {
                **db.serialize(r),
                'patient': {k: person.get(k) for k in ('id', 'name', 'initials', 'age', 'sex', 'mrn')},
            }
        )
    return out


@router.post('/lab/orders/{order_id}/collect')
def collect(order_id: str, user=Depends(allow('lab'))):
    return db.serialize(lab.collect(order_or_404(order_id, org_id(user)), user))


@router.post('/lab/orders/{order_id}/results')
def results(order_id: str, body: ResultsIn, user=Depends(allow('lab'))):
    return db.serialize(
        lab.enter_results(
            order_or_404(order_id, org_id(user)),
            user,
            {k: v[:60] for k, v in body.values.items()},
            body.comment,
        )
    )


@router.post('/lab/orders/{order_id}/release')
def release(order_id: str, user=Depends(allow('lab'))):
    return db.serialize(lab.release(order_or_404(order_id, org_id(user)), user))


@router.post('/lab/orders/{order_id}/cancel')
def cancel_order(order_id: str, body: ReasonIn, user=Depends(current_user)):
    if not user.get('organization') or not (permissions.has(user, 'lab') or user['role'] == 'clinician'):
        raise not_found('That test')
    order = order_or_404(order_id, org_id(user))
    if user['role'] == 'clinician' and order['clinician_id'] != user['id']:
        raise conflict('Only the doctor who ordered this test, or the laboratory, can cancel it.')
    return db.serialize(lab.cancel(order, user, body.reason.strip()))


# ---------- Billing ----------


class InvoiceLine(BaseModel):
    service_id: str
    quantity: int = Field(default=1, ge=1, le=50)


class InvoiceIn(BaseModel):
    patient_id: str
    items: list[InvoiceLine] = Field(min_length=1, max_length=30)


class PaymentIn(BaseModel):
    amount: int = Field(gt=0, le=100_000_000, description='Paise')
    method: Literal['cash', 'upi', 'card', 'insurance', 'other']
    reference: str = Field(default='', max_length=80)
    key: str = Field(min_length=8, max_length=80, description='Same key for a retry of the same payment')


class DiscountIn(BaseModel):
    amount: int = Field(ge=0, le=100_000_000)
    reason: str = Field(default='', max_length=200)


class RefundIn(BaseModel):
    amount: int = Field(gt=0, le=100_000_000)
    reason: str = Field(min_length=3, max_length=200)


def invoice_view(row: dict, people: dict | None = None) -> dict:
    out = db.serialize(row)
    for p in out['payments']:
        p.pop('key', None)
    if people is not None:
        out['patient'] = people.get(row['patient_id'])
    return out


@router.get('/invoices')
def list_invoices(status: Literal['due', 'paid', 'void', 'all'] = 'due', user=Depends(allow('billing'))):
    oid = org_id(user)
    wanted = {'due': {'$in': ['open', 'part_paid']}, 'paid': 'paid', 'void': 'void'}
    query = {'org_id': oid, **({'status': wanted[status]} if status != 'all' else {})}
    rows = list(db.db().invoices.find(query).sort('created_at', -1).limit(200))
    org = clinic.org_or_404(oid)
    tz = clinic.clinic_zone(org)
    begin = datetime.combine(datetime.now(tz).date(), time.min, tz).astimezone(UTC)
    taken = {
        r['_id']: r['amount']
        for r in db.db().invoices.aggregate(
            [
                {'$match': {'org_id': oid, 'payments.at': {'$gte': begin}}},
                {'$unwind': '$payments'},
                {'$match': {'payments.at': {'$gte': begin}}},
                {'$group': {'_id': '$payments.method', 'amount': {'$sum': '$payments.amount'}}},
            ]
        )
    }
    due = next(
        iter(
            db.db().invoices.aggregate(
                [
                    {'$match': {'org_id': oid, 'status': {'$in': ['open', 'part_paid']}}},
                    {'$group': {'_id': None, 'amount': {'$sum': '$balance'}, 'count': {'$sum': 1}}},
                ]
            )
        ),
        None,
    )
    people = identities(oid, list({r['patient_id'] for r in rows}))
    return {
        'invoices': [invoice_view(r, people) for r in rows],
        'taken_today': taken,
        'due': {'amount': due['amount'], 'count': due['count']} if due else {'amount': 0, 'count': 0},
    }


@router.get('/patients/{patient_id}/invoices')
def patient_invoices(patient_id: str, user=Depends(current_user)):
    ensure_access(user, patient_id, 'billing')
    query: dict = {'patient_id': patient_id}
    if user['role'] != 'patient':
        query['org_id'] = org_id(user)
    return [invoice_view(r) for r in db.db().invoices.find(query).sort('created_at', -1).limit(100)]


@router.get('/invoices/{invoice_id}')
def read_invoice(invoice_id: str, user=Depends(current_user)):
    row = billing.invoice_or_404(invoice_id)
    ensure_access(user, row['patient_id'], 'billing')
    if user['role'] != 'patient' and row['org_id'] != org_id(user):
        raise not_found('That invoice')
    org = clinic.org_or_404(row['org_id'])
    return {
        **invoice_view(row, identities(row['org_id'], [row['patient_id']])),
        'clinic': {k: org.get(k, '') for k in ('name', 'city', 'address', 'phone', 'registration_no')},
    }


def own(invoice_id: str, user: dict) -> dict:
    return billing.invoice_or_404(invoice_id, org_id(user))


@router.post('/invoices', status_code=201)
def create_invoice(body: InvoiceIn, user=Depends(allow('billing'))):
    org_patient(user, body.patient_id)
    items = [billing.line(clinic.service_or_404(org_id(user), i.service_id), i.quantity) for i in body.items]
    return invoice_view(billing.create(org_id(user), body.patient_id, user, items))


@router.post('/invoices/{invoice_id}/items')
def add_item(invoice_id: str, body: InvoiceLine, user=Depends(allow('billing'))):
    service = clinic.service_or_404(org_id(user), body.service_id)
    if service['category'] == 'lab':
        raise invalid('Tests are added when a doctor orders them, so the laboratory gets the request too.')
    return invoice_view(
        billing.add_items(own(invoice_id, user)['_id'], [billing.line(service, body.quantity)])
    )


@router.post('/invoices/{invoice_id}/payments')
def take_payment(invoice_id: str, body: PaymentIn, user=Depends(allow('billing'))):
    return invoice_view(
        billing.pay(own(invoice_id, user), user, body.amount, body.method, body.reference.strip(), body.key)
    )


@router.post('/invoices/{invoice_id}/discount')
def set_discount(invoice_id: str, body: DiscountIn, user=Depends(allow('billing'))):
    return invoice_view(billing.discount(own(invoice_id, user), user, body.amount, body.reason))


@router.post('/invoices/{invoice_id}/refund')
def refund(invoice_id: str, body: RefundIn, user=Depends(allow('billing'))):
    return invoice_view(billing.refund(own(invoice_id, user), user, body.amount, body.reason.strip()))


@router.post('/invoices/{invoice_id}/void')
def void(invoice_id: str, body: ReasonIn, user=Depends(allow('billing'))):
    return invoice_view(billing.void(own(invoice_id, user), user, body.reason.strip()))


# ---------- Services and prices ----------


class Analyte(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    unit: str = Field(default='', max_length=24)
    low: float | None = None
    high: float | None = None
    female: tuple[float, float] | None = None


class ServiceIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    code: str = Field(min_length=2, max_length=24, pattern=r'^[A-Za-z0-9-]+$')
    category: Literal['consultation', 'lab', 'procedure', 'other']
    price: int = Field(ge=0, le=100_000_000, description='Paise')
    clinician_id: str | None = None
    analytes: list[Analyte] = Field(default_factory=list, max_length=40)
    active: bool = True

    @model_validator(mode='after')
    def consistent(self):
        if self.category == 'lab' and not self.analytes:
            raise ValueError('Add at least one measurement for a laboratory test.')
        if self.category != 'consultation' and self.clinician_id:
            raise ValueError('Only a consultation fee can belong to one doctor.')
        return self


@router.get('/services')
def list_services(user=Depends(current_user)):
    if not user.get('organization') or user['role'] == 'patient':
        return []
    query: dict = {'org_id': org_id(user)}
    if 'catalogue' not in user['permissions']:
        query['active'] = True
    return db.serialize(list(db.db().services.find(query).sort([('category', 1), ('name', 1)])))


@router.post('/services', status_code=201)
def add_service(body: ServiceIn, user=Depends(allow('catalogue'))):
    if body.clinician_id:
        clinic.doctor_or_404(org_id(user), body.clinician_id)
    if db.db().services.find_one({'org_id': org_id(user), 'code': body.code.upper()}):
        raise conflict(f'The code {body.code.upper()} is already used.')
    row = {
        '_id': db.new_id(),
        'org_id': org_id(user),
        **body.model_dump(),
        'code': body.code.upper(),
        'created_at': db.now(),
    }
    db.db().services.insert_one(row)
    record(user, 'Service added', f'{body.name} · {billing.rupees(body.price)}')
    return db.serialize(row)


@router.put('/services/{service_id}')
def edit_service(service_id: str, body: ServiceIn, user=Depends(allow('catalogue'))):
    before = db.db().services.find_one({'_id': service_id, 'org_id': org_id(user)})
    if not before:
        raise not_found('That service')
    if body.clinician_id:
        clinic.doctor_or_404(org_id(user), body.clinician_id)
    db.db().services.update_one(
        {'_id': service_id}, {'$set': {**body.model_dump(), 'code': body.code.upper()}}
    )
    changes = (
        [f'{billing.rupees(before["price"])} to {billing.rupees(body.price)}']
        if before['price'] != body.price
        else []
    )
    changes += (
        ['offered again' if body.active else 'no longer offered'] if before['active'] != body.active else []
    )
    record(user, 'Service changed', f'{body.name}{": " + ", ".join(changes) if changes else ""}')
    return db.serialize(db.db().services.find_one({'_id': service_id}))


# ---------- Administration ----------


def record(user: dict, action: str, detail: str) -> None:
    db.db().org_audit.insert_one(
        {
            '_id': db.new_id(),
            'org_id': org_id(user),
            'actor': person(user),
            'action': action,
            'detail': detail[:300],
            'at': db.now(),
        }
    )


class ClinicIn(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    city: str = Field(default='', max_length=80)
    address: str = Field(default='', max_length=240)
    phone: str = Field(default='', max_length=40)
    registration_no: str = Field(default='', max_length=60)
    departments: list[str] = Field(default_factory=list, max_length=40)
    require_two_step: bool | None = None

    @field_validator('departments')
    @classmethod
    def tidy(cls, value):
        return list(dict.fromkeys(' '.join(v.split())[:60] for v in value if v.strip()))


class StaffInvite(BaseModel):
    email: str = Field(max_length=200)
    name: str = Field(min_length=2, max_length=100)
    role: Literal['clinician', 'nurse', 'reception', 'lab', 'admin']
    department: str = Field(default='', max_length=60)
    is_admin: bool = False

    @field_validator('email')
    @classmethod
    def valid_email(cls, value: str) -> str:
        return clean_email(value)


class StaffEdit(BaseModel):
    role: Literal['clinician', 'nurse', 'reception', 'lab', 'admin']
    department: str = Field(default='', max_length=60)
    is_admin: bool = False


@router.get('/clinic')
def read_clinic(user=Depends(allow('clinic'))):
    return db.serialize(clinic.org_or_404(org_id(user)))


@router.put('/clinic')
def edit_clinic(body: ClinicIn, user=Depends(allow('clinic'))):
    before = clinic.org_or_404(org_id(user))
    changes = body.model_dump(exclude_none=True)
    if changes.get('require_two_step') and user['is_demo']:
        raise AppError(
            403,
            'The demo team shares its accounts, so it cannot require two-step sign-in. Create your own clinic to use it.',
            'demo_locked',
        )
    db.db().organizations.update_one({'_id': org_id(user)}, {'$set': changes})
    if 'require_two_step' in changes and changes['require_two_step'] != bool(before.get('require_two_step')):
        record(user, 'Two-step sign-in for staff', 'Required' if changes['require_two_step'] else 'Optional')
    for uid in clinic.staff_ids(org_id(user)):
        forget_user(uid)
    record(user, 'Clinic profile updated', body.name)
    return db.serialize(clinic.org_or_404(org_id(user)))


def staff_view(u: dict) -> dict:
    return db.serialize(
        {
            '_id': u['_id'],
            'name': u['name'],
            'initials': u.get('initials', ''),
            'email': u.get('email'),
            'role': u['role'],
            'department': u.get('department', ''),
            'specialty': u.get('specialty', ''),
            'is_admin': bool(u.get('is_admin')),
            'status': u.get('status', 'active'),
            'last_login_at': u.get('last_login_at'),
            'two_step': bool(u.get('two_step')),
            'created_at': u['created_at'],
        }
    )


@router.get('/staff')
def list_staff(user=Depends(allow('staff'))):
    rows = (
        db.db()
        .users.find(
            {'organization_id': org_id(user), 'role': {'$ne': 'patient'}, 'status': {'$ne': 'closed'}}
        )
        .sort('name', 1)
    )
    pending = (
        db.db()
        .invitations.find(
            {
                'organization_id': org_id(user),
                'kind': 'staff',
                'accepted_by': None,
                'revoked_at': None,
                'expires_at': {'$gt': db.now()},
            }
        )
        .sort('created_at', -1)
    )
    return {
        'staff': [staff_view(u) for u in rows],
        'invited': [
            db.serialize(
                {
                    '_id': i['_id'],
                    'name': i['name'],
                    'email': i['email'],
                    'role': i['role'],
                    'department': i.get('department', ''),
                    'expires_at': i['expires_at'],
                }
            )
            for i in pending
        ],
    }


@router.post('/staff/invitations', status_code=201)
def invite_staff(
    body: StaffInvite, request: Request, background: BackgroundTasks, user=Depends(allow('staff'))
):
    hit('invite', user['id'], 40, 3600)
    row, token = invites.create_staff(user, **body.model_dump())
    record(user, 'Staff invited', f'{body.name} as {permissions.ROLE_LABEL[body.role]}')
    url = invite_url(request, token)
    return {
        'id': row['_id'],
        'email': row['email'],
        'url': url,
        'emailed': deliver(background, user, row, url),
        'expires_at': db.serialize(row['expires_at']),
    }


@router.delete('/staff/invitations/{invitation_id}')
def revoke_staff_invitation(invitation_id: str, user=Depends(allow('staff'))):
    done = db.db().invitations.update_one(
        {'_id': invitation_id, 'organization_id': org_id(user), 'kind': 'staff', 'accepted_by': None},
        {'$set': {'revoked_at': db.now()}},
    )
    if not done.matched_count:
        raise not_found('That invitation')
    return {'ok': True}


def colleague(user: dict, staff_id: str) -> dict:
    row = db.db().users.find_one(
        {
            '_id': staff_id,
            'organization_id': org_id(user),
            'role': {'$ne': 'patient'},
            'status': {'$ne': 'closed'},
        }
    )
    if not row:
        raise not_found('That staff member')
    if user['is_demo']:
        raise AppError(
            403,
            'The shared demo team cannot be changed, so it keeps working for the next visitor. Create your own clinic to manage staff.',
            'demo_locked',
        )
    return row


def keep_an_admin(user: dict, staff_id: str) -> None:
    others = db.db().users.count_documents(
        {
            'organization_id': org_id(user),
            'is_admin': True,
            '_id': {'$ne': staff_id},
            'status': {'$nin': ['deactivated', 'closed']},
        }
    )
    if not others:
        raise conflict(
            'This is the only administrator. Give someone else administrator access first.', 'last_admin'
        )


@router.put('/staff/{staff_id}')
def edit_staff(staff_id: str, body: StaffEdit, user=Depends(allow('staff'))):
    row = colleague(user, staff_id)
    admin = body.is_admin or body.role == 'admin'
    if row.get('is_admin') and not admin:
        keep_an_admin(user, staff_id)
    if (
        row['role'] == 'clinician'
        and body.role != 'clinician'
        and db.db().encounters.find_one({'clinician_id': staff_id, 'open': True}, {'_id': 1})
    ):
        raise conflict(f"{row['name']} still has patients waiting. Finish today's queue first.")
    db.db().users.update_one(
        {'_id': staff_id},
        {'$set': {'role': body.role, 'department': body.department.strip(), 'is_admin': admin}},
    )
    forget_user(staff_id)
    record(
        user,
        'Staff access changed',
        f'{row["name"]}: {permissions.ROLE_LABEL[body.role]}{", administrator" if admin and body.role != "admin" else ""}',
    )
    return staff_view(db.db().users.find_one({'_id': staff_id}))


@router.post('/staff/{staff_id}/deactivate')
def deactivate(staff_id: str, user=Depends(allow('staff'))):
    row = colleague(user, staff_id)
    if staff_id == user['id']:
        raise conflict('You cannot deactivate your own account.')
    if row.get('is_admin'):
        keep_an_admin(user, staff_id)
    if db.db().encounters.find_one({'clinician_id': staff_id, 'open': True}, {'_id': 1}):
        raise conflict(f"{row['name']} still has patients waiting. Finish today's queue first.")
    db.db().users.update_one({'_id': staff_id}, {'$set': {'status': 'deactivated'}})
    end_all_sessions(staff_id)
    two_step.forget_devices(staff_id)
    forget_user(staff_id)
    record(user, 'Staff deactivated', row['name'])
    return {'ok': True}


@router.post('/staff/{staff_id}/reset-two-step')
def reset_two_step(staff_id: str, background: BackgroundTasks, user=Depends(allow('staff'))):
    """For someone who lost their phone and recovery codes. They set it up again at the next sign-in."""
    row = colleague(user, staff_id)
    if staff_id == user['id']:
        raise conflict('Use Settings for your own account.')
    if not row.get('two_step'):
        raise conflict(f'{row["name"]} does not use two-step sign-in.')
    two_step.turn_off(staff_id)
    end_all_sessions(staff_id)
    forget_user(staff_id)
    record(user, 'Two-step sign-in reset', row['name'])
    background.add_task(
        mail.notice,
        row.get('email'),
        'Your clinic administrator removed two-step sign-in from your account so you can set it up on a new phone.',
    )
    return {'ok': True}


@router.post('/staff/{staff_id}/reactivate')
def reactivate(staff_id: str, user=Depends(allow('staff'))):
    row = colleague(user, staff_id)
    db.db().users.update_one({'_id': staff_id}, {'$set': {'status': 'active'}})
    record(user, 'Staff reactivated', row['name'])
    return {'ok': True}


@router.get('/clinic/activity')
def clinic_activity(user=Depends(allow('clinic'))):
    """Administrative changes, and who opened which patient's information."""
    oid = org_id(user)
    views = list(db.db().access_log.find({'org_id': oid}).sort('at', -1).limit(150))
    names = {
        u['_id']: u['name']
        for u in db.db().users.find({'_id': {'$in': list({v['patient_id'] for v in views})}}, {'name': 1})
    }
    return {
        'changes': db.serialize(list(db.db().org_audit.find({'org_id': oid}).sort('at', -1).limit(150))),
        'views': [
            {**db.serialize(v), 'patient_name': names.get(v['patient_id'], 'Closed account')} for v in views
        ],
    }


@router.get('/reports')
def reports(days: int = 30, user=Depends(allow('reports'))):
    """Visits, waiting times and money for the last N days. Cached briefly because every screen refresh asks for it."""
    days = max(1, min(days, 365))
    oid = org_id(user)
    name = cache.key('report', oid, days)
    cached = cache.get_json(name)
    if cached:
        return cached
    org = clinic.org_or_404(oid)
    tz = clinic.clinic_zone(org)
    today: date = datetime.now(tz).date()
    first = today - timedelta(days=days - 1)
    begin = datetime.combine(first, time.min, tz).astimezone(UTC)
    seen = list(
        db.db().encounters.find(
            {'org_id': oid, 'day': {'$gte': first.isoformat()}},
            {
                'day': 1,
                'status': 1,
                'kind': 1,
                'clinician': 1,
                'arrived_at': 1,
                'started_at': 1,
                'completed_at': 1,
            },
        )
    )
    per_day = {(first + timedelta(days=i)).isoformat(): {'seen': 0, 'left': 0} for i in range(days)}
    waits, lengths, doctors = [], [], {}
    for e in seen:
        doc = doctors.setdefault(
            e['clinician']['id'], {'name': e['clinician']['name'], 'seen': 0, 'waits': []}
        )
        if e['status'] == 'completed':
            per_day[e['day']]['seen'] += 1
            doc['seen'] += 1
            if e.get('started_at') and e.get('completed_at'):
                lengths.append((e['completed_at'] - e['started_at']).total_seconds() / 60)
        elif e['status'] == 'left':
            per_day[e['day']]['left'] += 1
        if e.get('started_at'):
            wait = (e['started_at'] - e['arrived_at']).total_seconds() / 60
            waits.append(wait)
            doc['waits'].append(wait)
    money = {
        m: [
            {'key': r['_id'], 'amount': r['amount']}
            for r in db.db().invoices.aggregate(
                [
                    {'$match': {'org_id': oid, 'payments.at': {'$gte': begin}}},
                    {'$unwind': '$payments'},
                    {'$match': {'payments.at': {'$gte': begin}}},
                    {'$group': {'_id': field, 'amount': {'$sum': '$payments.amount'}}},
                    {'$sort': {'_id': 1}},
                ]
            )
        ]
        for m, field in (
            ('by_method', '$payments.method'),
            (
                'by_day',
                {'$dateToString': {'date': '$payments.at', 'format': '%Y-%m-%d', 'timezone': str(tz)}},
            ),
        )
    }
    services = [
        {'name': r['_id'], 'count': r['count'], 'amount': r['amount']}
        for r in db.db().invoices.aggregate(
            [
                {'$match': {'org_id': oid, 'created_at': {'$gte': begin}, 'status': {'$ne': 'void'}}},
                {'$unwind': '$items'},
                {
                    '$group': {
                        '_id': '$items.name',
                        'count': {'$sum': '$items.quantity'},
                        'amount': {'$sum': '$items.amount'},
                    }
                },
                {'$sort': {'amount': -1, '_id': 1}},
                {'$limit': 8},
            ]
        )
    ]
    due = next(
        iter(
            db.db().invoices.aggregate(
                [
                    {'$match': {'org_id': oid, 'status': {'$in': ['open', 'part_paid']}}},
                    {'$group': {'_id': None, 'amount': {'$sum': '$balance'}, 'count': {'$sum': 1}}},
                ]
            )
        ),
        None,
    )
    missed = db.db().appointments.count_documents(
        {'clinician_id': {'$in': clinic.staff_ids(oid)}, 'status': 'no_show', 'starts_at': {'$gte': begin}}
    )

    def middle(values):
        return round(statistics.median(values)) if values else None

    out = {
        'days': days,
        'from': first.isoformat(),
        'to': today.isoformat(),
        'visits': {
            'seen': sum(d['seen'] for d in per_day.values()),
            'left': sum(d['left'] for d in per_day.values()),
            'no_show': missed,
            'walk_in': sum(1 for e in seen if e['kind'] == 'walk_in'),
            'total': len(seen),
            'by_day': [{'day': k, **v} for k, v in per_day.items()],
        },
        'median_wait': middle(waits),
        'median_consult': middle(lengths),
        'doctors': sorted(
            [
                {'name': d['name'], 'seen': d['seen'], 'median_wait': middle(d['waits'])}
                for d in doctors.values()
            ],
            key=lambda d: -d['seen'],
        ),
        'money': {
            **money,
            'collected': sum(r['amount'] for r in money['by_method']),
            'due': due['amount'] if due else 0,
            'due_count': due['count'] if due else 0,
        },
        'services': services,
        'patients': db.db().org_patients.count_documents({'org_id': oid}),
        'new_patients': db.db().org_patients.count_documents({'org_id': oid, 'created_at': {'$gte': begin}}),
    }
    cache.set_json(name, out, 45)
    return out
