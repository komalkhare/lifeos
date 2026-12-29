from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy.orm import Session

from app.core.time_utils import ensure_utc_naive, get_zoneinfo, local_day_bounds_utc, parse_hhmm, to_local, utc_now
from app.models.models import Task, User, UserPreference

PRIORITY_WEIGHT = {"urgent": 4, "high": 3, "medium": 2, "low": 1}


def _task_interval(task: Task) -> Tuple[Optional[datetime], Optional[datetime]]:
    if not task.due_at:
        return None, None
    end = ensure_utc_naive(task.due_at)
    start = ensure_utc_naive(task.start_at) if task.start_at else end - timedelta(minutes=task.estimated_minutes or 30)
    if start >= end:
        start = end - timedelta(minutes=max(15, task.estimated_minutes or 30))
    return start, end


def detect_overlaps(tasks: List[Task]) -> List[Dict[str, Any]]:
    intervals = []
    for t in tasks:
        if t.status in ("completed", "cancelled"):
            continue
        s, e = _task_interval(t)
        if s and e:
            intervals.append((s, e, t))
    intervals.sort(key=lambda x: x[0])

    conflicts = []
    for i in range(len(intervals)):
        s1, e1, t1 = intervals[i]
        for j in range(i + 1, len(intervals)):
            s2, e2, t2 = intervals[j]
            if s2 < e1:
                conflicts.append({
                    "task_a_id": t1.id,
                    "task_a_title": t1.title,
                    "task_b_id": t2.id,
                    "task_b_title": t2.title,
                    "overlap_minutes": int((min(e1, e2) - s2).total_seconds() // 60),
                })
            else:
                break
    return conflicts


def find_available_slots(
    db: Session,
    user: User,
    target_date: Optional[date] = None,
    min_minutes: int = 30,
) -> List[Dict[str, Any]]:
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"
    tz = get_zoneinfo(tz_name)
    d = target_date or datetime.now(tz).date()

    # Use waking window from quiet_hours_end to quiet_hours_start (default 07:00 - 23:00)
    try:
        sh, sm = parse_hhmm(prefs.quiet_hours_end if prefs else "07:00")
        eh, em = parse_hhmm(prefs.quiet_hours_start if prefs else "23:00")
    except Exception:
        sh, sm, eh, em = 7, 0, 23, 0

    win_start_local = datetime.combine(d, time(sh, sm), tzinfo=tz)
    win_end_local = datetime.combine(d, time(eh, em), tzinfo=tz)
    if win_end_local <= win_start_local:
        win_end_local = datetime.combine(d, time(23, 0), tzinfo=tz)

    now_local = datetime.now(tz)
    if d == now_local.date() and now_local > win_start_local:
        # Round up to next 15-minute mark
        extra = 15 - (now_local.minute % 15)
        win_start_local = (now_local + timedelta(minutes=extra)).replace(second=0, microsecond=0)

    win_start_utc = win_start_local.astimezone(timezone.utc).replace(tzinfo=None)
    win_end_utc = win_end_local.astimezone(timezone.utc).replace(tzinfo=None)
    if win_start_utc >= win_end_utc:
        return []

    day_start_utc, day_end_utc = local_day_bounds_utc(d, tz_name)
    tasks = (
        db.query(Task)
        .filter(
            Task.user_id == user.id,
            Task.status.in_(["pending", "in_progress"]),
            Task.due_at.isnot(None),
            Task.due_at >= day_start_utc,
            Task.due_at < day_end_utc,
        )
        .all()
    )

    busy: List[Tuple[datetime, datetime]] = []
    for t in tasks:
        s, e = _task_interval(t)
        if s and e:
            busy.append((max(s, win_start_utc), min(e, win_end_utc)))
    busy = [(s, e) for s, e in busy if s < e]
    busy.sort(key=lambda x: x[0])

    # Merge busy intervals
    merged: List[Tuple[datetime, datetime]] = []
    for s, e in busy:
        if not merged or s > merged[-1][1]:
            merged.append((s, e))
        else:
            merged[-1] = (merged[-1][0], max(merged[-1][1], e))

    slots: List[Dict[str, Any]] = []
    cursor = win_start_utc
    for bs, be in merged:
        if (bs - cursor).total_seconds() >= min_minutes * 60:
            slots.append({
                "start_at_utc": cursor.isoformat() + "Z",
                "end_at_utc": bs.isoformat() + "Z",
                "start_local": to_local(cursor, tz_name).strftime("%I:%M %p"),
                "end_local": to_local(bs, tz_name).strftime("%I:%M %p"),
                "duration_minutes": int((bs - cursor).total_seconds() // 60),
            })
        cursor = max(cursor, be)

    if (win_end_utc - cursor).total_seconds() >= min_minutes * 60:
        slots.append({
            "start_at_utc": cursor.isoformat() + "Z",
            "end_at_utc": win_end_utc.isoformat() + "Z",
            "start_local": to_local(cursor, tz_name).strftime("%I:%M %p"),
            "end_local": to_local(win_end_utc, tz_name).strftime("%I:%M %p"),
            "duration_minutes": int((win_end_utc - cursor).total_seconds() // 60),
        })

    return slots


def suggest_next_task(db: Session, user: User) -> Optional[Dict[str, Any]]:
    now = utc_now()
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"

    candidates = (
        db.query(Task)
        .filter(Task.user_id == user.id, Task.status.in_(["pending", "in_progress"]))
        .all()
    )
    if not candidates:
        return None

    def score(t: Task) -> Tuple[int, float, int]:
        prio = PRIORITY_WEIGHT.get(t.priority, 2)
        if t.due_at:
            diff_hours = (ensure_utc_naive(t.due_at) - now).total_seconds() / 3600.0
            overdue_bonus = 10 if diff_hours < 0 else (5 if diff_hours <= 3 else 0)
            return (-(prio * 3 + overdue_bonus + (2 if t.is_protected_deadline else 0)), diff_hours, t.estimated_minutes)
        return (-prio, 99999.0, t.estimated_minutes)

    candidates.sort(key=score)
    best = candidates[0]
    local_due = to_local(best.due_at, tz_name).strftime("%b %d, %I:%M %p") if best.due_at else "No deadline"
    reason = (
        f"Highest combined urgency ({best.priority} priority"
        + (", overdue" if best.due_at and ensure_utc_naive(best.due_at) < now else f", due {local_due}")
        + f", ~{best.estimated_minutes} min)."
    )
    return {
        "task_id": best.id,
        "title": best.title,
        "priority": best.priority,
        "due_local": local_due,
        "estimated_minutes": best.estimated_minutes,
        "reason": reason,
    }


def build_daily_plan(db: Session, user: User, target_date: Optional[date] = None) -> Dict[str, Any]:
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"
    tz = get_zoneinfo(tz_name)
    d = target_date or datetime.now(tz).date()
    day_start_utc, day_end_utc = local_day_bounds_utc(d, tz_name)
    now = utc_now()

    all_pending = (
        db.query(Task)
        .filter(Task.user_id == user.id, Task.status.in_(["pending", "in_progress", "missed"]))
        .all()
    )
    today_tasks = [
        t for t in all_pending
        if t.due_at and day_start_utc <= t.due_at < day_end_utc
    ]
    today_tasks.sort(key=lambda t: t.due_at or datetime.max)

    unscheduled_or_overdue = [
        t for t in all_pending
        if (t.due_at is None) or (t.due_at < now)
    ]
    unscheduled_or_overdue.sort(
        key=lambda t: (-PRIORITY_WEIGHT.get(t.priority, 2), t.due_at or datetime.max)
    )

    conflicts = detect_overlaps(today_tasks)
    slots = find_available_slots(db, user, target_date=d, min_minutes=15)

    # Propose slot placements for unscheduled/overdue tasks WITHOUT silently mutating protected deadlines
    proposed_reschedules: List[Dict[str, Any]] = []
    remaining_slots = [dict(s) for s in slots]
    for task in unscheduled_or_overdue:
        dur = max(15, task.estimated_minutes or 30)
        for slot in remaining_slots:
            if slot["duration_minutes"] >= dur:
                s_utc = datetime.fromisoformat(slot["start_at_utc"].replace("Z", ""))
                e_utc = s_utc + timedelta(minutes=dur)
                proposed_reschedules.append({
                    "task_id": task.id,
                    "title": task.title,
                    "priority": task.priority,
                    "is_protected_deadline": task.is_protected_deadline,
                    "requires_confirmation": bool(task.is_protected_deadline or (task.due_at and task.priority in ("high", "urgent"))),
                    "current_due_utc": task.due_at.isoformat() + "Z" if task.due_at else None,
                    "proposed_start_utc": s_utc.isoformat() + "Z",
                    "proposed_due_utc": e_utc.isoformat() + "Z",
                    "proposed_window_local": f"{to_local(s_utc, tz_name).strftime('%I:%M %p')} - {to_local(e_utc, tz_name).strftime('%I:%M %p')}",
                })
                # Shrink slot
                slot["start_at_utc"] = (e_utc + timedelta(minutes=5)).isoformat() + "Z"
                end_slot_utc = datetime.fromisoformat(slot["end_at_utc"].replace("Z", ""))
                slot["duration_minutes"] = max(0, int((end_slot_utc - (e_utc + timedelta(minutes=5))).total_seconds() // 60))
                break

    next_up = suggest_next_task(db, user)
    return {
        "date": d.isoformat(),
        "timezone": tz_name,
        "scheduled_tasks": [
            {
                "id": t.id,
                "title": t.title,
                "priority": t.priority,
                "status": t.status,
                "category_slug": t.category.slug if t.category else "personal",
                "start_local": to_local(_task_interval(t)[0], tz_name).strftime("%I:%M %p") if _task_interval(t)[0] else None,
                "due_local": to_local(t.due_at, tz_name).strftime("%I:%M %p") if t.due_at else None,
                "estimated_minutes": t.estimated_minutes,
                "is_protected_deadline": t.is_protected_deadline,
            }
            for t in today_tasks
        ],
        "conflicts": conflicts,
        "available_slots": slots,
        "proposed_reschedules": proposed_reschedules,
        "next_recommended": next_up,
        "overdue_count": sum(1 for t in all_pending if t.due_at and t.due_at < now),
    }
