from datetime import datetime, timedelta, timezone
from app.core.time_utils import utc_now
from app.models.models import Notification, Reminder, Task, UserPreference
from app.services.scheduler_engine import process_due_reminders


def test_task_creation_and_reminder_lifecycle(client, db_session):
    # Create task due 2 hours from now with 15m before reminder and 30m follow-up
    due_utc = (utc_now() + timedelta(hours=2)).replace(microsecond=0)
    resp = client.post(
        "/api/tasks",
        json={
            "title": "Complete Python Chapter 4",
            "category_slug": "learning",
            "priority": "high",
            "due_at": due_utc.isoformat() + "Z",
            "reminder_enabled": True,
            "reminder_before_minutes": 15,
            "follow_up_interval_minutes": 30,
        },
    )
    assert resp.status_code == 201
    task = resp.json()
    task_id = task["id"]
    assert task["category_slug"] == "learning"
    assert len(task["reminders"]) == 2  # before_due and due

    # Reschedule task -> cancels old reminders and creates new ones
    new_due = due_utc + timedelta(hours=3)
    res_resp = client.post(
        f"/api/tasks/{task_id}/reschedule",
        json={"new_due_at": new_due.isoformat() + "Z", "reason": "Need more time"},
    )
    assert res_resp.status_code == 200
    rems = res_resp.json()["reminders"]
    cancelled = [r for r in rems if r["status"] == "cancelled"]
    pending = [r for r in rems if r["status"] == "pending"]
    assert len(cancelled) >= 2
    assert len(pending) == 2

    # Snooze task -> creates snooze reminder
    sn_resp = client.post(f"/api/tasks/{task_id}/snooze", json={"minutes": 15})
    assert sn_resp.status_code == 200
    assert any(r["reminder_type"] == "snooze" and r["status"] == "pending" for r in sn_resp.json()["reminders"])

    # Complete task -> cancels ALL pending/snoozed reminders
    comp_resp = client.post(f"/api/tasks/{task_id}/complete")
    assert comp_resp.status_code == 200
    comp_data = comp_resp.json()
    assert comp_data["status"] == "completed"
    still_pending = [r for r in comp_data["reminders"] if r["status"] in ("pending", "snoozed")]
    assert len(still_pending) == 0


def test_repeated_followups_and_stop_on_complete(client, db_session):
    # Ensure quiet hours won't block this test window by setting quiet hours to a 1-minute window far from test time
    client.patch("/api/settings/preferences", json={"quiet_hours_start": "03:00", "quiet_hours_end": "03:01"})

    # Create task due right now with 30m follow-up
    t0 = datetime(2026, 6, 1, 14, 0, 0)  # 19:30 IST (outside 03:00-03:01)
    r_task = client.post(
        "/api/tasks",
        json={
            "title": "Submit sprint report",
            "category_slug": "office",
            "priority": "high",
            "due_at": (utc_now() - timedelta(minutes=1)).isoformat() + "Z",
            "reminder_enabled": True,
            "reminder_before_minutes": 0,
            "follow_up_interval_minutes": 30,
        },
    )
    assert r_task.status_code == 201
    task_id = r_task.json()["id"]

    # Force the pending due reminder to t0 and process at t0
    rem = db_session.query(Reminder).filter(Reminder.task_id == task_id, Reminder.status == "pending").first()
    rem.scheduled_at = t0
    db_session.commit()

    count1 = process_due_reminders(db_session, now_override=t0 + timedelta(seconds=10))
    assert count1 == 1

    # Running again immediately must NOT create duplicate notification
    count_dup = process_due_reminders(db_session, now_override=t0 + timedelta(seconds=15))
    assert count_dup == 0

    # A follow-up reminder must be scheduled ~30 minutes later
    follow_up = (
        db_session.query(Reminder)
        .filter(Reminder.task_id == task_id, Reminder.reminder_type == "follow_up", Reminder.status == "pending")
        .first()
    )
    assert follow_up is not None

    # Advance 30 minutes -> follow-up triggers!
    count2 = process_due_reminders(db_session, now_override=t0 + timedelta(minutes=31))
    assert count2 == 1

    notifs = db_session.query(Notification).filter(Notification.task_id == task_id).all()
    assert len(notifs) == 2

    # Now complete task -> verify no more reminders fire even 60m later
    client.post(f"/api/tasks/{task_id}/complete")
    count3 = process_due_reminders(db_session, now_override=t0 + timedelta(minutes=90))
    assert count3 == 0


def test_quiet_hours_suppresses_repeated_followups(client, db_session):
    # Set quiet hours 23:00 - 07:00 IST
    client.patch("/api/settings/preferences", json={"quiet_hours_start": "23:00", "quiet_hours_end": "07:00", "timezone": "Asia/Kolkata"})

    r_task = client.post(
        "/api/tasks",
        json={
            "title": "Late night check",
            "category_slug": "personal",
            "priority": "medium",
            "due_at": (utc_now() + timedelta(minutes=10)).isoformat() + "Z",
            "reminder_enabled": True,
            "reminder_before_minutes": 0,
            "follow_up_interval_minutes": 30,
        },
    )
    task_id = r_task.json()["id"]

    # 23:30 IST = 18:00 UTC
    quiet_utc = datetime(2026, 6, 1, 18, 0, 0)
    rem = db_session.query(Reminder).filter(Reminder.task_id == task_id, Reminder.status == "pending").first()
    rem.reminder_type = "follow_up"
    rem.scheduled_at = quiet_utc
    db_session.commit()

    triggered = process_due_reminders(db_session, now_override=quiet_utc + timedelta(minutes=1))
    assert triggered == 0
    db_session.refresh(rem)
    assert rem.status == "skipped_quiet"

    # Follow-up must be deferred until 07:00 IST (01:30 UTC next day)
    deferred = (
        db_session.query(Reminder)
        .filter(Reminder.task_id == task_id, Reminder.status == "pending")
        .first()
    )
    assert deferred is not None
    assert deferred.scheduled_at == datetime(2026, 6, 2, 1, 30, 0)


def test_recurring_task_spawns_next_occurrence_on_complete(client):
    due_utc = (utc_now() + timedelta(hours=1)).replace(microsecond=0)
    resp = client.post(
        "/api/tasks",
        json={
            "title": "Morning exercise",
            "category_slug": "personal",
            "due_at": due_utc.isoformat() + "Z",
            "recurrence_rule": "daily",
        },
    )
    task_id = resp.json()["id"]
    client.post(f"/api/tasks/{task_id}/complete")

    all_tasks = client.get("/api/tasks").json()
    pending_exercise = [t for t in all_tasks if t["title"] == "Morning exercise" and t["status"] == "pending"]
    assert len(pending_exercise) == 1
