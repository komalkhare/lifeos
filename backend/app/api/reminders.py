from typing import List, Optional
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.models import Reminder, Task, User
from app.services.scheduler_engine import process_due_reminders

router = APIRouter(prefix="/api/reminders", tags=["reminders"])


@router.get("")
def list_reminders(
    status_filter: Optional[str] = "pending",
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = (
        db.query(Reminder)
        .join(Task, Reminder.task_id == Task.id)
        .options(joinedload(Reminder.task))
        .filter(Reminder.user_id == user.id)
    )
    if status_filter and status_filter != "all":
        q = q.filter(Reminder.status == status_filter)
    rows = q.order_by(Reminder.scheduled_at.asc()).limit(100).all()
    return [
        {
            "id": r.id,
            "task_id": r.task_id,
            "task_title": r.task.title if r.task else "",
            "task_priority": r.task.priority if r.task else "medium",
            "task_status": r.task.status if r.task else "pending",
            "follow_up_interval_minutes": r.task.follow_up_interval_minutes if r.task else None,
            "reminder_type": r.reminder_type,
            "scheduled_at": r.scheduled_at.isoformat() + "Z",
            "status": r.status,
            "attempt_count": r.attempt_count,
            "triggered_at": r.triggered_at.isoformat() + "Z" if r.triggered_at else None,
        }
        for r in rows
    ]


@router.post("/tick")
def trigger_scheduler_tick(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    triggered = process_due_reminders(db)
    return {"triggered_count": triggered}
