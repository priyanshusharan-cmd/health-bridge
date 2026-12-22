"""Public information about this installation, and its contact form."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field, field_validator

from ...core.config import get_settings
from ...core.errors import AppError
from ...core.ratelimit import client_ip, hit
from ...services import mail, policies
from ..fields import Email

router = APIRouter(tags=['site'])

TOPICS = {
    'account': 'Account or sign-in',
    'clinic': 'Using HealthBridge at a clinic',
    'privacy': 'Privacy or personal data',
    'security': 'Security report',
    'other': 'Something else',
}


class Enquiry(BaseModel):
    topic: Literal['account', 'clinic', 'privacy', 'security', 'other']
    name: str = Field(min_length=2, max_length=100)
    email: Email
    message: str = Field(min_length=10, max_length=4000)

    @field_validator('name', 'message', mode='before')
    @classmethod
    def trim(cls, value: str) -> str:
        return value.strip() if isinstance(value, str) else value


def _form_open() -> bool:
    return bool(get_settings().contact_email) and mail.available()


@router.get('/site', summary='Operator, contact details and policy date')
def site():
    settings = get_settings()
    return {
        'operator': settings.operator_name,
        'contact': {
            'email': settings.contact_email,
            'phone': settings.contact_phone,
            'address': settings.contact_address,
            'hours': settings.contact_hours,
            'grievance_officer': settings.grievance_officer,
            'form': _form_open(),
        },
        'topics': [{'value': value, 'label': label} for value, label in TOPICS.items()],
        'emergency_number': settings.emergency_number,
        'policies_updated': policies.VERSION,
        # The privacy policy says whether record text leaves this server, so it has to follow the setting.
        'uses_ai_model': settings.ai_backend != 'extractive',
        'session_hours': settings.session_hours,
    }


@router.post('/contact', summary='Send the contact form', status_code=202)
def contact(body: Enquiry, request: Request):
    hit('contact-ip', client_ip(request))
    hit('contact-all', 'site')
    if not _form_open():
        raise AppError(503, 'The contact form is not available at the moment.', 'contact_closed')
    if not mail.enquiry(TOPICS[body.topic], body.name, body.email, body.message):
        raise AppError(
            503,
            'Your message could not be sent. Please try again later or email us directly.',
            'contact_failed',
        )
    return {'ok': True}
