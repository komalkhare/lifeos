import calendar
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional
from apscheduler.schedulers.background import BackgroundScheduler
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.time_utils import (
    ensure_utc_naive,
    get_zoneinfo,
    is_in_quiet_hours,
    local_day_bounds_utc,
    parse_hhmm,
    to_local,
    utc_now,
)
from app.models.models import Notification, Reminder, Task, User, UserPreference
from app.services.notification_service import create_and_dispatch_notification

logger = logging.getLogger(__name__)

_scheduler: Optional[BackgroundScheduler] = None


def _next_quiet_end_utc(now_utc: datetime, quiet_start: str, quiet_end: str, tz_name: str) -> datetime:
    """Compute the UTC timestamp when the current quiet-hours window ends."""
    tz = get_zoneinfo(tz_name)
    local_now_dt = to_local(now_utc, tz_name)
    eh, em = parse_hhmm(quiet_end)
    candidate_local = local_now_dt.replace(hour=eh, minute=em, second=0, microsecond=0)
    if candidate_local <= local_now_dt:
        candidate_local += timedelta(days=1)
    return candidate_local.astimezone(timezone.utc).replace(tzinfo=None)


def cancel_task_reminders(db: Session, task_id: str) -> int:
    now = utc_now()
    rows = (
        db.query(Reminder)
        .filter(
            Reminder.task_id == task_id,
            Reminder.status.in_(["pending", "snoozed"]),
        )
        .all()
    )
    for r in rows:
        r.status = "cancelled"
        r.cancelled_at = now
    return len(rows)


def _add_reminder_if_absent(
    db: Session,
    user_id: str,
    task_id: str,
    reminder_type: str,
    scheduled_at: datetime,
    dedupe_suffix: str = "",
) -> Optional[Reminder]:
    sched_utc = ensure_utc_naive(scheduled_at)
    epoch = int(sched_utc.timestamp())
    dedupe_key = f"{task_id}:{reminder_type}:{epoch}{dedupe_suffix}"
    existing = db.query(Reminder).filter(Reminder.dedupe_key == dedupe_key).first()
    if existing:
        if existing.status == "cancelled":
            existing.status = "pending"
            existing.cancelled_at = None
        return existing

    rem = Reminder(
        user_id=user_id,
        task_id=task_id,
        reminder_type=reminder_type,
        scheduled_at=sched_utc,
        status="pending",
        dedupe_key=dedupe_key,
    )
    db.add(rem)
    return rem


def schedule_reminders_for_task(db: Session, task: Task, prefs: Optional[UserPreference] = None) -> None:
    """Cancel stale pending reminders for task and schedule fresh before_due and due reminders."""
    cancel_task_reminders(db, task.id)

    if task.status in ("completed", "cancelled") or not task.reminder_enabled or not task.due_at:
        return

    now = utc_now()
    due_utc = ensure_utc_naive(task.due_at)

    # 1. Before-due reminder
    before_mins = task.reminder_before_minutes or 0
    if before_mins > 0:
        before_at = due_utc - timedelta(minutes=before_mins)
        if before_at > now - timedelta(minutes=1) and before_at < due_utc:
            _add_reminder_if_absent(db, task.user_id, task.id, "before_due", before_at)

    # 2. Due reminder (schedule even if slightly past due when newly created/updated so user gets alerted once,
    # unless it's already way in the past > 24h without follow-up)
    if due_utc >= now - timedelta(hours=24) or task.follow_up_interval_minutes:
        target_due = due_utc if due_utc >= now - timedelta(minutes=2) else now
        _add_reminder_if_absent(db, task.user_id, task.id, "due", target_due)


def snooze_task(db: Session, task: Task, minutes: int, prefs: Optional[UserPreference] = None) -> Reminder:
    now = utc_now()
    # Cancel pending follow-up or snooze reminders, keep future due if task isn't due yet unless snoozed past it
    rows = (
        db.query(Reminder)
        .filter(Reminder.task_id == task.id, Reminder.status == "pending")
        .all()
    )
    snooze_until = now + timedelta(minutes=minutes)
    for r in rows:
        if r.scheduled_at <= snooze_until:
            r.status = "snoozed"
            r.snoozed_until = snooze_until

    rem = _add_reminder_if_absent(
        db,
        task.user_id,
        task.id,
        "snooze",
        snooze_until,
        dedupe_suffix=f":{int(now.timestamp())}",
    )
    return rem


