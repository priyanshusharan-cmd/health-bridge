"""Invoices and payments. Amounts are whole paise, so totals never drift.

Payments are records of money already taken at the counter; nothing here charges a card. Every change
to an invoice recomputes its totals inside one atomic update, so two counters cannot overpay it.
"""

from __future__ import annotations

from datetime import datetime

from ..core import audit, db, events
from ..core.errors import AppError, conflict, forbidden, invalid, not_found
from ..core.people import person
from . import clinic

OWED = ['open', 'part_paid']
METHODS = ('cash', 'upi', 'card', 'insurance', 'other')

# Recompute totals and status from items, discount and payments.
_RECOMPUTE = [
    {'$set': {'subtotal': {'$sum': '$items.amount'}, 'paid': {'$sum': '$payments.amount'}}},
    {'$set': {'total': {'$max': [0, {'$subtract': ['$subtotal', '$discount']}]}}},
    {'$set': {'balance': {'$subtract': ['$total', '$paid']}}},
    {
        '$set': {
            'status': {
                '$switch': {
                    'branches': [
                        {'case': {'$lte': ['$balance', 0]}, 'then': 'paid'},
                        {'case': {'$gt': ['$paid', 0]}, 'then': 'part_paid'},
                    ],
                    'default': 'open',
                }
            }
        }
    },
]


def rupees(paise: int) -> str:
    return f'₹{paise / 100:,.2f}'.replace('.00', '')


def line(service: dict, quantity: int = 1, ref: str | None = None) -> dict:
    return {
        'id': db.new_id(),
        'service_id': service['_id'],
        'code': service['code'],
        'name': service['name'],
        'category': service['category'],
        'quantity': quantity,
        'unit_price': service['price'],
        'amount': service['price'] * quantity,
        'ref': ref,
    }


def build(
    org_id: str,
    patient_id: str,
    by: dict,
    items: list[dict],
    encounter_id: str | None,
    sequence: int,
    when: datetime,
) -> dict:
    subtotal = sum(i['amount'] for i in items)
    return {
        '_id': db.new_id(),
        'org_id': org_id,
        'patient_id': patient_id,
        'encounter_id': encounter_id,
        'number': f'INV-{when.year}-{sequence:05d}',
        'items': items,
        'subtotal': subtotal,
        'discount': 0,
        'discount_reason': None,
        'total': subtotal,
        'paid': 0,
        'balance': subtotal,
        'payments': [],
        'status': 'open' if subtotal else 'paid',
        'void': None,
        'created_by': person(by),
        'created_at': when,
        'updated_at': when,
    }


def create(
    org_id: str, patient_id: str, by: dict, items: list[dict], encounter_id: str | None = None, session=None
) -> dict:
    now = db.now()
    sequence = clinic.next_number(f'invoice:{org_id}:{now.year}')
    row = build(org_id, patient_id, by, items, encounter_id, sequence, now)
    db.db().invoices.insert_one(row, session=session)
    return row


def _change(invoice_id: str, guard: dict, stages: list[dict], refused: str, session=None) -> dict:
    """Apply an update and the recompute as one atomic step; `guard` must still hold at write time."""
    row = db.db().invoices.find_one_and_update(
        {'_id': invoice_id, 'status': {'$ne': 'void'}, **guard},
        [*stages, *_RECOMPUTE, {'$set': {'updated_at': '$$NOW'}}],
        return_document=True,
        session=session,
    )
    if not row:
        raise conflict(refused)
    return row


def add_items(invoice_id: str, items: list[dict], session=None) -> dict:
    return _change(
        invoice_id,
        {},
        [{'$set': {'items': {'$concatArrays': ['$items', {'$literal': items}]}}}],
        'This invoice was voided. Create a new one.',
        session,
    )


def add_to_visit(encounter: dict, by: dict, items: list[dict], session=None) -> None:
    """Add charges to the visit's invoice, or start a new one if that invoice was voided."""
    row = db.db().invoices.find_one(
        {'encounter_id': encounter['_id'], 'status': {'$ne': 'void'}}, session=session
    )
    if row:
        add_items(row['_id'], items, session)
    else:
        create(encounter['org_id'], encounter['patient_id'], by, items, encounter['_id'], session)


def drop_ref(ref: str, session=None) -> None:
    """Remove a cancelled test from its invoice."""
    row = db.db().invoices.find_one({'items.ref': ref, 'status': {'$ne': 'void'}}, session=session)
    if row:
        _change(
            row['_id'],
            {},
            [{'$set': {'items': {'$filter': {'input': '$items', 'cond': {'$ne': ['$$this.ref', ref]}}}}}],
            'This invoice was voided.',
            session,
        )


def invoice_or_404(invoice_id: str, org_id: str | None = None) -> dict:
    row = db.db().invoices.find_one({'_id': invoice_id, **({'org_id': org_id} if org_id else {})})
    if not row:
        raise not_found('That invoice')
    return row


