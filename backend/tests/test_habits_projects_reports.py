from datetime import timedelta
from app.core.time_utils import utc_now


def test_habits_streaks_projects_career_and_reports(client):
    # Habit creation & streak increment
    h = client.post(
        "/api/habits",
        json={"title": "Drink 8 glasses of water", "frequency": "daily", "preferred_time": "09:00", "target_per_day": 8},
    ).json()
    logged = client.post(f"/api/habits/{h['id']}/log", json={"completed_count": 8, "status": "completed"}).json()
    assert logged["current_streak"] == 1
    assert logged["best_streak"] == 1

    # Project & milestone & completion percentage
    proj = client.post("/api/projects", json={"title": "Life OS Launch", "priority": "high"}).json()
    client.post(f"/api/projects/{proj['id']}/milestones", json={"title": "MVP Release"})
    t1 = client.post("/api/tasks", json={"title": "Build API", "category_slug": "projects", "project_id": proj["id"]}).json()
    t2 = client.post("/api/tasks", json={"title": "Write Docs", "category_slug": "projects", "project_id": proj["id"]}).json()

    client.post(f"/api/tasks/{t1['id']}/complete")
    projs = client.get("/api/projects").json()
    p_updated = next(x for x in projs if x["id"] == proj["id"])
    assert p_updated["total_tasks"] == 2
    assert p_updated["completed_tasks"] == 1
    assert p_updated["completion_percent"] == 50.0

    # Career job application with interview reminder
    interview_dt = (utc_now() + timedelta(days=2)).replace(microsecond=0)
    job = client.post(
        "/api/career/jobs",
        json={
            "company": "Acme AI",
            "role": "Backend Engineer",
            "portal": "LinkedIn",
            "status": "interview",
            "interview_at": interview_dt.isoformat() + "Z",
        },
    ).json()
    assert job["company"] == "Acme AI"

    # Reports
    morning = client.get("/api/reports/morning").json()
    evening = client.get("/api/reports/evening").json()
    weekly = client.get("/api/reports/weekly").json()
    assert morning["report_type"] == "morning"
    assert evening["report_type"] == "evening"
    assert len(weekly["days"]) == 7
