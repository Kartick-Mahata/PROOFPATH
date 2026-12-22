from __future__ import annotations

import unicodedata
from collections.abc import Generator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings, get_settings
from app.core.security import create_access_token, hash_password
from app.db.base import Base
from app.db.enums import UserRole
from app.db.models import User
from app.db.session import build_engine, get_db
from app.main import create_app
from app.services.dialect_normalizer import (
    decode_regional_dialect,
    normalize_indic_digits,
)

TEST_JWT_SECRET = "dialect-unit-test-jwt-secret-min-32-bytes!"


def _nfc(text: str) -> str:
    return unicodedata.normalize("NFC", text)


def test_normalize_bengali_and_devanagari_digits() -> None:
    assert normalize_indic_digits("৮৯ ডিগ্রি এবং ৪২.৫ C") == "89 ডিগ্রি এবং 42.5 C"
    assert normalize_indic_digits("तापमान ९२ डिग्री") == "तापमान 92 डिग्री"


def test_purulia_bankura_rarh_oil_leak_and_overheat_phrase() -> None:
    text = "হামার ট্রান্সফরমারটা খুব গরম হইছে, ৮৯ ডিগ্রি সেলসিয়াস, আর তেল চুঁইছে"
    res = decode_regional_dialect(text=text, language_profile="bn-rarh")

    assert res.language_profile == "bn-rarh"
    assert "Purulia / Bankura" in res.detected_dialect
    assert "আমার" in res.normalized_standard_text
    assert "অতিরিক্ত তাপমাত্রা" in res.normalized_standard_text
    assert "তেল লিক হচ্ছে" in res.normalized_standard_text
    assert "89" in res.normalized_standard_text

    matched_sources = {m.source_term for m in res.matched_dialect_terms}
    assert {"হামার", "গরম হইছে", "তেল চুঁইছে"}.issubset(matched_sources)

    assert res.signals.detected_temperature_celsius == 89.0
    assert res.signals.oil_leak_detected is True
    assert res.signals.smoke_detected is False
    assert res.signals.work_completed is False
    assert res.signals.urgency == "critical"
    assert "Oil leak detected" in res.english_summary
    assert "89 °C" in res.english_summary


def test_purulia_bankura_smoke_and_power_cutoff_emergency() -> None:
    text = "মেশিন থেকে ধোঁয়া বাইর হইছে, বিপদ আছে, এখনই কারেন্ট কাটো!"
    res = decode_regional_dialect(text=text, language_profile="bn-rarh")

    assert _nfc("ধোঁয়া বের হচ্ছে") in res.normalized_standard_text
    assert _nfc("জরুরি সতর্কতা") in res.normalized_standard_text
    assert res.signals.smoke_detected is True
    assert res.signals.urgency == "critical"
    assert "Smoke emission observed" in res.english_summary


def test_purulia_bankura_variants_and_work_completion() -> None:
    leak_text = "ভালভ থেকে তেল গড়াইছে আর পাশের পাইপে তেল পড়ত্যেছে"
    leak_res = decode_regional_dialect(text=leak_text, language_profile="bn-rarh")
    assert leak_res.signals.oil_leak_detected is True
    assert leak_res.signals.urgency == "warning"

    done_text = "কাজ হই গেছে, এখন কোনো গড়বড় নাই।"
    done_res = decode_regional_dialect(text=done_text, language_profile="bn-rarh")
    assert _nfc("কাজ সম্পন্ন হয়েছে") in done_res.normalized_standard_text
    assert _nfc("নেই") in done_res.normalized_standard_text
    assert done_res.signals.work_completed is True
    assert done_res.signals.urgency == "normal"

    sarah_res = decode_regional_dialect(
        text="হামাদের কাজ সারা হই গেছে আর সব করত্যেছে ঠিকমতো",
        language_profile="bn-rarh",
    )
    assert _nfc("আমাদের") in sarah_res.normalized_standard_text
    assert _nfc("কাজ সম্পন্ন হয়েছে") in sarah_res.normalized_standard_text
    assert _nfc("করছে") in sarah_res.normalized_standard_text
    assert sarah_res.signals.work_completed is True
    assert sarah_res.signals.urgency == "normal"


