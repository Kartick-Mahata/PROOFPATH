from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import app


def test_zero_cost_mock_defaults() -> None:
    """Ensure local dev defaults stay in offline mock mode with uploads disabled."""
    settings = get_settings()
    assert settings.ai_mode == "mock"
    assert settings.ocr_mode == "mock"
    assert settings.asr_mode == "mock"
    assert settings.allow_external_ai_upload is False


def test_health_endpoint_does_not_leak_secrets() -> None:
    """Verify /health responds 200 and exposes no credentials."""
    client = TestClient(app)
    response = client.get("/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["ai_mode"] == "mock"
    assert "database_url" not in payload
    assert "gemini_api_key" not in payload


def test_settings_redacts_database_url_in_repr() -> None:
    """Verify SecretStr prevents accidental credential leakage in repr/str."""
    settings = get_settings()
    text = repr(settings)
    assert "proofpath_dev.db" not in text
    assert "REPLACE_ME" not in text
    assert settings.get_database_url().startswith("sqlite+pysqlite:///")