def compute_next_recurrence(due_at: Optional[datetime], rule: str, tz_name: str = "Asia/Kolkata") -> Optional[datetime]:
    if not due_at or not rule or rule == "none":
        return None
    local_due = to_local(due_at, tz_name)
    if rule == "daily":
        next_local = local_due + timedelta(days=1)
    elif rule == "weekdays":
        next_local = local_due + timedelta(days=1)
        while next_local.weekday() >= 5:  # Sat=5, Sun=6
            next_local += timedelta(days=1)
    elif rule == "weekly":
        next_local = local_due + timedelta(days=7)
    elif rule == "monthly":
        year = local_due.year + (1 if local_due.month == 12 else 0)
        month = 1 if local_due.month == 12 else local_due.month + 1
        last_day = calendar.monthrange(year, month)[1]
        day = min(local_due.day, last_day)
        next_local = local_due.replace(year=year, month=month, day=day)
    else:
        return None
    return next_local.astimezone(timezone.utc).replace(tzinfo=None)


def process_due_reminders(db: Session, now_override: Optional[datetime] = None) -> int:
    """Process all due pending reminders, respecting completion state and quiet hours."""
    now = now_override or utc_now()
    due_reminders = (
        db.query(Reminder)
        .filter(Reminder.status == "pending", Reminder.scheduled_at <= now)
        .order_by(Reminder.scheduled_at.asc())
        .all()
    )
    triggered_count = 0

    # Cache preferences per user
    prefs_cache: dict[str, Optional[UserPreference]] = {}

    for rem in due_reminders:
        task = db.query(Task).filter(Task.id == rem.task_id).first()
        if not task or task.status in ("completed", "cancelled") or not task.reminder_enabled:
            rem.status = "cancelled"
            rem.cancelled_at = now
            continue

        if task.user_id not in prefs_cache:
            prefs_cache[task.user_id] = (
                db.query(UserPreference).filter(UserPreference.user_id == task.user_id).first()
            )
        prefs = prefs_cache[task.user_id]
        tz_name = prefs.timezone if prefs else "Asia/Kolkata"
        in_quiet = bool(
            prefs and is_in_quiet_hours(now, prefs.quiet_hours_start, prefs.quiet_hours_end, tz_name)
        )

        # Never send repeated notifications during quiet hours; also defer non-urgent reminders until quiet hours end
        if in_quiet and (rem.reminder_type == "follow_up" or task.priority != "urgent"):
            rem.status = "skipped_quiet"
            if task.follow_up_interval_minutes or rem.reminder_type in ("due", "before_due", "snooze"):
                wake_utc = _next_quiet_end_utc(now, prefs.quiet_hours_start, prefs.quiet_hours_end, tz_name)
                _add_reminder_if_absent(db, task.user_id, task.id, "follow_up", wake_utc)
            continue

        # Build notification message
        local_due = to_local(task.due_at, tz_name) if task.due_at else None
        due_str = local_due.strftime("%I:%M %p") if local_due else ""
        if rem.reminder_type == "before_due":
            title = f"Upcoming: {task.title}"
            body = f"Due at {due_str}. Tap to start or snooze."
            ntype = "reminder"
        elif rem.reminder_type == "follow_up":
            title = f"Follow-up: {task.title}"
            body = f"Still pending (due {due_str}). Complete it or reschedule."
            ntype = "overdue"
        elif rem.reminder_type == "snooze":
            title = f"Snoozed Reminder: {task.title}"
            body = f"Your snoozed task is ready (due {due_str})."
            ntype = "reminder"
        else:
            is_overdue = bool(task.due_at and now > ensure_utc_naive(task.due_at) + timedelta(minutes=2))
            title = f"{'Overdue' if is_overdue else 'Task Due'}: {task.title}"
            body = f"Scheduled for {due_str}." if due_str else "Task reminder triggered."
            ntype = "overdue" if is_overdue else "reminder"

        create_and_dispatch_notification(
            db,
            user_id=task.user_id,
            title=title,
            body=body,
            notification_type=ntype,
            priority=task.priority,
            task_id=task.id,
            reminder_id=rem.id,
            payload={"reminder_type": rem.reminder_type, "follow_up_interval": task.follow_up_interval_minutes},
        )

        rem.status = "triggered"
        rem.triggered_at = now
        rem.attempt_count += 1
        triggered_count += 1

        # Mark overdue tasks as missed? Keep status pending unless user/system marks missed,
        # and schedule next follow-up if follow_up_interval_minutes is set!
        if task.follow_up_interval_minutes and rem.reminder_type in ("due", "follow_up", "snooze"):
            next_at = now + timedelta(minutes=task.follow_up_interval_minutes)
            if prefs and is_in_quiet_hours(next_at, prefs.quiet_hours_start, prefs.quiet_hours_end, tz_name):
                next_at = _next_quiet_end_utc(next_at, prefs.quiet_hours_start, prefs.quiet_hours_end, tz_name)
            _add_reminder_if_absent(db, task.user_id, task.id, "follow_up", next_at)

    db.commit()
    return triggered_count


