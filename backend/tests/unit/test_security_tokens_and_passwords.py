from __future__ import annotations

import uuid

import pytest
from pydantic import SecretStr

from app.core.config import Settings
from app.core.exceptions import AuthenticationError, ConfigurationError
from app.core.security import (
    create_access_token,
    hash_password,
    verify_access_token,
    verify_password,
)
from app.db.enums import UserRole

TEST_SECRET = b"test-only-signing-key-at-least-32-bytes-long!"


def test_scrypt_hash_and_verify_roundtrip() -> None:
    raw_password = "Strong-Proofpath-Password-2026!"
    hashed_a = hash_password(raw_password)
    hashed_b = hash_password(raw_password)

    assert hashed_a.startswith("scrypt$16384$8$1$")
    assert hashed_a != hashed_b
    assert verify_password(raw_password, hashed_a) is True
    assert verify_password("Wrong-Password-2026!", hashed_a) is False
    assert verify_password(raw_password, "malformed-hash") is False
    assert verify_password(raw_password, None) is False


def test_password_length_boundaries() -> None:
    with pytest.raises(ValueError):
        hash_password("too-short")
    with pytest.raises(ValueError):
        hash_password("x" * 129)


def test_access_token_roundtrip_and_tamper_rejection() -> None:
    user_id = str(uuid.uuid4())
    token, expires_in = create_access_token(
        subject=user_id,
        role=UserRole.INVESTIGATOR,
        secret_bytes=TEST_SECRET,
        expires_minutes=30,
        now_ts=1_700_000_000,
    )
    assert expires_in == 1800
    assert token.startswith("v1.")

    claims = verify_access_token(token, TEST_SECRET, now_ts=1_700_000_100)
    assert str(claims.sub) == user_id
    assert claims.role == UserRole.INVESTIGATOR
    assert claims.typ == "access"

    # Tampered signature or payload must fail.
    tampered = f"{token[:-2]}aa"
    with pytest.raises(AuthenticationError):
        verify_access_token(tampered, TEST_SECRET, now_ts=1_700_000_100)

    # Wrong signing key must fail.
    with pytest.raises(AuthenticationError):
        verify_access_token(token, b"another-32-byte-secret-key-for-test!", now_ts=1_700_000_100)

    # Expired token must fail.
    with pytest.raises(AuthenticationError):
        verify_access_token(token, TEST_SECRET, now_ts=1_700_001_800)

    # Future-issued token must fail.
    with pytest.raises(AuthenticationError):
        verify_access_token(token, TEST_SECRET, now_ts=1_699_999_000)


@pytest.mark.parametrize(
    "bad_secret",
    [
        "",
        "short-secret",
        "REPLACE_ME_BEFORE_RUNNING_EVEN_IF_PADDED_TO_32_CHARS",
        "changethis-even-if-very-long-placeholder-secret",
    ],
)
def test_settings_rejects_weak_or_placeholder_jwt_secret(bad_secret: str) -> None:
    cfg = Settings(jwt_secret_key=SecretStr(bad_secret))
    with pytest.raises(ConfigurationError):
        cfg.get_jwt_secret_bytes()
