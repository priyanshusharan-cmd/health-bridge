"""Password hashing and opaque session tokens."""

import hashlib
import hmac
import secrets
import threading

SCRYPT_N, SCRYPT_R, SCRYPT_P = 2**15, 8, 1
# Each hash takes 32 MB. Without a cap, forty sign-ins at once would take more memory than a small server has.
_hashing = threading.BoundedSemaphore(4)


def _scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    with _hashing:
        return hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p, maxmem=64 * 1024 * 1024)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = _scrypt(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P)
    return f'scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${salt.hex()}${digest.hex()}'


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, n, r, p, salt, digest = stored.split('$')
        if scheme != 'scrypt':
            return False
        candidate = _scrypt(password, bytes.fromhex(salt), int(n), int(r), int(p))
        return hmac.compare_digest(candidate.hex(), digest)
    except (ValueError, TypeError):
        return False


_NOBODY = hash_password(secrets.token_hex(16))


def check_login(password: str, stored: str | None) -> bool:
    """Takes the same time whether or not the account exists, so timing does not reveal who has one."""
    return verify_password(password, stored or _NOBODY) and bool(stored)


def new_token() -> str:
    return secrets.token_urlsafe(32)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def initials(name: str) -> str:
    parts = [p for p in name.replace('Dr.', '').split() if p]
    return ''.join(p[0] for p in parts[:2]).upper() or '?'


COMMON = (
    'password',
    'passw0rd',
    'qwerty',
    'qwertyuiop',
    'asdfghjkl',
    'letmein',
    'welcome',
    'iloveyou',
    'administrator',
    'admin',
    'changeme',
    'healthbridge',
    'health',
    'hospital',
    'clinic',
    'doctor',
    'patient',
    'india',
    'monkey',
    'dragon',
    'football',
    'cricket',
    'sunshine',
    'princess',
    'abc',
)


def password_problem(password: str, *about: str) -> str | None:
    """Length first, then the guesses an attacker makes early: common words, runs, and the person's own details."""
    if len(password) < 10:
        return 'Use at least 10 characters.'
    lowered = password.lower()
    if password.isalpha() and (password.islower() or password.isupper()):
        return 'Mix in a number, symbol or capital letter.'
    letters = ''.join(c for c in lowered if c.isalpha())
    runs = '01234567890123456789 98765432109876543210 abcdefghijklmnopqrstuvwxyz qwertyuiopasdfghjklzxcvbnm'
    if letters in COMMON or lowered in runs or len(set(lowered)) < 5:
        return 'That password is too easy to guess.'
    for detail in about:
        for part in detail.lower().replace('@', ' ').replace('.', ' ').split():
            if len(part) >= 4 and letters == part:
                return 'Do not build your password from your name or email.'
    return None
