from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.exceptions import AuthenticationError, AuthorizationError, ConflictError
from app.core.security import (
    create_access_token,
    get_dummy_password_hash,
    hash_password,
    verify_password,
)
from app.db.enums import UserRole
from app.db.models.user import User
from app.schemas.auth import UserLoginRequest, UserRegisterRequest
from app.services.audit_service import record_audit_log


def register_user(
    db: Session,
    payload: UserRegisterRequest,
    *,
    ip_address: str | None = None,
) -> User:
    """Create a new user with strict least-privilege role=viewer and record an audit log."""
    existing = db.scalar(select(User).where(User.email == payload.email))
    if existing is not None:
        raise ConflictError("An account with this email already exists.")

    user = User(
        email=payload.email,
        full_name=payload.full_name,
        role=UserRole.VIEWER,
        hashed_password=hash_password(payload.password),
        is_active=True,
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise ConflictError("An account with this email already exists.") from exc

    record_audit_log(
        db,
        action="user.registered",
        resource_type="user",
        resource_id=str(user.id),
        actor_id=user.id,
        actor_type="user",
        details={"role": user.role.value},
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(user)
    return user


def authenticate_user(
    db: Session,
    payload: UserLoginRequest,
    settings: Settings,
    *,
    ip_address: str | None = None,
) -> tuple[User, str, int]:
    """Authenticate credentials in constant time and issue a signed bearer token."""
    user = db.scalar(select(User).where(User.email == payload.email))

    if user is None or user.hashed_password is None:
        verify_password(payload.password, get_dummy_password_hash())
        record_audit_log(
            db,
            action="user.login_failed",
            resource_type="user",
            resource_id=str(user.id) if user is not None else "unknown",
            actor_id=user.id if user is not None else None,
            actor_type="user",
            details={"reason": "invalid_credentials"},
            ip_address=ip_address,
        )
        db.commit()
        raise AuthenticationError("Invalid email or password.")

    if not verify_password(payload.password, user.hashed_password):
        record_audit_log(
            db,
            action="user.login_failed",
            resource_type="user",
            resource_id=str(user.id),
            actor_id=user.id,
            actor_type="user",
            details={"reason": "invalid_credentials"},
            ip_address=ip_address,
        )
        db.commit()
        raise AuthenticationError("Invalid email or password.")

    if not user.is_active:
        record_audit_log(
            db,
            action="user.login_blocked",
            resource_type="user",
            resource_id=str(user.id),
            actor_id=user.id,
            actor_type="user",
            details={"reason": "inactive_account"},
            ip_address=ip_address,
        )
        db.commit()
        raise AuthorizationError("User account is inactive.")

    secret_bytes = settings.get_jwt_secret_bytes()
    token, expires_in = create_access_token(
        subject=str(user.id),
        role=user.role,
        secret_bytes=secret_bytes,
        expires_minutes=settings.access_token_expire_minutes,
    )
    record_audit_log(
        db,
        action="user.login_succeeded",
        resource_type="user",
        resource_id=str(user.id),
        actor_id=user.id,
        actor_type="user",
        details={"role": user.role.value},
        ip_address=ip_address,
    )
    db.commit()
    return user, token, expires_in


def get_user_by_id(db: Session, user_id: uuid.UUID) -> User | None:
    """Fetch a user by primary key."""
    return db.scalar(select(User).where(User.id == user_id))
