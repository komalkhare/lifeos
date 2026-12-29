from collections import defaultdict, deque
import time
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import create_access_token, hash_password, verify_password
from app.models.models import User
from app.schemas.schemas import AuthLoginRequest, AuthRegisterRequest
from app.services.audit_service import log_activity
from app.services.seed_service import ensure_user_defaults

router = APIRouter(prefix="/api/auth", tags=["auth"])

_auth_attempts: dict[str, deque[float]] = defaultdict(deque)


def reset_auth_rate_limits() -> None:
    """Clear in-memory auth rate-limit buckets (used by tests)."""
    _auth_attempts.clear()


def _enforce_auth_rate_limit(request: Request) -> None:
    settings = get_settings()
    limit = settings.AUTH_RATE_LIMIT_MAX_ATTEMPTS
    window = settings.AUTH_RATE_LIMIT_WINDOW_SECONDS
    if limit <= 0 or window <= 0:
        return
    client_host = request.client.host if request.client else "unknown"
    now = time.monotonic()
    bucket = _auth_attempts[client_host]
    while bucket and now - bucket[0] > window:
        bucket.popleft()
    if len(bucket) >= limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many authentication attempts. Please wait a minute and try again.",
        )
    bucket.append(now)


@router.get("/status")
def auth_status():
    settings = get_settings()
    return {
        "auth_enabled": settings.ENABLE_AUTH,
        "mode": "multi_user_jwt" if settings.ENABLE_AUTH else "single_user_local",
    }


@router.post("/register")
def register(payload: AuthRegisterRequest, request: Request, db: Session = Depends(get_db)):
    _enforce_auth_rate_limit(request)
    existing = db.query(User).filter(User.email == payload.email.lower().strip()).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered.")
    user = User(
        email=payload.email.lower().strip(),
        full_name=payload.full_name.strip(),
        hashed_password=hash_password(payload.password),
        role="member",
    )
    db.add(user)
    db.flush()
    ensure_user_defaults(db, user)
    log_activity(db, user.id, "user_registered", "user", user.id, {"email": user.email})
    db.commit()
    token = create_access_token(user.id)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": user.id, "email": user.email, "full_name": user.full_name, "role": user.role},
    }


@router.post("/login")
def login(payload: AuthLoginRequest, request: Request, db: Session = Depends(get_db)):
    _enforce_auth_rate_limit(request)
    user = db.query(User).filter(User.email == payload.email.lower().strip()).first()
    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    ensure_user_defaults(db, user)
    log_activity(db, user.id, "user_login", "user", user.id)
    db.commit()
    token = create_access_token(user.id)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": user.id, "email": user.email, "full_name": user.full_name, "role": user.role},
    }


@router.get("/me")
def get_me(user: User = Depends(get_current_user)):
    return {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "role": user.role,
    }
