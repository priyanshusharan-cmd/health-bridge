"""Turning an invitation into a link, and sending it."""

from __future__ import annotations

from fastapi import BackgroundTasks, Request

from ..core import db
from ..core.config import get_settings
from ..services import mail


def share(invitation: dict, token: str, sender: dict, request: Request, background: BackgroundTasks) -> dict:
    """The link to hand over, emailed as well when a mail service is set up."""
    settings = get_settings()
    base = (
        settings.public_url
        or settings.render_external_url
        or request.headers.get('origin')
        or str(request.base_url)
    )
    url = f'{base.rstrip("/")}/join/{token}'
    emailed = mail.delivers() and not sender['is_demo']  # shared demo accounts never send email to anyone
    if emailed:
        background.add_task(
            mail.invitation,
            invitation['email'],
            sender['name'],
            (sender.get('organization') or {}).get('name', ''),
            invitation['kind'],
            url,
        )
    return {
        'url': url,
        'emailed': emailed,
        'email': invitation['email'],
        'expires_at': db.serialize(invitation['expires_at']),
    }
