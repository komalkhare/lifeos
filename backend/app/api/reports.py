from datetime import date
from typing import Optional
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.models import User
from app.services.report_service import generate_evening_report, generate_morning_report, generate_weekly_report

router = APIRouter(prefix="/api/reports", tags=["reports"])


@router.get("/morning")
def get_morning_report(target_date: Optional[date] = None, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return generate_morning_report(db, user, target_date)


@router.get("/evening")
def get_evening_report(target_date: Optional[date] = None, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return generate_evening_report(db, user, target_date)


@router.get("/weekly")
def get_weekly_report(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return generate_weekly_report(db, user)
