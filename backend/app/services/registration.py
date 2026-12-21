"""Creating an account: on its own, from a staff or patient invitation, or by claiming a record the clinic made."""

from __future__ import annotations

from .. import demo
from ..core import db
from ..core.errors import AppError
from ..core.security import initials
from . import clinic, invitations


def existing(email: str, invitation: dict | None) -> dict | None:
    """The account that already uses this address, unless this invitation is there to hand it over."""
    row = db.db().users.find_one({'email': email}, {'_id': 1, 'password_hash': 1})
    claiming = (
        row
        and invitation
        and invitation.get('kind') == 'claim'
        and row['_id'] == invitation['patient_id']
        and not row.get('password_hash')
    )
    return None if claiming else row


def check(form: dict) -> dict | None:
    """Look at the invitation and the address again, since minutes may have passed. Returns the invitation."""
    invitation = None
    if form['invitation_id']:
        invitation = db.db().invitations.find_one({'_id': form['invitation_id'], 'email': form['email']})
        if not invitation or invitations.status_of(invitation) != 'pending':
            raise invitations.expired()
    taken = existing(form['email'], invitation)
    if taken and not taken.get('password_hash'):
        raise AppError(
            409,
            'A clinic has already registered this email. Ask its front desk for your login link.',
            'email_taken',
            {'email': 'Registered by a clinic.'},
        )
    if taken:
        raise AppError(
            409,
            'An account with this email already exists. Sign in instead.',
            'email_taken',
            {'email': 'Already registered.'},
        )
    return invitation


def create(form: dict, invitation: dict | None, *, verified: bool, session) -> str:
    """Write the account and use up the invitation. Returns the account's id."""
    now = db.now()
    signed_up = {
        'password_hash': form['password_hash'],
        'terms': form['terms'],
        'last_login_at': now,
        'email_verified_at': now if verified else None,
    }
    kind = invitation.get('kind', 'patient') if invitation else None
    if kind == 'claim':
        user_id = invitation['patient_id']
        invitations.use(invitation, user_id, session)
        db.db().users.update_one({'_id': user_id}, {'$set': signed_up}, session=session)
        return user_id

    user = {
        '_id': db.new_id(),
        'email': form['email'],
        'name': form['name'],
        'initials': initials(form['name']),
        'status': 'active',
        'language': 'en',
        'phone': '',
        'specialty': '',
        'department': '',
        'is_admin': False,
        'is_demo': False,
        'organization_id': None,
        'created_at': now,
        **signed_up,
    }
    if kind == 'staff':
        user |= _staff_place(invitation, form)
    elif form['account_type'] == 'clinic':
        user |= _own_clinic(user['_id'], form, session)
    else:
        user['role'] = 'patient'
    db.db().users.insert_one(user, session=session)
    if kind == 'staff':
        invitations.use(invitation, user['_id'], session)
    elif invitation:
        invitations.accept(invitation, user, session=session)
    return user['_id']


def _staff_place(invitation: dict, form: dict) -> dict:
    return {
        'role': invitation['role'],
        'is_admin': bool(invitation.get('is_admin')),
        'department': invitation.get('department', ''),
        'specialty': form['specialty'] if invitation['role'] == 'clinician' else '',
        'organization_id': invitation['organization_id'],
        # Someone who joins the demo clinic's staff belongs to the demo and is cleared with it
        'is_demo': invitation['organization_id'] == demo.CLINIC_ID,
    }


def _own_clinic(user_id: str, form: dict, session) -> dict:
    """The person who signs a clinic up is a doctor there and its first administrator."""
    return {
        'role': 'clinician',
        'is_admin': True,
        'specialty': form['specialty'],
        'organization_id': clinic.create_org(form['clinic_name'], form['city'], user_id, session),
    }
