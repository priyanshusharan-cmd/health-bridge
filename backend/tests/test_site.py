"""The public pages: who runs this installation, the contact form, and agreeing to the terms."""

import uuid

import pytest
from conftest import client_for, register, signup

from app.core import db
from app.core.config import get_settings
from app.services import mail, policies

API = '/api/v1'
MESSAGE = {
    'topic': 'privacy',
    'name': 'Meera Joshi',
    'email': 'meera@example.com',
    'message': 'Please tell me which records you hold.\nThank you.',
}


@pytest.fixture
def contact(monkeypatch):
    monkeypatch.setattr(get_settings(), 'contact_email', 'help@clinic.example')


def test_site_details_come_from_settings(lifespan, contact, monkeypatch):
    monkeypatch.setattr(get_settings(), 'operator_name', 'Riverside Health Pvt Ltd')
    site = client_for().get(f'{API}/site').json()
    assert site['operator'] == 'Riverside Health Pvt Ltd'
    assert site['contact']['email'] == 'help@clinic.example' and site['contact']['form'] is True
    assert site['policies_updated'] == policies.VERSION
    assert site['uses_ai_model'] is False


def test_contact_form_is_closed_without_an_address(lifespan):
    assert client_for().get(f'{API}/site').json()['contact']['form'] is False
    assert client_for().post(f'{API}/contact', json=MESSAGE).json()['code'] == 'contact_closed'


def test_contact_message_reaches_the_operator_only(lifespan, contact):
    sent = client_for().post(f'{API}/contact', json={**MESSAGE, 'name': 'Meera www.bad.example Joshi'})
    assert sent.status_code == 202
    email = mail.OUTBOX[-1]
    assert email['to'] == 'help@clinic.example'
    assert email['subject'] == 'Privacy or personal data: message from Meera Joshi'
    assert 'which records you hold' in email['text'] and 'meera@example.com' in email['text']


@pytest.mark.parametrize(
    'change', [{'email': 'meera@'}, {'message': 'short'}, {'topic': 'made-up'}, {'name': ' '}]
)
def test_contact_form_is_checked(lifespan, contact, change):
    assert client_for().post(f'{API}/contact', json={**MESSAGE, **change}).status_code == 422


def test_contact_form_is_rate_limited(lifespan, contact):
    codes = [client_for().post(f'{API}/contact', json=MESSAGE).status_code for _ in range(7)]
    assert codes[-1] == 429


def test_an_unsent_message_is_reported(lifespan, contact, monkeypatch):
    monkeypatch.setattr(mail, 'enquiry', lambda *_: False)
    assert client_for().post(f'{API}/contact', json=MESSAGE).json()['code'] == 'contact_failed'


def test_sign_up_needs_and_records_agreement(lifespan):
    email = f'terms-{uuid.uuid4().hex[:8]}@example.com'
    refused = client_for().post(f'{API}/auth/register', json=signup(email, accepted_terms=False))
    assert refused.status_code == 422 and 'accepted_terms' in refused.json()['fields']
    _, me = register(email=email)
    terms = db.db().users.find_one({'_id': me['id']})['terms']
    assert terms['version'] == policies.VERSION and terms['accepted_at']
