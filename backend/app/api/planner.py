from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.models import Category, Task, User, UserPreference
from app.services.audit_service import log_activity
from app.services.planner_engine import build_daily_plan
from app.services.scheduler_engine import schedule_reminders_for_task

router = APIRouter(prefix="/api/planner", tags=["planner"])


class ApplyRescheduleItem(BaseModel):
    task_id: str
    proposed_start_utc: str
    proposed_due_utc: str


class ApplyRescheduleRequest(BaseModel):
    moves: List[ApplyRescheduleItem]


class BreakdownRequest(BaseModel):
    goal_title: str = Field(min_length=2, max_length=200)
    parts: int = Field(default=3, ge=2, le=10)
    category_slug: str = "learning"
    estimated_minutes_per_part: int = Field(default=45, ge=15, le=240)
    project_id: Optional[str] = None


@router.get("/daily")
def get_daily_plan(target_date: Optional[date] = None, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return build_daily_plan(db, user, target_date)


@router.post("/apply-reschedule")
def apply_reschedule(payload: ApplyRescheduleRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    updated = 0
    for item in payload.moves:
        t = db.query(Task).filter(Task.id == item.task_id, Task.user_id == user.id).first()
        if t and t.status in ("pending", "in_progress", "missed"):
            t.start_at = datetime.fromisoformat(item.proposed_start_utc.replace("Z", ""))
            t.due_at = datetime.fromisoformat(item.proposed_due_utc.replace("Z", ""))
            t.status = "pending"
            schedule_reminders_for_task(db, t, prefs)
            updated += 1
    log_activity(db, user.id, "planner_applied_reschedule", "task", None, {"updated_count": updated})
    db.commit()
    return {"updated_count": updated}


@router.post("/breakdown")
def breakdown_goal(payload: BreakdownRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    cat = db.query(Category).filter(Category.user_id == user.id, Category.slug == payload.category_slug).first()
    plan = build_daily_plan(db, user)
    slots = plan["available_slots"]

    created = []
    for i in range(1, payload.parts + 1):
        due_at = None
        start_at = None
        if i - 1 < len(slots) and slots[i - 1]["duration_minutes"] >= payload.estimated_minutes_per_part:
            s_utc = datetime.fromisoformat(slots[i - 1]["start_at_utc"].replace("Z", ""))
            start_at = s_utc
            due_at = s_utc + timedelta(minutes=payload.estimated_minutes_per_part)
        t = Task(
            user_id=user.id,
            category_id=cat.id if cat else None,
            project_id=payload.project_id,
            title=f"{payload.goal_title.strip()} — Part {i}/{payload.parts}",
            priority="medium",
            start_at=start_at,
            due_at=due_at,
            estimated_minutes=payload.estimated_minutes_per_part,
            reminder_enabled=bool(due_at),
            reminder_before_minutes=15,
        )
        db.add(t)
        db.flush()
        schedule_reminders_for_task(db, t, prefs)
        created.append({"id": t.id, "title": t.title, "due_at": t.due_at.isoformat() + "Z" if t.due_at else None})

    log_activity(db, user.id, "goal_broken_down", "task", None, {"goal": payload.goal_title, "parts": payload.parts})
    db.commit()
    return {"created_tasks": created}
