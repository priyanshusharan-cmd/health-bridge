"""Password hashing and opaque session tokens."""
import hashlib
import hmac
import secrets

SCRYPT_N, SCRYPT_R, SCRYPT_P = 2 ** 15, 8, 1


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, maxmem=64 * 1024 * 1024)
    return f'scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${salt.hex()}${digest.hex()}'


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, n, r, p, salt, digest = stored.split('$')
        if scheme != 'scrypt':
            return False
        candidate = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=int(n), r=int(r), p=int(p), maxmem=64 * 1024 * 1024)
        return hmac.compare_digest(candidate.hex(), digest)
    except (ValueError, TypeError):
        return False


def new_token() -> str:
    return secrets.token_urlsafe(32)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def initials(name: str) -> str:
    parts = [p for p in name.replace('Dr.', '').split() if p]
    return ''.join(p[0] for p in parts[:2]).upper() or '?'


def password_problem(password: str) -> str | None:
    if len(password) < 10:
        return 'Use at least 10 characters.'
    if password.lower() == password or password.upper() == password:
        if not any(c.isdigit() for c in password) and not any(not c.isalnum() for c in password):
            return 'Mix in a number, symbol or capital letter.'
    common = {'password123', 'healthbridge', '1234567890', 'qwertyuiop'}
    if password.lower() in common:
        return 'That password is too common.'
    return None
