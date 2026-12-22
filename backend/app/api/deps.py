from __future__ import annotations

from collections.abc import Callable
from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.exceptions import AuthenticationError, AuthorizationError
from app.core.security import verify_access_token
from app.db.enums import UserRole
from app.db.models.user import User
from app.db.session import get_db
from app.services.auth_service import get_user_by_id

bearer_scheme = HTTPBearer(auto_error=False)


def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> User:
    """Resolve and validate the authenticated active user from a Bearer token."""
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise AuthenticationError("Authentication credentials were not provided.")

    claims = verify_access_token(
        credentials.credentials,
        settings.get_jwt_secret_bytes(),
    )
    user = get_user_by_id(db, claims.sub)
    if user is None:
        raise AuthenticationError("Invalid access token.")
    if not user.is_active:
        raise AuthorizationError("User account is inactive.")
    return user


def require_roles(*allowed_roles: UserRole) -> Callable[[User], User]:
    """Build a FastAPI dependency enforcing least-privilege role membership."""

    def _enforce_role(
        current_user: Annotated[User, Depends(get_current_user)],
    ) -> User:
        if current_user.role not in allowed_roles:
            raise AuthorizationError("Insufficient permissions for this operation.")
        return current_user

    return _enforce_role
