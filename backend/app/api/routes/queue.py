"""Arrivals, measurements and the order patients are seen in."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field, model_validator

from ...core.errors import conflict
from ...core.ratelimit import client_ip, hit
from ...services import clinic, directory, queue, scheduling, visits
from ..deps import allow, current_user, org_id
from ..fields import ReasonIn, VitalIn

router = APIRouter(tags=['queue'])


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


@router.get('/queue', summary='Today’s queue')
def day_view(day: date | None = None, user=Depends(allow('queue'))):
    own_list = user['role'] == 'clinician' and not user['is_admin']
    return queue.day_view(
        org_id(user),
        day,
        doctor_id=user['id'] if own_list else None,
        with_bills='billing' in user['permissions'],
    )


@router.post('/queue', summary='Check a patient in and give a token', status_code=201)
def check_in(body: CheckInIn, user=Depends(allow('desk'))):
    org = clinic.org_or_404(org_id(user))
    patient = directory.find(org['_id'], body.patient_id)
    doctor = clinic.doctor_or_404(org['_id'], body.clinician_id)
    appointment = None
    if body.appointment_id:
        appointment = scheduling.waiting_booking(body.appointment_id, patient['_id'], doctor['_id'])
        if not appointment:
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
    return queue.card(row)


@router.post('/encounters/{encounter_id}/triage', summary='Save measurements and mark the patient ready')
def triage(encounter_id: str, body: TriageIn, user=Depends(allow('triage'))):
    row = visits.find(encounter_id, org_id(user))
    if row['status'] not in visits.OPEN:
        raise conflict('This visit is finished.')
    readings = [reading.measured() for reading in body.readings]
    return queue.card(visits.triage(row, user, readings, body.note, body.urgent))


@router.post('/encounters/{encounter_id}/leave', summary='The patient left before being seen')
def leave(encounter_id: str, body: ReasonIn, user=Depends(allow('desk'))):
    return queue.card(visits.leave(visits.find(encounter_id, org_id(user)), user, body.reason))


@router.get('/me/queue', summary='The patient’s own token and place')
def my_place(user=Depends(current_user)):
    return {'visit': queue.place_of(user['id'])}


@router.get('/board/{board_key}', summary='Token numbers for the waiting room screen')
def board(board_key: str, request: Request):
    hit('board', client_ip(request))
    return queue.board(board_key)
