from datetime import date, datetime, timedelta
from typing import Any, Dict, List
from sqlalchemy.orm import Session

from app.core.time_utils import get_zoneinfo, local_day_bounds_utc, to_local, utc_now
from app.models.models import Category, Habit, HabitLog, JobApplication, Project, Task, User, UserPreference


def _task_brief(task: Task, tz_name: str) -> Dict[str, Any]:
    local_due = to_local(task.due_at, tz_name) if task.due_at else None
    return {
        "id": task.id,
        "title": task.title,
        "priority": task.priority,
        "status": task.status,
        "category_slug": task.category.slug if task.category else "personal",
        "due_at_local": local_due.strftime("%Y-%m-%d %I:%M %p") if local_due else None,
        "estimated_minutes": task.estimated_minutes,
        "is_protected_deadline": task.is_protected_deadline,
    }


def generate_morning_report(db: Session, user: User, target_date: date | None = None) -> Dict[str, Any]:
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"
    tz = get_zoneinfo(tz_name)
    d = target_date or datetime.now(tz).date()
    day_start_utc, day_end_utc = local_day_bounds_utc(d, tz_name)
    now = utc_now()

    all_tasks = db.query(Task).filter(Task.user_id == user.id).all()
    today_tasks = [
        t for t in all_tasks
        if t.due_at and day_start_utc <= t.due_at < day_end_utc and t.status != "cancelled"
    ]
    today_tasks.sort(key=lambda t: t.due_at or datetime.max)

    overdue_tasks = [
        t for t in all_tasks
        if t.due_at and t.due_at < day_start_utc and t.status in ("pending", "in_progress", "missed")
    ]
    upcoming_deadlines = [
        t for t in all_tasks
        if t.due_at and day_end_utc <= t.due_at <= day_end_utc + timedelta(days=3)
        and t.status in ("pending", "in_progress")
        and (t.priority in ("high", "urgent") or t.is_protected_deadline)
    ]

    learning_goals = [t for t in today_tasks if t.category and t.category.slug == "learning"]
    office_tasks = [t for t in today_tasks if t.category and t.category.slug == "office"]
    personal_routines = [t for t in today_tasks if t.category and t.category.slug == "personal"]
    meetings = [
        t for t in office_tasks
        if any(k in t.title.lower() for k in ("meeting", "standup", "sync", "call", "1:1"))
    ]
    important_tasks = [t for t in today_tasks if t.priority in ("high", "urgent") or t.is_protected_deadline]

    habits = db.query(Habit).filter(Habit.user_id == user.id, Habit.is_active.is_(True)).all()

    summary_text = (
        f"You have {len(today_tasks)} tasks today ({len(important_tasks)} high priority), "
        f"{len(overdue_tasks)} overdue items, {len(learning_goals)} learning goals, "
        f"and {len(habits)} active habits."
    )

    return {
        "report_type": "morning",
        "date": d.isoformat(),
        "timezone": tz_name,
        "summary_text": summary_text,
        "today_schedule": [_task_brief(t, tz_name) for t in today_tasks],
        "important_tasks": [_task_brief(t, tz_name) for t in important_tasks],
        "learning_goals": [_task_brief(t, tz_name) for t in learning_goals],
        "office_responsibilities": [_task_brief(t, tz_name) for t in office_tasks],
        "meetings": [_task_brief(t, tz_name) for t in meetings],
        "personal_routines": [_task_brief(t, tz_name) for t in personal_routines],
        "overdue_tasks": [_task_brief(t, tz_name) for t in overdue_tasks],
        "upcoming_deadlines": [_task_brief(t, tz_name) for t in upcoming_deadlines],
        "active_habits_count": len(habits),
    }


