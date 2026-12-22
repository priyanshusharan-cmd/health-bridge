"""What the clinic offers, and what it costs."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, model_validator

from ...core import audit, db
from ...core.errors import conflict, not_found
from ...services import billing, clinic
from ..deps import allow, current_user, org_id

router = APIRouter(prefix='/services', tags=['services and prices'])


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


@router.get('', summary='The clinic’s services and prices')
def list_services(user=Depends(current_user)):
    if not user.get('organization') or user['role'] == 'patient':
        return []
    query: dict = {'org_id': org_id(user)}
    if 'catalogue' not in user['permissions']:
        query['active'] = True
    return db.serialize(list(db.db().services.find(query).sort([('category', 1), ('name', 1)])))


@router.post('', summary='Add a service', status_code=201)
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
        'updated_at': db.now(),
    }
    db.db().services.insert_one(row)
    audit.record_clinic(user, 'Service added', f'{body.name} · {billing.rupees(body.price)}')
    return db.serialize(row)


@router.put('/{service_id}', summary='Change a service or its price')
def edit_service(service_id: str, body: ServiceIn, user=Depends(allow('catalogue'))):
    before = db.db().services.find_one({'_id': service_id, 'org_id': org_id(user)})
    if not before:
        raise not_found('That service')
    if body.clinician_id:
        clinic.doctor_or_404(org_id(user), body.clinician_id)
    db.db().services.update_one(
        {'_id': service_id},
        {'$set': {**body.model_dump(), 'code': body.code.upper(), 'updated_at': db.now()}},
    )
    changes = (
        [f'{billing.rupees(before["price"])} to {billing.rupees(body.price)}']
        if before['price'] != body.price
        else []
    )
    changes += (
        ['offered again' if body.active else 'no longer offered'] if before['active'] != body.active else []
    )
    audit.record_clinic(user, 'Service changed', f'{body.name}{": " + ", ".join(changes) if changes else ""}')
    return db.serialize(db.db().services.find_one({'_id': service_id}))
