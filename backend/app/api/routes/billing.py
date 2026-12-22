"""Bills, payments, discounts and refunds."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from ...core import clock, db
from ...core.errors import invalid, not_found
from ...services import billing, clinic, directory
from ..access import ensure_access
from ..deps import allow, current_user, org_id
from ..fields import ReasonIn

router = APIRouter(tags=['billing'])
INVOICES_SHOWN = 200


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
    org = clinic.org_or_404(org_id(user))
    zone = clinic.clinic_zone(org)
    this_morning, _ = clock.day_span(clock.today(str(zone)), zone)
    wanted = {'due': {'status': {'$in': billing.OWED}}, 'all': {}}.get(status, {'status': status})
    rows = list(
        db.db().invoices.find({'org_id': org['_id'], **wanted}).sort('created_at', -1).limit(INVOICES_SHOWN)
    )
    people = directory.identities(org['_id'], list({r['patient_id'] for r in rows}))
    return {
        'invoices': [invoice_view(r, people) for r in rows],
        'taken_today': {r['key']: r['amount'] for r in billing.received(org['_id'], this_morning)},
        'due': billing.outstanding(org['_id']),
    }


@router.get('/patients/{patient_id}/invoices')
def patient_invoices(patient_id: str, user=Depends(current_user)):
    ensure_access(user, patient_id, 'billing')
    query: dict = {'patient_id': patient_id}
    if user['role'] != 'patient':
        query['org_id'] = org_id(user)
    return [invoice_view(r) for r in db.db().invoices.find(query).sort('created_at', -1).limit(100)]


@router.get('/invoices/{invoice_id}', summary='One invoice with its payments')
def read_invoice(invoice_id: str, user=Depends(current_user)):
    row = billing.invoice_or_404(invoice_id)
    ensure_access(user, row['patient_id'], 'billing')
    if user['role'] != 'patient' and row['org_id'] != org_id(user):
        raise not_found('That invoice')
    return {
        **invoice_view(row, directory.identities(row['org_id'], [row['patient_id']])),
        'clinic': clinic.letterhead(row['org_id']),
    }


def own(invoice_id: str, user: dict) -> dict:
    return billing.invoice_or_404(invoice_id, org_id(user))


@router.post('/invoices', status_code=201)
def create_invoice(body: InvoiceIn, user=Depends(allow('billing'))):
    directory.find(org_id(user), body.patient_id)
    items = [billing.line(clinic.service_or_404(org_id(user), i.service_id), i.quantity) for i in body.items]
    return invoice_view(billing.create(org_id(user), body.patient_id, user, items))


@router.post('/invoices/{invoice_id}/items', summary='Add a service to an invoice')
def add_item(invoice_id: str, body: InvoiceLine, user=Depends(allow('billing'))):
    service = clinic.service_or_404(org_id(user), body.service_id)
    if service['category'] == 'lab':
        raise invalid('Laboratory tests are added to the invoice when a doctor orders them.')
    return invoice_view(
        billing.add_items(own(invoice_id, user)['_id'], [billing.line(service, body.quantity)])
    )


@router.post('/invoices/{invoice_id}/payments', summary='Record a payment')
def take_payment(invoice_id: str, body: PaymentIn, user=Depends(allow('billing'))):
    return invoice_view(
        billing.pay(own(invoice_id, user), user, body.amount, body.method, body.reference.strip(), body.key)
    )


@router.post('/invoices/{invoice_id}/discount', summary='Give a discount, with a reason')
def set_discount(invoice_id: str, body: DiscountIn, user=Depends(allow('billing'))):
    return invoice_view(billing.discount(own(invoice_id, user), user, body.amount, body.reason))


@router.post('/invoices/{invoice_id}/refund', summary='Record a refund (administrators)')
def refund(invoice_id: str, body: RefundIn, user=Depends(allow('billing'))):
    return invoice_view(billing.refund(own(invoice_id, user), user, body.amount, body.reason.strip()))


@router.post('/invoices/{invoice_id}/void', summary='Void an invoice (administrators)')
def void(invoice_id: str, body: ReasonIn, user=Depends(allow('billing'))):
    return invoice_view(billing.void(own(invoice_id, user), user, body.reason.strip()))
