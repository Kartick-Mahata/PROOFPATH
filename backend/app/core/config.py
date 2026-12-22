import os
from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from dotenv import load_dotenv
from pydantic import BaseModel, ConfigDict, Field, SecretStr

from app.core.exceptions import ConfigurationError

BACKEND_DIR = Path(__file__).resolve().parents[2]
ENV_FILE = BACKEND_DIR / ".env"

_PLACEHOLDER_PREFIXES = ("replace_me", "replace_with", "changethis")
_LOCAL_DB_SQLITE_DEFAULT = "sqlite+pysqlite:///./storage/proofpath_dev.db"
_LOCAL_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})


def _resolve_sqlite_url(raw_url: str) -> str:
    """Resolve relative sqlite ./ paths against BACKEND_DIR for consistent CWD behavior."""
    prefix = "sqlite+pysqlite:///./"
    if raw_url.startswith(prefix):
        rel_path = raw_url.removeprefix(prefix)
        abs_path = (BACKEND_DIR / rel_path).resolve()
        return f"sqlite+pysqlite:///{abs_path.as_posix()}"
    return raw_url


def normalize_database_url(raw_url: str) -> str:
    """Normalize local SQLite or Neon PostgreSQL URLs for SQLAlchemy 2.x + psycopg."""
    cleaned = raw_url.strip()
    if not cleaned:
        return _resolve_sqlite_url(_LOCAL_DB_SQLITE_DEFAULT)

    if cleaned.startswith("sqlite"):
        return _resolve_sqlite_url(cleaned)

    if cleaned.startswith("postgres://"):
        cleaned = "postgresql+psycopg://" + cleaned.removeprefix("postgres://")
    elif cleaned.startswith("postgresql://"):
        cleaned = "postgresql+psycopg://" + cleaned.removeprefix("postgresql://")

    if cleaned.startswith("postgresql+psycopg://"):
        parts = urlsplit(cleaned)
        host = (parts.hostname or "").lower()
        query_items = parse_qsl(parts.query, keep_blank_values=True)
        has_sslmode = any(key.lower() == "sslmode" for key, _ in query_items)
        if host and host not in _LOCAL_HOSTS and not has_sslmode:
            query_items.append(("sslmode", "require"))
            cleaned = urlunsplit(
                (
                    parts.scheme,
                    parts.netloc,
                    parts.path,
                    urlencode(query_items),
                    parts.fragment,
                )
            )

    return cleaned


class Settings(BaseModel):
    """Runtime settings loaded strictly on the backend."""

    model_config = ConfigDict(extra="ignore")

    app_env: str = "development"
    app_name: str = "PROOFPATH"
    api_host: str = "127.0.0.1"
    api_port: int = Field(default=8000, ge=1, le=65535)
    cors_origins: list[str] = Field(
        default_factory=lambda: ["http://localhost:5173", "http://127.0.0.1:5173"]
    )
    ai_mode: Literal["mock", "gemini"] = "mock"
    ocr_mode: Literal["mock", "paddleocr"] = "mock"
    asr_mode: Literal["mock", "faster_whisper"] = "mock"
    allow_external_ai_upload: bool = False
    database_url: SecretStr = Field(
        default_factory=lambda: SecretStr(_LOCAL_DB_SQLITE_DEFAULT)
    )
    jwt_secret_key: SecretStr = Field(default_factory=lambda: SecretStr(""))
    access_token_expire_minutes: int = Field(default=60, ge=5, le=1440)
    auth_rate_limit_window_seconds: int = Field(default=60, ge=1, le=3600)
    auth_login_max_attempts: int = Field(default=10, ge=1, le=1000)
    auth_register_max_attempts: int = Field(default=5, ge=1, le=1000)
    gemini_model: str = "gemini-2.5-flash"
    evidence_storage_dir: Path = Path("./storage/evidence")
    max_upload_mb: int = Field(default=25, ge=1, le=500)

    def get_database_url(self) -> str:
        """Return resolved database URL without exposing it in logs or repr."""
        return normalize_database_url(self.database_url.get_secret_value())

    def get_evidence_storage_path(self) -> Path:
        """Return resolved storage path anchored inside BACKEND_DIR when relative."""
        if self.evidence_storage_dir.is_absolute():
            return self.evidence_storage_dir
        return (BACKEND_DIR / self.evidence_storage_dir).resolve()

    def get_jwt_secret_bytes(self) -> bytes:
        """Return validated token signing key bytes; fail closed on weak/placeholder values."""
        raw = self.jwt_secret_key.get_secret_value().strip()
        lowered = raw.lower()
        if (
            not raw
            or len(raw) < 32
            or lowered.startswith(_PLACEHOLDER_PREFIXES)
        ):
            raise ConfigurationError(
                "JWT_SECRET_KEY is missing, shorter than 32 characters, or set to a placeholder."
            )
        return raw.encode("utf-8")


@lru_cache
def get_settings() -> Settings:
    """Load backend/.env safely without exposing secret values."""
    if ENV_FILE.exists():
        load_dotenv(ENV_FILE, override=False)

    origins_raw = os.getenv(
        "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    )
    origins = [
        item.strip().rstrip("/")
        for item in origins_raw.split(",")
        if item.strip()
    ]

    raw_db_url = os.getenv("DATABASE_URL") or _LOCAL_DB_SQLITE_DEFAULT
    raw_port = os.getenv("PORT") or os.getenv("API_PORT") or "8000"

    return Settings.model_validate(
        {
            "app_env": os.getenv("APP_ENV", "development"),
            "app_name": os.getenv("APP_NAME", "PROOFPATH"),
            "api_host": os.getenv("API_HOST", "127.0.0.1"),
            "api_port": raw_port,
            "cors_origins": origins,
            "ai_mode": os.getenv("AI_MODE", "mock"),
            "ocr_mode": os.getenv("OCR_MODE", "mock"),
            "asr_mode": os.getenv("ASR_MODE", "mock"),
            "allow_external_ai_upload": os.getenv(
                "ALLOW_EXTERNAL_AI_UPLOAD", "false"
            ).lower()
            == "true",
            "database_url": raw_db_url,
            "jwt_secret_key": os.getenv("JWT_SECRET_KEY", ""),
            "access_token_expire_minutes": os.getenv(
                "ACCESS_TOKEN_EXPIRE_MINUTES", "60"
            ),
            "auth_rate_limit_window_seconds": os.getenv(
                "AUTH_RATE_LIMIT_WINDOW_SECONDS", "60"
            ),
            "auth_login_max_attempts": os.getenv("AUTH_LOGIN_MAX_ATTEMPTS", "10"),
            "auth_register_max_attempts": os.getenv("AUTH_REGISTER_MAX_ATTEMPTS", "5"),
            "gemini_model": os.getenv("GEMINI_MODEL", "gemini-2.5-flash"),
            "evidence_storage_dir": os.getenv(
                "EVIDENCE_STORAGE_DIR", "./storage/evidence"
            ),
            "max_upload_mb": os.getenv("MAX_UPLOAD_MB", "25"),
        }
    )
