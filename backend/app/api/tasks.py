from datetime import datetime, timedelta
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.time_utils import ensure_utc_naive, utc_now
from app.models.models import Category, Task, User, UserPreference
from app.schemas.schemas import (
    CategoryCreate,
    CategoryOut,
    RescheduleRequest,
    SnoozeRequest,
    TaskCreate,
    TaskOut,
    TaskUpdate,
)
from app.services.audit_service import log_activity
from app.services.scheduler_engine import (
    cancel_task_reminders,
    compute_next_recurrence,
    schedule_reminders_for_task,
    snooze_task,
)

router = APIRouter(prefix="/api", tags=["tasks"])


def serialize_task(task: Task) -> TaskOut:
    return TaskOut(
        id=task.id,
        title=task.title,
        description=task.description,
        category_id=task.category_id,
        category_slug=task.category.slug if task.category else "personal",
        category_name=task.category.name if task.category else "Personal Life",
        category_color=task.category.color if task.category else "#10b981",
        project_id=task.project_id,
        milestone_id=task.milestone_id,
        parent_task_id=task.parent_task_id,
        priority=task.priority,
        status=task.status,
        start_at=task.start_at,
        due_at=task.due_at,
        estimated_minutes=task.estimated_minutes,
        reminder_enabled=task.reminder_enabled,
        reminder_before_minutes=task.reminder_before_minutes,
        follow_up_interval_minutes=task.follow_up_interval_minutes,
        recurrence_rule=task.recurrence_rule,
        external_link=task.external_link,
        tags=task.tags or [],
        is_protected_deadline=task.is_protected_deadline,
        completed_at=task.completed_at,
        created_at=task.created_at,
        updated_at=task.updated_at,
        reminders=sorted(task.reminders, key=lambda r: r.scheduled_at),
    )


def _resolve_category_id(db: Session, user_id: str, category_id: Optional[str], category_slug: Optional[str]) -> Optional[str]:
    if category_id:
        cat = db.query(Category).filter(Category.id == category_id, Category.user_id == user_id).first()
        if cat:
            return cat.id
    if category_slug:
        cat = db.query(Category).filter(Category.slug == category_slug, Category.user_id == user_id).first()
        if cat:
            return cat.id
    default_cat = db.query(Category).filter(Category.user_id == user_id, Category.slug == "personal").first()
    return default_cat.id if default_cat else None


