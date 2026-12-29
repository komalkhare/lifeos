from datetime import datetime, timedelta
from app.core.config import get_settings
from app.core.database import normalize_database_url
from app.core.time_utils import utc_now
from app.models.models import Reminder
from app.services.scheduler_engine import process_daily_reports, process_due_reminders


def test_postgres_url_normalization():
    assert normalize_database_url("postgres://u:p@host/db") == "postgresql+psycopg://u:p@host/db"
    assert normalize_database_url("postgresql://u:p@host/db") == "postgresql+psycopg://u:p@host/db"
    assert normalize_database_url("sqlite:///./life_os.db") == "sqlite:///./life_os.db"


def test_auth_strict_mode_blocks_unauthenticated_requests(client, monkeypatch):
    monkeypatch.setenv("ENABLE_AUTH", "true")
    get_settings.cache_clear()
    try:
        assert client.get("/api/auth/status").json()["auth_enabled"] is True
        for path in (
            "/api/tasks",
            "/api/habits",
            "/api/projects",
            "/api/notifications",
            "/api/settings/preferences",
            "/api/settings/export",
            "/api/reports/morning",
        ):
            r = client.get(path)
            assert r.status_code == 401, f"Expected 401 on {path}, got {r.status_code}"

        # Register + Login + Authenticated access works
        reg = client.post(
            "/api/auth/register",
            json={"email": "ftuser@example.com", "password": "StrongPassword99!", "full_name": "FT User"},
        )
        assert reg.status_code == 200
        token = reg.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}
        assert client.get("/api/tasks", headers=headers).status_code == 200

        # Login with wrong password fails
        bad = client.post("/api/auth/login", json={"email": "ftuser@example.com", "password": "wrong"})
        assert bad.status_code == 401
    finally:
        monkeypatch.setenv("ENABLE_AUTH", "false")
        get_settings.cache_clear()


def test_full_functional_user_journey(client, db_session):
    # 1. Configure preferences (disable quiet hours interference for deterministic tick)
    pref_resp = client.patch(
        "/api/settings/preferences",
        json={
            "timezone": "Asia/Kolkata",
            "quiet_hours_start": "03:00",
            "quiet_hours_end": "03:01",
            "office_attendance_url": "https://portal.company.example/attendance",
            "morning_report_time": "00:01",
            "evening_report_time": "00:01",
        },
    )
    assert pref_resp.status_code == 200
    assert pref_resp.json()["office_attendance_url"] == "https://portal.company.example/attendance"

    # 2. Learning breakdown via planner
    bd = client.post(
        "/api/planner/breakdown",
        json={"goal_title": "FastAPI Mastery", "parts": 2, "category_slug": "learning", "estimated_minutes_per_part": 45},
    )
    assert bd.status_code == 200
    assert len(bd.json()["created_tasks"]) == 2

    # 3. Create project + milestone + linked task with reminders & follow-up
    proj = client.post("/api/projects", json={"title": "Q4 Launch", "priority": "high"}).json()
    ms = client.post(f"/api/projects/{proj['id']}/milestones", json={"title": "Production QA"}).json()
    assert ms["title"] == "Production QA"

    due_utc = (utc_now() + timedelta(hours=2)).replace(microsecond=0)
    task = client.post(
        "/api/tasks",
        json={
            "title": "Run final pre-deploy checklist",
            "category_slug": "projects",
            "project_id": proj["id"],
            "milestone_id": ms["id"],
            "priority": "urgent",
            "due_at": due_utc.isoformat() + "Z",
            "reminder_enabled": True,
            "reminder_before_minutes": 15,
            "follow_up_interval_minutes": 30,
        },
    ).json()

    # 4. Calendar ICS export contains the task
    ics = client.get("/api/calendar/ics")
    assert ics.status_code == 200
    assert "BEGIN:VCALENDAR" in ics.text
    assert "Run final pre-deploy checklist" in ics.text

    # 5. Simulate reminder trigger, test notification, and mark all read
    rem = db_session.query(Reminder).filter(Reminder.task_id == task["id"], Reminder.reminder_type == "due").first()
    fire_at = datetime(2026, 6, 15, 10, 0, 0)
    rem.scheduled_at = fire_at
    db_session.commit()

    assert process_due_reminders(db_session, now_override=fire_at + timedelta(seconds=5)) == 1
    test_notif = client.post("/api/notifications/test")
    assert test_notif.status_code == 200
    notifs = client.get("/api/notifications").json()
    assert len(notifs) >= 2
    assert client.post("/api/notifications/read-all").status_code == 200

    # 6. Automated daily morning & evening reports generation (only once per day)
    emitted_first = process_daily_reports(db_session, now_override=fire_at)
    assert emitted_first == 2
    emitted_second = process_daily_reports(db_session, now_override=fire_at + timedelta(minutes=10))
    assert emitted_second == 0

    # 7. Complete task -> cancels pending follow-up & updates project completion to 100%
    client.post(f"/api/tasks/{task['id']}/complete")
    projs = client.get("/api/projects").json()
    q4 = next(p for p in projs if p["id"] == proj["id"])
    assert q4["completion_percent"] == 100.0
    assert process_due_reminders(db_session, now_override=fire_at + timedelta(hours=2)) == 0