def generate_evening_report(db: Session, user: User, target_date: date | None = None) -> Dict[str, Any]:
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"
    tz = get_zoneinfo(tz_name)
    d = target_date or datetime.now(tz).date()
    day_start_utc, day_end_utc = local_day_bounds_utc(d, tz_name)
    now = utc_now()

    all_tasks = db.query(Task).filter(Task.user_id == user.id).all()
    completed_today = [
        t for t in all_tasks
        if t.status == "completed" and t.completed_at and day_start_utc <= t.completed_at < day_end_utc
    ]
    pending_today = [
        t for t in all_tasks
        if t.due_at and day_start_utc <= t.due_at < day_end_utc and t.status in ("pending", "in_progress")
    ]
    overdue_tasks = [
        t for t in all_tasks
        if t.due_at and t.due_at < now and t.status in ("pending", "in_progress", "missed")
    ]

    habits = db.query(Habit).filter(Habit.user_id == user.id, Habit.is_active.is_(True)).all()
    today_logs = {
        hl.habit_id: hl
        for hl in db.query(HabitLog).filter(HabitLog.user_id == user.id, HabitLog.log_date == d).all()
    }
    missed_habits = []
    completed_habits = []
    for h in habits:
        log = today_logs.get(h.id)
        if log and log.status == "completed":
            completed_habits.append({"id": h.id, "title": h.title, "streak": h.current_streak})
        else:
            missed_habits.append({"id": h.id, "title": h.title, "preferred_time": h.preferred_time})

    total_today = len(completed_today) + len(pending_today)
    completion_rate = round((len(completed_today) / total_today) * 100, 1) if total_today > 0 else 100.0

    suggestions: List[str] = []
    if overdue_tasks:
        suggestions.append(
            f"Reschedule {len(overdue_tasks)} unfinished/overdue task(s) into tomorrow's open slots."
        )
    if missed_habits:
        suggestions.append(
            f"Restart missed habits early tomorrow: {', '.join(h['title'] for h in missed_habits[:3])}."
        )
    if not suggestions:
        suggestions.append("Great execution today! Protect tomorrow morning for deep focus work.")

    summary_text = (
        f"Completed {len(completed_today)} tasks today ({completion_rate}% of today's plan). "
        f"{len(pending_today)} pending today, {len(overdue_tasks)} overdue, {len(missed_habits)} habits missed."
    )

    return {
        "report_type": "evening",
        "date": d.isoformat(),
        "timezone": tz_name,
        "summary_text": summary_text,
        "completion_rate": completion_rate,
        "completed_tasks": [_task_brief(t, tz_name) for t in completed_today],
        "pending_tasks": [_task_brief(t, tz_name) for t in pending_today],
        "overdue_tasks": [_task_brief(t, tz_name) for t in overdue_tasks],
        "completed_habits": completed_habits,
        "missed_habits": missed_habits,
        "suggestions_for_tomorrow": suggestions,
    }


def generate_weekly_report(db: Session, user: User) -> Dict[str, Any]:
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"
    tz = get_zoneinfo(tz_name)
    today_d = datetime.now(tz).date()

    all_tasks = db.query(Task).filter(Task.user_id == user.id).all()
    categories = {c.id: c for c in db.query(Category).filter(Category.user_id == user.id).all()}

    daily_stats = []
    total_completed = 0
    total_scheduled = 0

    for offset in range(6, -1, -1):
        d = today_d - timedelta(days=offset)
        s_utc, e_utc = local_day_bounds_utc(d, tz_name)
        completed = sum(
            1 for t in all_tasks
            if t.status == "completed" and t.completed_at and s_utc <= t.completed_at < e_utc
        )
        scheduled = sum(
            1 for t in all_tasks
            if t.due_at and s_utc <= t.due_at < e_utc and t.status != "cancelled"
        )
        habit_done = (
            db.query(HabitLog)
            .filter(HabitLog.user_id == user.id, HabitLog.log_date == d, HabitLog.status == "completed")
            .count()
        )
        total_completed += completed
        total_scheduled += scheduled
        daily_stats.append({
            "date": d.isoformat(),
            "day": d.strftime("%a"),
            "completed": completed,
            "scheduled": scheduled,
            "habits_completed": habit_done,
        })

    by_category: Dict[str, Dict[str, int]] = {}
    for t in all_tasks:
        slug = categories[t.category_id].slug if t.category_id in categories else "personal"
        bucket = by_category.setdefault(slug, {"total": 0, "completed": 0, "pending": 0})
        bucket["total"] += 1
        if t.status == "completed":
            bucket["completed"] += 1
        elif t.status in ("pending", "in_progress", "missed"):
            bucket["pending"] += 1

    projects = db.query(Project).filter(Project.user_id == user.id).all()
    jobs_count = db.query(JobApplication).filter(JobApplication.user_id == user.id).count()

    return {
        "days": daily_stats,
        "total_completed_week": total_completed,
        "total_scheduled_week": total_scheduled,
        "by_category": by_category,
        "active_projects_count": sum(1 for p in projects if p.status == "active"),
        "job_applications_count": jobs_count,
    }