@router.get("/categories", response_model=List[CategoryOut])
def list_categories(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.query(Category).filter(Category.user_id == user.id).order_by(Category.created_at.asc()).all()


@router.post("/categories", response_model=CategoryOut, status_code=status.HTTP_201_CREATED)
def create_category(payload: CategoryCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    slug = payload.slug.lower().strip().replace(" ", "_")
    existing = db.query(Category).filter(Category.user_id == user.id, Category.slug == slug).first()
    if existing:
        raise HTTPException(status_code=409, detail="Category slug already exists.")
    cat = Category(
        user_id=user.id,
        slug=slug,
        name=payload.name.strip(),
        color=payload.color,
        icon=payload.icon,
        description=payload.description,
        is_system=False,
    )
    db.add(cat)
    db.commit()
    db.refresh(cat)
    return cat


@router.get("/tasks", response_model=List[TaskOut])
def list_tasks(
    category_slug: Optional[str] = None,
    status_filter: Optional[str] = Query(default=None, alias="status"),
    priority: Optional[str] = None,
    project_id: Optional[str] = None,
    search: Optional[str] = None,
    overdue_only: bool = False,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = (
        db.query(Task)
        .options(joinedload(Task.category), joinedload(Task.reminders))
        .filter(Task.user_id == user.id)
    )
    if category_slug:
        cat = db.query(Category).filter(Category.user_id == user.id, Category.slug == category_slug).first()
        if cat:
            q = q.filter(Task.category_id == cat.id)
        else:
            return []
    if status_filter:
        q = q.filter(Task.status == status_filter)
    if priority:
        q = q.filter(Task.priority == priority)
    if project_id:
        q = q.filter(Task.project_id == project_id)
    if search:
        like = f"%{search.strip()}%"
        q = q.filter((Task.title.ilike(like)) | (Task.description.ilike(like)))
    if overdue_only:
        q = q.filter(
            Task.due_at.isnot(None),
            Task.due_at < utc_now(),
            Task.status.in_(["pending", "in_progress", "missed"]),
        )

    tasks = q.order_by(Task.due_at.asc().nullslast(), Task.created_at.desc()).all()
    return [serialize_task(t) for t in tasks]


@router.post("/tasks", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
def create_task(payload: TaskCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"
    cat_id = _resolve_category_id(db, user.id, payload.category_id, payload.category_slug)

    due_utc = ensure_utc_naive(payload.due_at, tz_name) if payload.due_at else None
    start_utc = ensure_utc_naive(payload.start_at, tz_name) if payload.start_at else (
        due_utc - timedelta(minutes=payload.estimated_minutes) if due_utc else None
    )

    task = Task(
        user_id=user.id,
        category_id=cat_id,
        project_id=payload.project_id,
        milestone_id=payload.milestone_id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        priority=payload.priority,
        status="pending",
        start_at=start_utc,
        due_at=due_utc,
        estimated_minutes=payload.estimated_minutes,
        reminder_enabled=payload.reminder_enabled,
        reminder_before_minutes=payload.reminder_before_minutes,
        follow_up_interval_minutes=payload.follow_up_interval_minutes,
        recurrence_rule=payload.recurrence_rule,
        recurrence_meta=payload.recurrence_meta,
        external_link=payload.external_link.strip(),
        tags=payload.tags,
        is_protected_deadline=payload.is_protected_deadline,
    )
    db.add(task)
    db.flush()
    schedule_reminders_for_task(db, task, prefs)
    log_activity(db, user.id, "task_created", "task", task.id, {"title": task.title})
    db.commit()
    db.refresh(task)
    return serialize_task(task)


@router.get("/tasks/{task_id}", response_model=TaskOut)
def get_task(task_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task = (
        db.query(Task)
        .options(joinedload(Task.category), joinedload(Task.reminders))
        .filter(Task.id == task_id, Task.user_id == user.id)
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
    return serialize_task(task)


@router.patch("/tasks/{task_id}", response_model=TaskOut)
def update_task(task_id: str, payload: TaskUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task = (
        db.query(Task)
        .options(joinedload(Task.category), joinedload(Task.reminders))
        .filter(Task.id == task_id, Task.user_id == user.id)
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")

    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"

    data = payload.model_dump(exclude_unset=True)
    if "category_slug" in data or "category_id" in data:
        task.category_id = _resolve_category_id(db, user.id, data.pop("category_id", None), data.pop("category_slug", None))

    if "due_at" in data:
        data["due_at"] = ensure_utc_naive(data["due_at"], tz_name) if data["due_at"] else None
    if "start_at" in data:
        data["start_at"] = ensure_utc_naive(data["start_at"], tz_name) if data["start_at"] else None

    for k, v in data.items():
        setattr(task, k, v)

    if task.status == "completed":
        if not task.completed_at:
            task.completed_at = utc_now()
        cancel_task_reminders(db, task.id)
    elif task.status == "cancelled":
        cancel_task_reminders(db, task.id)
    else:
        if any(k in data for k in ("due_at", "reminder_enabled", "reminder_before_minutes", "follow_up_interval_minutes", "status")):
            schedule_reminders_for_task(db, task, prefs)

    log_activity(db, user.id, "task_updated", "task", task.id, {"fields": list(data.keys())})
    db.commit()
    db.refresh(task)
    return serialize_task(task)


@router.post("/tasks/{task_id}/complete", response_model=TaskOut)
def complete_task(task_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task = (
        db.query(Task)
        .options(joinedload(Task.category), joinedload(Task.reminders))
        .filter(Task.id == task_id, Task.user_id == user.id)
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")

    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"

    task.status = "completed"
    task.completed_at = utc_now()
    cancelled = cancel_task_reminders(db, task.id)

    # Spawn next recurring instance if configured
    if task.recurrence_rule and task.recurrence_rule != "none" and task.due_at:
        next_due = compute_next_recurrence(task.due_at, task.recurrence_rule, tz_name)
        if next_due:
            next_start = next_due - timedelta(minutes=task.estimated_minutes)
            next_task = Task(
                user_id=user.id,
                category_id=task.category_id,
                project_id=task.project_id,
                milestone_id=task.milestone_id,
                parent_task_id=task.id,
                title=task.title,
                description=task.description,
                priority=task.priority,
                status="pending",
                start_at=next_start,
                due_at=next_due,
                estimated_minutes=task.estimated_minutes,
                reminder_enabled=task.reminder_enabled,
                reminder_before_minutes=task.reminder_before_minutes,
                follow_up_interval_minutes=task.follow_up_interval_minutes,
                recurrence_rule=task.recurrence_rule,
                external_link=task.external_link,
                tags=task.tags,
            )
            db.add(next_task)
            db.flush()
            schedule_reminders_for_task(db, next_task, prefs)

    log_activity(db, user.id, "task_completed", "task", task.id, {"cancelled_reminders": cancelled})
    db.commit()
    db.refresh(task)
    return serialize_task(task)


@router.post("/tasks/{task_id}/snooze", response_model=TaskOut)
def snooze_task_endpoint(
    task_id: str,
    payload: SnoozeRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = (
        db.query(Task)
        .options(joinedload(Task.category), joinedload(Task.reminders))
        .filter(Task.id == task_id, Task.user_id == user.id)
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
    if task.status in ("completed", "cancelled"):
        raise HTTPException(status_code=400, detail="Cannot snooze a completed or cancelled task.")

    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    rem = snooze_task(db, task, payload.minutes, prefs)
    log_activity(db, user.id, "task_snoozed", "task", task.id, {"minutes": payload.minutes, "reminder_id": rem.id})
    db.commit()
    db.refresh(task)
    return serialize_task(task)


@router.post("/tasks/{task_id}/reschedule", response_model=TaskOut)
def reschedule_task_endpoint(
    task_id: str,
    payload: RescheduleRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = (
        db.query(Task)
        .options(joinedload(Task.category), joinedload(Task.reminders))
        .filter(Task.id == task_id, Task.user_id == user.id)
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")

    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"

    new_due = ensure_utc_naive(payload.new_due_at, tz_name)
    new_start = ensure_utc_naive(payload.new_start_at, tz_name) if payload.new_start_at else (
        new_due - timedelta(minutes=task.estimated_minutes)
    )
    task.due_at = new_due
    task.start_at = new_start
    if task.status == "missed":
        task.status = "pending"

    schedule_reminders_for_task(db, task, prefs)
    log_activity(db, user.id, "task_rescheduled", "task", task.id, {"new_due_at": new_due.isoformat(), "reason": payload.reason})
    db.commit()
    db.refresh(task)
    return serialize_task(task)


@router.delete("/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(task_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    task = db.query(Task).filter(Task.id == task_id, Task.user_id == user.id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
    log_activity(db, user.id, "task_deleted", "task", task.id, {"title": task.title})
    db.delete(task)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/calendar/ics")
def export_calendar_ics(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    tasks = (
        db.query(Task)
        .filter(Task.user_id == user.id, Task.due_at.isnot(None), Task.status != "cancelled")
        .order_by(Task.due_at.asc())
        .all()
    )
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//My Life OS//Personal Executive Assistant//EN",
        "CALSCALE:GREGORIAN",
    ]
    for t in tasks:
        dt_end = t.due_at
        dt_start = t.start_at or (dt_end - timedelta(minutes=t.estimated_minutes))
        summary = t.title.replace(",", "\\,")
        desc = (t.description or "").replace("\n", " ")
        lines.extend([
            "BEGIN:VEVENT",
            f"UID:{t.id}@mylifeos.local",
            f"DTSTAMP:{utc_now().strftime('%Y%m%dT%H%M%SZ')}",
            f"DTSTART:{dt_start.strftime('%Y%m%dT%H%M%SZ')}",
            f"DTEND:{dt_end.strftime('%Y%m%dT%H%M%SZ')}",
            f"SUMMARY:{summary}",
            f"DESCRIPTION:{desc}",
            f"STATUS:{'COMPLETED' if t.status == 'completed' else 'CONFIRMED'}",
            "END:VEVENT",
        ])
    lines.append("END:VCALENDAR")
    return Response(
        content="\r\n".join(lines),
        media_type="text/calendar",
        headers={"Content-Disposition": 'attachment; filename="my-life-os.ics"'},
    )
