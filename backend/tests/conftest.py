from __future__ import annotations

from collections.abc import Generator

import pytest

from app.core.rate_limit import auth_rate_limiter, dialect_rate_limiter


@pytest.fixture(autouse=True)
def _reset_auth_rate_limiter() -> Generator[None, None, None]:
    """Ensure in-memory rate-limit buckets are isolated across tests."""
    auth_rate_limiter.reset()
    dialect_rate_limiter.reset()
    yield
    auth_rate_limiter.reset()
    dialect_rate_limiter.reset()