def pay(invoice: dict, user: dict, amount: int, method: str, reference: str, key: str) -> dict:
    if any(p.get('key') == key for p in invoice['payments']):
        return invoice  # the same click sent twice
    payment = {
        'id': db.new_id(),
        'receipt': f'RCT-{clinic.next_number("receipt:" + invoice["org_id"]):06d}',
        'amount': amount,
        'method': method,
        'reference': reference,
        'key': key,
        'by': person(user),
        'at': db.now(),
    }
    row = _change(
        invoice['_id'],
        {'balance': {'$gte': amount}, 'payments.key': {'$ne': key}},
        [{'$set': {'payments': {'$concatArrays': ['$payments', {'$literal': [payment]}]}}}],
        'The amount is more than the balance due, or the invoice has changed. Refresh and check the invoice.',
    )
    audit.record(
        invoice['patient_id'],
        user,
        'Payment recorded',
        f'{rupees(amount)} by {method.upper() if method == "upi" else method} · {invoice["number"]}',
    )
    events.notify(
        [invoice['patient_id']],
        'payment',
        f'Payment received: {rupees(amount)}',
        f'{payment["receipt"]} for {invoice["number"]}',
        patient_id=invoice['patient_id'],
        link='/bills',
        actor_id=user['id'],
    )
    return row


def refund(invoice: dict, user: dict, amount: int, reason: str) -> dict:
    if not user.get('is_admin'):
        raise forbidden('Only an administrator can record a refund.')
    entry = {
        'id': db.new_id(),
        'receipt': f'RFD-{clinic.next_number("refund:" + invoice["org_id"]):06d}',
        'amount': -amount,
        'method': 'refund',
        'reference': reason,
        'key': None,
        'by': person(user),
        'at': db.now(),
    }
    row = _change(
        invoice['_id'],
        {'paid': {'$gte': amount}},
        [{'$set': {'payments': {'$concatArrays': ['$payments', {'$literal': [entry]}]}}}],
        'You cannot refund more than was paid.',
    )
    audit.record(
        invoice['patient_id'], user, 'Refund recorded', f'{rupees(amount)} · {invoice["number"]} — {reason}'
    )
    return row


def discount(invoice: dict, user: dict, amount: int, reason: str) -> dict:
    if amount and len(reason.strip()) < 3:
        raise invalid('Say why there is a discount.', {'reason': 'Add a short reason.'})
    row = _change(
        invoice['_id'],
        {'subtotal': {'$gte': amount}, 'paid': {'$lte': invoice['subtotal'] - amount}},
        [{'$set': {'discount': amount, 'discount_reason': {'$literal': reason.strip() or None}}}],
        'The discount is larger than the balance due.',
    )
    audit.record(
        invoice['patient_id'],
        user,
        'Discount set',
        f'{rupees(amount)} · {invoice["number"]} — {reason.strip()}',
    )
    return row


def void(invoice: dict, user: dict, reason: str) -> dict:
    if not user.get('is_admin'):
        raise forbidden('Only an administrator can void an invoice.')
    row = db.db().invoices.find_one_and_update(
        {'_id': invoice['_id'], 'paid': 0, 'status': {'$ne': 'void'}},
        {
            '$set': {
                'status': 'void',
                'balance': 0,
                'void': {'by': user['name'], 'reason': reason, 'at': db.now()},
                'updated_at': db.now(),
            }
        },
        return_document=True,
    )
    if not row:
        raise AppError(409, 'Refund the payments before voiding this invoice.', 'invoice_paid')
    audit.record(invoice['patient_id'], user, 'Invoice voided', f'{invoice["number"]} — {reason}')
    return row


def received(organization_id: str, since: datetime, by: str | dict = '$payments.method') -> list[dict]:
    """Money taken since then, grouped. Refunds count as negative amounts."""
    in_period = {'payments.at': {'$gte': since}}
    rows = db.db().invoices.aggregate(
        [
            {'$match': {'org_id': organization_id, **in_period}},
            {'$unwind': '$payments'},
            {'$match': in_period},
            {'$group': {'_id': by, 'amount': {'$sum': '$payments.amount'}}},
            {'$sort': {'_id': 1}},
        ]
    )
    return [{'key': r['_id'], 'amount': r['amount']} for r in rows]


def outstanding(organization_id: str) -> dict:
    """What patients still owe the clinic, and on how many bills."""
    rows = db.db().invoices.aggregate(
        [
            {'$match': {'org_id': organization_id, 'status': {'$in': OWED}}},
            {'$group': {'_id': None, 'amount': {'$sum': '$balance'}, 'count': {'$sum': 1}}},
        ]
    )
    total = next(iter(rows), {'amount': 0, 'count': 0})
    return {'amount': total['amount'], 'count': total['count']}
