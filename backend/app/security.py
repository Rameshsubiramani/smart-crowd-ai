"""Password hashing (bcrypt), JWT tokens, and Fernet encryption for camera credentials."""
from datetime import datetime, timedelta, timezone
import base64
import hashlib

import bcrypt
import jwt
from cryptography.fernet import Fernet

from .config import settings


def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()


def verify_password(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode(), hashed.encode())
    except ValueError:
        return False


def create_token(username: str, role: str) -> str:
    exp = datetime.now(timezone.utc) + timedelta(minutes=settings.JWT_EXPIRE_MIN)
    return jwt.encode({"sub": username, "role": role, "exp": exp}, settings.JWT_SECRET, algorithm=settings.JWT_ALG)


def decode_token(token: str) -> dict:
    return jwt.decode(token, settings.JWT_SECRET, algorithms=[settings.JWT_ALG])


def _fernet() -> Fernet:
    key = settings.FERNET_KEY
    if not key:  # derive a stable development key from JWT_SECRET – set FERNET_KEY in production!
        key = base64.urlsafe_b64encode(hashlib.sha256(("fernet:" + settings.JWT_SECRET).encode()).digest()).decode()
    return Fernet(key.encode() if isinstance(key, str) else key)


def encrypt(value: str | None) -> str | None:
    return _fernet().encrypt(value.encode()).decode() if value else None


def decrypt(value: str | None) -> str | None:
    return _fernet().decrypt(value.encode()).decode() if value else None
