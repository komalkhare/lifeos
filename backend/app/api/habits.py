from datetime import date, datetime, timedelta
from typing import List
from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.time_utils import get_zoneinfo, utc_now
from app.models.models import Habit, HabitLog, User, UserPreference
from app.schemas.schemas import HabitCreate, HabitLogRequest, HabitOut, HabitUpdate
from app.services.audit_service import log_activity

router = APIRouter(prefix="/api/habits", tags=["habits"])


def _recalculate_streaks(db: Session, habit: Habit, today_d: date) -> None:
    completed_dates = {
        row.log_date
        for row in db.query(HabitLog)
        .filter(HabitLog.habit_id == habit.id, HabitLog.status == "completed")
        .all()
    }
    if not completed_dates:
        habit.current_streak = 0
        return

    # Count consecutive days ending at today_d (or yesterday if today isn't logged yet)
    cursor = today_d if today_d in completed_dates else (today_d - timedelta(days=1))
    streak = 0
    while cursor in completed_dates:
        streak += 1
        cursor -= timedelta(days=1)
        if habit.frequency == "weekdays":
            while cursor.weekday() >= 5 and cursor not in completed_dates:
                cursor -= timedelta(days=1)

    habit.current_streak = streak
    if streak > habit.best_streak:
        habit.best_streak = streak


def _serialize_habit(db: Session, habit: Habit, today_d: date) -> HabitOut:
    week_start = today_d - timedelta(days=6)
    logs = (
        db.query(HabitLog)
        .filter(HabitLog.habit_id == habit.id, HabitLog.log_date >= week_start, HabitLog.log_date <= today_d)
        .all()
    )
    today_log = next((l for l in logs if l.log_date == today_d), None)
    weekly_completions = sum(1 for l in logs if l.status == "completed")
    return HabitOut(
        id=habit.id,
        title=habit.title,
        description=habit.description,
        category_slug=habit.category_slug,
        frequency=habit.frequency,
        target_days=habit.target_days or [0, 1, 2, 3, 4, 5, 6],
        target_per_day=habit.target_per_day,
        preferred_time=habit.preferred_time,
        reminder_enabled=habit.reminder_enabled,
        current_streak=habit.current_streak,
        best_streak=habit.best_streak,
        is_active=habit.is_active,
        today_status=today_log.status if today_log else "pending",
        today_count=today_log.completed_count if today_log else 0,
        weekly_completions=weekly_completions,
        created_at=habit.created_at,
    )


@router.get("", response_model=List[HabitOut])
def list_habits(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz = get_zoneinfo(prefs.timezone if prefs else "Asia/Kolkata")
    today_d = datetime.now(tz).date()
    habits = db.query(Habit).filter(Habit.user_id == user.id).order_by(Habit.preferred_time.asc()).all()
    return [_serialize_habit(db, h, today_d) for h in habits]


@router.post("", response_model=HabitOut, status_code=status.HTTP_201_CREATED)
def create_habit(payload: HabitCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz = get_zoneinfo(prefs.timezone if prefs else "Asia/Kolkata")
    today_d = datetime.now(tz).date()

    habit = Habit(
        user_id=user.id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        category_slug=payload.category_slug,
        frequency=payload.frequency,
        target_days=payload.target_days,
        target_per_day=payload.target_per_day,
        preferred_time=payload.preferred_time,
        reminder_enabled=payload.reminder_enabled,
    )
    db.add(habit)
    db.flush()
    log_activity(db, user.id, "habit_created", "habit", habit.id, {"title": habit.title})
    db.commit()
    db.refresh(habit)
    return _serialize_habit(db, habit, today_d)


@router.patch("/{habit_id}", response_model=HabitOut)
def update_habit(habit_id: str, payload: HabitUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    habit = db.query(Habit).filter(Habit.id == habit_id, Habit.user_id == user.id).first()
    if not habit:
        raise HTTPException(status_code=404, detail="Habit not found.")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(habit, k, v)
    db.commit()
    db.refresh(habit)
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    today_d = datetime.now(get_zoneinfo(prefs.timezone if prefs else "Asia/Kolkata")).date()
    return _serialize_habit(db, habit, today_d)


@router.post("/{habit_id}/log", response_model=HabitOut)
def log_habit(habit_id: str, payload: HabitLogRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    habit = db.query(Habit).filter(Habit.id == habit_id, Habit.user_id == user.id).first()
    if not habit:
        raise HTTPException(status_code=404, detail="Habit not found.")

    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    today_d = datetime.now(get_zoneinfo(prefs.timezone if prefs else "Asia/Kolkata")).date()
    target_d = payload.log_date or today_d

    existing = (
        db.query(HabitLog)
        .filter(HabitLog.habit_id == habit.id, HabitLog.log_date == target_d)
        .first()
    )
    if existing:
        existing.completed_count = payload.completed_count
        existing.status = payload.status
        existing.notes = payload.notes
        existing.logged_at = utc_now()
    else:
        db.add(
            HabitLog(
                habit_id=habit.id,
                user_id=user.id,
                log_date=target_d,
                completed_count=payload.completed_count,
                status=payload.status,
                notes=payload.notes,
            )
        )
    db.flush()
    _recalculate_streaks(db, habit, today_d)
    log_activity(db, user.id, "habit_logged", "habit", habit.id, {"date": target_d.isoformat(), "status": payload.status})
    db.commit()
    db.refresh(habit)
    return _serialize_habit(db, habit, today_d)


@router.get("/{habit_id}/logs")
def get_habit_logs(habit_id: str, days: int = 30, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    habit = db.query(Habit).filter(Habit.id == habit_id, Habit.user_id == user.id).first()
    if not habit:
        raise HTTPException(status_code=404, detail="Habit not found.")
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    today_d = datetime.now(get_zoneinfo(prefs.timezone if prefs else "Asia/Kolkata")).date()
    since = today_d - timedelta(days=max(1, min(days, 90)))
    logs = (
        db.query(HabitLog)
        .filter(HabitLog.habit_id == habit.id, HabitLog.log_date >= since)
        .order_by(HabitLog.log_date.asc())
        .all()
    )
    return [
        {"date": l.log_date.isoformat(), "status": l.status, "completed_count": l.completed_count, "notes": l.notes}
        for l in logs
    ]


@router.delete("/{habit_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_habit(habit_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    habit = db.query(Habit).filter(Habit.id == habit_id, Habit.user_id == user.id).first()
    if not habit:
        raise HTTPException(status_code=404, detail="Habit not found.")
    db.delete(habit)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
