"""The terms and privacy policy people agree to. The text itself is in the web app (features/site)."""

from __future__ import annotations

from datetime import datetime

# Change this with the text. Every sign-up records the version that was agreed to.
VERSION = '2026-12-22'


def agreement(at: datetime) -> dict:
    return {'version': VERSION, 'accepted_at': at}