def test_standard_bengali_hindi_and_english_profiles() -> None:
    bn_res = decode_regional_dialect(
        text="ট্রান্সফরমারের কাজ শেষ হয়নি, তাপমাত্রা ৬৫ ডিগ্রি সেলসিয়াস।",
        language_profile="bn-IN",
    )
    assert bn_res.signals.work_completed is False
    assert bn_res.signals.detected_temperature_celsius == 65.0
    assert bn_res.signals.urgency == "warning"

    hi_res = decode_regional_dialect(
        text="ट्रांसफार्मर से तेल लीक हो रहा है और धुआं निकल रहा है, तापमान ९१ डिग्री।",
        language_profile="hi-IN",
    )
    assert hi_res.detected_dialect == "Hindi (hi-IN)"
    assert hi_res.signals.detected_temperature_celsius == 91.0
    assert hi_res.signals.oil_leak_detected is True
    assert hi_res.signals.smoke_detected is True
    assert hi_res.signals.urgency == "critical"

    en_res = decode_regional_dialect(
        text="Transformer inspection work completed at 41 C, all clear.",
        language_profile="en-IN",
    )
    assert en_res.detected_dialect == "English (en-IN)"
    assert en_res.signals.detected_temperature_celsius == 41.0
    assert en_res.signals.work_completed is True
    assert en_res.signals.urgency == "normal"


@pytest.fixture()
def dialect_api_client(
    tmp_path: Path,
) -> Generator[tuple[TestClient, str], None, None]:
    db_file = tmp_path / "dialect_api.db"
    db_url = f"sqlite+pysqlite:///{db_file.as_posix()}"
    engine = build_engine(db_url)
    Base.metadata.create_all(engine)
    session_factory = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )

    test_settings = Settings(
        database_url=SecretStr(db_url),
        jwt_secret_key=SecretStr(TEST_JWT_SECRET),
        evidence_storage_dir=tmp_path / "storage",
    )

    app = create_app()

    def _override_db() -> Generator[Session, None, None]:
        session = session_factory()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_settings] = lambda: test_settings

    with session_factory() as db:
        user = User(
            email="field@proofpath.local",
            full_name="Field Operator",
            hashed_password=hash_password("DemoOnly!ProofPath2026"),
            role=UserRole.INVESTIGATOR,
            is_active=True,
        )
        db.add(user)
        db.commit()
        token, _ = create_access_token(
            subject=str(user.id),
            role=user.role,
            secret_bytes=TEST_JWT_SECRET.encode("utf-8"),
            expires_minutes=60,
        )

    try:
        with TestClient(app) as client:
            yield client, token
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


def test_decode_dialect_endpoint_auth_and_payload(
    dialect_api_client: tuple[TestClient, str],
) -> None:
    client, token = dialect_api_client

    unauth = client.post(
        "/api/v1/evidence/decode-dialect",
        json={"text": "তেল চুঁইছে", "language_profile": "bn-rarh"},
    )
    assert unauth.status_code == 401

    ok = client.post(
        "/api/v1/evidence/decode-dialect",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "text": "হামার মেশিন গরম হইছে ৮৫ ডিগ্রি আর তেল চুঁইছে",
            "language_profile": "bn-rarh",
        },
    )
    assert ok.status_code == 200
    body = ok.json()
    assert body["language_profile"] == "bn-rarh"
    assert body["decoder_mode"] == "deterministic_local"
    assert body["signals"]["detected_temperature_celsius"] == 85.0
    assert body["signals"]["oil_leak_detected"] is True
    assert body["signals"]["urgency"] == "critical"
    assert any(m["source_term"] == _nfc("তেল চুঁইছে") for m in body["matched_dialect_terms"])

    blank = client.post(
        "/api/v1/evidence/decode-dialect",
        headers={"Authorization": f"Bearer {token}"},
        json={"text": "   ", "language_profile": "bn-rarh"},
    )
    assert blank.status_code == 422
