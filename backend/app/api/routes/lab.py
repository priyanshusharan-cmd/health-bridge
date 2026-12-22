"""The laboratory worklist: samples, results and reports."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from ...core import db, permissions
from ...core.errors import conflict, not_found
from ...services import directory, lab
from ..deps import allow, current_user, org_id
from ..fields import ReasonIn

router = APIRouter(prefix='/lab', tags=['laboratory'])


class ResultsIn(BaseModel):
    values: dict[str, str] = Field(max_length=40)
    comment: str = Field(default='', max_length=600)


def order_or_404(order_id: str, organization_id: str) -> dict:
    row = db.db().lab_orders.find_one({'_id': order_id, 'org_id': organization_id})
    if not row:
        raise not_found('That test')
    return row


@router.get('/orders', summary='Tests by state')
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
    people = directory.identities(oid, list({r['patient_id'] for r in rows}))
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


@router.post('/orders/{order_id}/collect', summary='The sample was taken')
def collect(order_id: str, user=Depends(allow('lab'))):
    return db.serialize(lab.collect(order_or_404(order_id, org_id(user)), user))


@router.post('/orders/{order_id}/results', summary='Enter results')
def results(order_id: str, body: ResultsIn, user=Depends(allow('lab'))):
    return db.serialize(
        lab.enter_results(
            order_or_404(order_id, org_id(user)),
            user,
            {k: v[:60] for k, v in body.values.items()},
            body.comment,
        )
    )


@router.post('/orders/{order_id}/release', summary='Release the report')
def release(order_id: str, user=Depends(allow('lab'))):
    return db.serialize(lab.release(order_or_404(order_id, org_id(user)), user))


@router.post('/orders/{order_id}/cancel', summary='Cancel a test, with a reason')
def cancel_order(order_id: str, body: ReasonIn, user=Depends(current_user)):
    if not user.get('organization') or not (permissions.has(user, 'lab') or user['role'] == 'clinician'):
        raise not_found('That test')
    order = order_or_404(order_id, org_id(user))
    if user['role'] == 'clinician' and order['clinician_id'] != user['id']:
        raise conflict('Only the doctor who ordered this test, or the laboratory, can cancel it.')
    return db.serialize(lab.cancel(order, user, body.reason.strip()))