def process_daily_reports(db: Session, now_override: Optional[datetime] = None) -> int:
    """Automatically emit morning and evening reports once per local day when configured time is reached."""
    from app.services.report_service import generate_evening_report, generate_morning_report

    now = now_override or utc_now()
    users = db.query(User).filter(User.is_active.is_(True)).all()
    emitted = 0

    for user in users:
        prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
        tz_name = prefs.timezone if prefs else "Asia/Kolkata"
        local_dt = to_local(now, tz_name)
        day_start_utc, day_end_utc = local_day_bounds_utc(local_dt.date(), tz_name)
        cur_minutes = local_dt.hour * 60 + local_dt.minute

        morning_hhmm = prefs.morning_report_time if prefs else "08:00"
        evening_hhmm = prefs.evening_report_time if prefs else "21:00"

        try:
            mh, mm = parse_hhmm(morning_hhmm)
            eh, em = parse_hhmm(evening_hhmm)
        except Exception:
            mh, mm, eh, em = 8, 0, 21, 0

        if cur_minutes >= mh * 60 + mm:
            already = (
                db.query(Notification)
                .filter(
                    Notification.user_id == user.id,
                    Notification.notification_type == "morning_report",
                    Notification.created_at >= day_start_utc,
                    Notification.created_at < day_end_utc,
                )
                .first()
            )
            if not already:
                rep = generate_morning_report(db, user)
                create_and_dispatch_notification(
                    db,
                    user_id=user.id,
                    title="Good Morning — Today's Life OS Brief",
                    body=rep["summary_text"],
                    notification_type="morning_report",
                    priority="medium",
                    payload={"report_date": local_dt.date().isoformat()},
                    created_at=now,
                )
                emitted += 1

        if cur_minutes >= eh * 60 + em:
            already = (
                db.query(Notification)
                .filter(
                    Notification.user_id == user.id,
                    Notification.notification_type == "evening_report",
                    Notification.created_at >= day_start_utc,
                    Notification.created_at < day_end_utc,
                )
                .first()
            )
            if not already:
                rep = generate_evening_report(db, user)
                create_and_dispatch_notification(
                    db,
                    user_id=user.id,
                    title="Evening Productivity Report",
                    body=rep["summary_text"],
                    notification_type="evening_report",
                    priority="medium",
                    payload={"report_date": local_dt.date().isoformat()},
                    created_at=now,
                )
                emitted += 1

    db.commit()
    return emitted


def _scheduler_tick() -> None:
    db = SessionLocal()
    try:
        process_due_reminders(db)
        process_daily_reports(db)
    except Exception as exc:
        logger.exception("Scheduler tick error: %s", exc)
    finally:
        db.close()


def start_scheduler() -> None:
    global _scheduler
    settings = get_settings()
    if settings.DISABLE_SCHEDULER:
        return
    if _scheduler and _scheduler.running:
        return
    _scheduler = BackgroundScheduler(timezone="UTC")
    _scheduler.add_job(
        _scheduler_tick,
        "interval",
        seconds=max(5, settings.REMINDER_POLL_SECONDS),
        id="lifeos_reminder_tick",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    _scheduler.start()
    logger.info("Background reminder scheduler started (interval=%ss)", settings.REMINDER_POLL_SECONDS)


def stop_scheduler() -> None:
    global _scheduler
    if _scheduler and _scheduler.running:
        _scheduler.shutdown(wait=False)
        _scheduler = None
