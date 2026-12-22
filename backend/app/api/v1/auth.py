from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import Settings, get_settings
from app.core.exceptions import RateLimitExceededError
from app.core.rate_limit import auth_rate_limiter
from app.db.models.user import User
from app.db.session import get_db
from app.schemas.auth import (
    TokenResponse,
    UserLoginRequest,
    UserPublicResponse,
    UserRegisterRequest,
)
from app.services.audit_service import record_audit_log
from app.services.auth_service import authenticate_user, register_user

router = APIRouter(prefix="/auth", tags=["auth"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client is not None else None


@router.post(
    "/register",
    response_model=UserPublicResponse,
    status_code=status.HTTP_201_CREATED,
)
def register(
    payload: UserRegisterRequest,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> UserPublicResponse:
    """Register a new user with strict least-privilege role=viewer."""
    client_ip = _client_ip(request)
    allowed, retry_after = auth_rate_limiter.check_and_record(
        f"register:{client_ip or 'unknown'}",
        max_attempts=settings.auth_register_max_attempts,
        window_seconds=settings.auth_rate_limit_window_seconds,
    )
    if not allowed:
        record_audit_log(
            db,
            action="user.register_rate_limited",
            resource_type="user",
            resource_id=payload.email,
            actor_id=None,
            actor_type="anonymous",
            details={
                "client_ip": client_ip or "unknown",
                "retry_after_seconds": retry_after,
            },
            ip_address=client_ip,
        )
        db.commit()
        raise RateLimitExceededError(
            "Too many registration attempts. Please retry later.",
            retry_after_seconds=retry_after,
        )

    user = register_user(db, payload, ip_address=client_ip)
    return UserPublicResponse.model_validate(user)


@router.post(
    "/login",
    response_model=TokenResponse,
    status_code=status.HTTP_200_OK,
)
def login(
    payload: UserLoginRequest,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> TokenResponse:
    """Authenticate an active user and return a signed bearer token."""
    client_ip = _client_ip(request)
    ip_token = client_ip or "unknown"
    allowed, retry_after = auth_rate_limiter.check_and_record_many(
        [
            (
                f"login:{ip_token}:{payload.email}",
                settings.auth_login_max_attempts,
                settings.auth_rate_limit_window_seconds,
            ),
            (
                f"login_ip:{ip_token}",
                settings.auth_login_max_attempts * 2,
                settings.auth_rate_limit_window_seconds,
            ),
        ]
    )
    if not allowed:
        record_audit_log(
            db,
            action="user.login_rate_limited",
            resource_type="user",
            resource_id=payload.email,
            actor_id=None,
            actor_type="anonymous",
            details={
                "client_ip": ip_token,
                "retry_after_seconds": retry_after,
            },
            ip_address=client_ip,
        )
        db.commit()
        raise RateLimitExceededError(
            "Too many authentication attempts. Please retry later.",
            retry_after_seconds=retry_after,
        )

    user, token, expires_in = authenticate_user(
        db,
        payload,
        settings,
        ip_address=client_ip,
    )
    return TokenResponse(
        access_token=token,
        expires_in_seconds=expires_in,
        user=UserPublicResponse.model_validate(user),
    )


@router.get(
    "/me",
    response_model=UserPublicResponse,
    status_code=status.HTTP_200_OK,
)
def read_me(
    current_user: Annotated[User, Depends(get_current_user)],
) -> UserPublicResponse:
    """Return the authenticated user's public profile."""
    return UserPublicResponse.model_validate(current_user)
