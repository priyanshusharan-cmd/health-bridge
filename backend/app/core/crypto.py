"""Keyed hashing and encryption, both derived from SECRET_KEY.

Short codes are guessable if someone copies the database, so they are stored as keyed hashes. Authenticator
secrets have to be read back, so they are encrypted and tied to the account they belong to.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from .config import get_settings


def _key(purpose: str) -> bytes:
    return hmac.new(
        get_settings().signing_key.encode(), f'healthbridge:{purpose}'.encode(), hashlib.sha256
    ).digest()


def fingerprint(purpose: str, *parts: str) -> str:
    return hmac.new(_key(purpose), '\x1f'.join(parts).encode(), hashlib.sha256).hexdigest()


def seal(text: str, owner: str) -> str:
    nonce = secrets.token_bytes(12)
    return base64.b64encode(
        nonce + AESGCM(_key('seal')).encrypt(nonce, text.encode(), owner.encode())
    ).decode()


def unseal(sealed: str, owner: str) -> str | None:
    """None when the key changed or the value was moved to another account."""
    raw = base64.b64decode(sealed)
    try:
        return AESGCM(_key('seal')).decrypt(raw[:12], raw[12:], owner.encode()).decode()
    except InvalidTag:
        return None
