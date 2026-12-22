"""The shared demo clinic: which roles can be opened, and opening one without a password."""

from typing import Literal

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel

from ... import demo
from ...core.ratelimit import client_ip, hit
from ..sessions import sign_in

router = APIRouter(prefix='/demo', tags=['demo'])


class DemoSession(BaseModel):
    role: Literal['admin', 'clinician', 'reception', 'nurse', 'lab', 'patient']


@router.get('/roles', summary='Roles the demo can be opened as')
def roles():
    return demo.roles()


@router.post('/session', summary='Sign in to the demo clinic as one role')
def open_session(body: DemoSession, request: Request, response: Response):
    hit('demo', client_ip(request))
    return sign_in(demo.open_as(body.role), request, response)
