from typing import List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.models import Integration, User
from app.schemas.schemas import IntegrationOut, IntegrationUpdate
from app.services.integrations_service import (
    INTEGRATION_CAPABILITIES,
    disconnect_integration,
    update_integration_config,
)

router = APIRouter(prefix="/api/integrations", tags=["integrations"])


@router.get("")
def list_integrations(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(Integration).filter(Integration.user_id == user.id).order_by(Integration.provider.asc()).all()
    return [
        {
            "id": r.id,
            "provider": r.provider,
            "display_name": r.display_name,
            "status": r.status,
            "config_json": r.config_json,
            "last_synced_at": r.last_synced_at.isoformat() + "Z" if r.last_synced_at else None,
            "capabilities": INTEGRATION_CAPABILITIES.get(r.provider, {}),
        }
        for r in rows
    ]


@router.patch("/{provider}", response_model=IntegrationOut)
def configure_integration(
    provider: str,
    payload: IntegrationUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    integ = db.query(Integration).filter(Integration.user_id == user.id, Integration.provider == provider).first()
    if not integ:
        raise HTTPException(status_code=404, detail="Integration provider not found.")
    try:
        return update_integration_config(db, integ, payload.status, payload.config_json)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/{provider}/disconnect", response_model=IntegrationOut)
def disconnect_integration_endpoint(
    provider: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    integ = db.query(Integration).filter(Integration.user_id == user.id, Integration.provider == provider).first()
    if not integ:
        raise HTTPException(status_code=404, detail="Integration provider not found.")
    return disconnect_integration(db, integ)
