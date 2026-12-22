from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
import uuid
from functools import lru_cache
from typing import Literal

from pydantic import BaseModel, ConfigDict, ValidationError

from app.core.exceptions import AuthenticationError
from app.db.enums import UserRole

SCRYPT_N = 16384
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_DKLEN = 64
SALT_BYTES = 16
MIN_PASSWORD_LENGTH = 12
MAX_PASSWORD_LENGTH = 128
TOKEN_VERSION = "v1"


class TokenClaims(BaseModel):
    """Validated claims decoded from an HMAC-SHA256 bearer access token."""

    model_config = ConfigDict(extra="forbid")

    sub: uuid.UUID
    role: UserRole
    typ: Literal["access"]
    iat: int
    exp: int
    jti: str


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * (-len(encoded) % 4)
    return base64.urlsafe_b64decode(f"{encoded}{padding}".encode("ascii"))


def hash_password(password: str) -> str:
    """Hash a password using stdlib hashlib.scrypt with a random 128-bit salt."""
    if not (MIN_PASSWORD_LENGTH <= len(password) <= MAX_PASSWORD_LENGTH):
        raise ValueError(
            f"Password length must be between {MIN_PASSWORD_LENGTH} and {MAX_PASSWORD_LENGTH} characters."
        )
    salt = secrets.token_bytes(SALT_BYTES)
    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=SCRYPT_DKLEN,
    )
    return (
        f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}$"
        f"{_b64url_encode(salt)}${_b64url_encode(digest)}"
    )


def verify_password(password: str, stored_hash: str | None) -> bool:
    """Verify a plaintext password against a stored scrypt hash in constant time."""
    if (
        not password
        or len(password) > MAX_PASSWORD_LENGTH
        or not stored_hash
    ):
        return False

    parts = stored_hash.split("$")
    if len(parts) != 6 or parts[0] != "scrypt":
        return False

    try:
        n = int(parts[1])
        r = int(parts[2])
        p = int(parts[3])
        salt = _b64url_decode(parts[4])
        expected_digest = _b64url_decode(parts[5])
    except (ValueError, UnicodeEncodeError):
        return False

    if n < 2 or r < 1 or p < 1 or len(salt) < 8 or len(expected_digest) == 0:
        return False

    actual_digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=n,
        r=r,
        p=p,
        dklen=len(expected_digest),
    )
    return hmac.compare_digest(actual_digest, expected_digest)


@lru_cache
def get_dummy_password_hash() -> str:
    """Return a cached dummy scrypt hash to equalize login failure timing."""
    return hash_password("dummy-timing-equalizer-secret")


def create_access_token(
    subject: str,
    role: UserRole,
    secret_bytes: bytes,
    expires_minutes: int,
    now_ts: int | None = None,
) -> tuple[str, int]:
    """Create a signed v1 HMAC-SHA256 bearer access token."""
    issued_at = now_ts if now_ts is not None else int(time.time())
    expires_in = expires_minutes * 60
    payload = {
        "sub": subject,
        "role": role.value,
        "typ": "access",
        "iat": issued_at,
        "exp": issued_at + expires_in,
        "jti": secrets.token_hex(16),
    }
    payload_bytes = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode(
        "utf-8"
    )
    payload_b64 = _b64url_encode(payload_bytes)
    signing_input = f"{TOKEN_VERSION}.{payload_b64}".encode("ascii")
    sig = hmac.new(secret_bytes, signing_input, hashlib.sha256).digest()
    return f"{TOKEN_VERSION}.{payload_b64}.{_b64url_encode(sig)}", expires_in


def verify_access_token(
    token: str,
    secret_bytes: bytes,
    now_ts: int | None = None,
) -> TokenClaims:
    """Verify an HMAC-SHA256 bearer access token and enforce expiration."""
    parts = token.split(".")
    if len(parts) != 3 or parts[0] != TOKEN_VERSION:
        raise AuthenticationError("Invalid access token.")

    version, payload_b64, sig_b64 = parts
    signing_input = f"{version}.{payload_b64}".encode("ascii")
    expected_sig = hmac.new(secret_bytes, signing_input, hashlib.sha256).digest()

    try:
        provided_sig = _b64url_decode(sig_b64)
    except (ValueError, UnicodeEncodeError) as exc:
        raise AuthenticationError("Invalid access token.") from exc

    if not hmac.compare_digest(provided_sig, expected_sig):
        raise AuthenticationError("Invalid access token.")

    try:
        payload_raw = _b64url_decode(payload_b64).decode("utf-8")
        payload_dict = json.loads(payload_raw)
        claims = TokenClaims.model_validate(payload_dict)
    except (ValueError, UnicodeDecodeError, ValidationError) as exc:
        raise AuthenticationError("Invalid access token.") from exc

    current_ts = now_ts if now_ts is not None else int(time.time())
    if claims.exp <= current_ts:
        raise AuthenticationError("Access token has expired.")
    if claims.iat > current_ts + 60:
        raise AuthenticationError("Invalid access token.")

    return claims
