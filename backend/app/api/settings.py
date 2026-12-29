import httpx
from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.database import get_db
from app.core.time_utils import utc_now
from app.models.models import (
    ActivityLog,
    AiConversation,
    Habit,
    JobApplication,
    Notification,
    Project,
    SideBusinessLead,
    SideMoneyEntry,
    SidePlaybookProgress,
    SideWeeklyScore,
    Task,
    User,
    UserPreference,
)
from app.schemas.schemas import UserPreferenceOut, UserPreferenceUpdate
from app.services.audit_service import log_activity
from app.services.scheduler_engine import schedule_reminders_for_task
from app.services.seed_service import seed_optional_demo_data

router = APIRouter(prefix="/api/settings", tags=["settings"])


@router.get("/preferences", response_model=UserPreferenceOut)
def get_preferences(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return user.preferences


@router.patch("/preferences", response_model=UserPreferenceOut)
def update_preferences(
    payload: UserPreferenceUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    prefs = user.preferences
    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(prefs, k, v)
    log_activity(db, user.id, "preferences_updated", "user_preference", prefs.id, {"fields": list(data.keys())})
    db.commit()
    db.refresh(prefs)
    return prefs


@router.get("/ollama-status")
async def check_ollama_status(user: User = Depends(get_current_user)):
    settings = get_settings()
    try:
        async with httpx.AsyncClient(timeout=2.5) as client:
            r = await client.get(f"{settings.OLLAMA_BASE_URL.rstrip('/')}/api/tags")
            if r.status_code == 200:
                models = [m.get("name") for m in r.json().get("models", [])]
                return {"available": True, "base_url": settings.OLLAMA_BASE_URL, "models": models}
    except Exception:
        pass
    return {"available": False, "base_url": settings.OLLAMA_BASE_URL, "models": []}


@router.get("/audit-logs")
def get_audit_logs(limit: int = 50, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    logs = (
        db.query(ActivityLog)
        .filter(ActivityLog.user_id == user.id)
        .order_by(ActivityLog.created_at.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "id": l.id,
            "action": l.action,
            "entity_type": l.entity_type,
            "entity_id": l.entity_id,
            "details": l.details,
            "created_at": l.created_at.isoformat() + "Z",
        }
        for l in logs
    ]


@router.get("/export")
def export_user_data(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    tasks = db.query(Task).filter(Task.user_id == user.id).all()
    habits = db.query(Habit).filter(Habit.user_id == user.id).all()
    projects = db.query(Project).filter(Project.user_id == user.id).all()
    jobs = db.query(JobApplication).filter(JobApplication.user_id == user.id).all()
    side_leads = db.query(SideBusinessLead).filter(SideBusinessLead.user_id == user.id).all()
    side_money = db.query(SideMoneyEntry).filter(SideMoneyEntry.user_id == user.id).all()
    prefs = user.preferences

    payload = {
        "exported_at": utc_now().isoformat() + "Z",
        "user": {"id": user.id, "email": user.email, "full_name": user.full_name},
        "preferences": {
            "timezone": prefs.timezone,
            "theme": prefs.theme,
            "quiet_hours_start": prefs.quiet_hours_start,
            "quiet_hours_end": prefs.quiet_hours_end,
            "morning_report_time": prefs.morning_report_time,
            "evening_report_time": prefs.evening_report_time,
            "ai_provider": prefs.ai_provider,
        },
        "tasks": [
            {
                "id": t.id,
                "title": t.title,
                "description": t.description,
                "priority": t.priority,
                "status": t.status,
                "due_at": t.due_at.isoformat() + "Z" if t.due_at else None,
                "follow_up_interval_minutes": t.follow_up_interval_minutes,
                "recurrence_rule": t.recurrence_rule,
                "completed_at": t.completed_at.isoformat() + "Z" if t.completed_at else None,
            }
            for t in tasks
        ],
        "habits": [
            {"id": h.id, "title": h.title, "frequency": h.frequency, "current_streak": h.current_streak, "best_streak": h.best_streak}
            for h in habits
        ],
        "projects": [
            {"id": p.id, "title": p.title, "status": p.status, "priority": p.priority}
            for p in projects
        ],
        "job_applications": [
            {"id": j.id, "company": j.company, "role": j.role, "status": j.status, "portal": j.portal}
            for j in jobs
        ],
        "side_business_leads": [
            {"id": l.id, "business_name": l.business_name, "niche": l.niche, "status": l.status, "estimated_value_inr": l.estimated_value_inr}
            for l in side_leads
        ],
        "side_money_entries": [
            {"id": m.id, "entry_type": m.entry_type, "title": m.title, "amount_inr": m.amount_inr, "entry_date": m.entry_date.isoformat()}
            for m in side_money
        ],
    }
    log_activity(db, user.id, "data_exported", "user", user.id)
    db.commit()
    return JSONResponse(
        content=payload,
        headers={"Content-Disposition": 'attachment; filename="my-life-os-export.json"'},
    )


@router.delete("/data")
def delete_all_user_data(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.query(Notification).filter(Notification.user_id == user.id).delete()
    db.query(AiConversation).filter(AiConversation.user_id == user.id).delete()
    db.query(Task).filter(Task.user_id == user.id).delete()
    db.query(Habit).filter(Habit.user_id == user.id).delete()
    db.query(Project).filter(Project.user_id == user.id).delete()
    db.query(JobApplication).filter(JobApplication.user_id == user.id).delete()
    db.query(SideBusinessLead).filter(SideBusinessLead.user_id == user.id).delete()
    db.query(SideMoneyEntry).filter(SideMoneyEntry.user_id == user.id).delete()
    db.query(SideWeeklyScore).filter(SideWeeklyScore.user_id == user.id).delete()
    db.query(SidePlaybookProgress).filter(SidePlaybookProgress.user_id == user.id).delete()
    log_activity(db, user.id, "user_data_deleted", "user", user.id)
    db.commit()
    return {"deleted": True}


@router.post("/seed-demo")
def seed_demo(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    res = seed_optional_demo_data(db, user, schedule_reminders_for_task)
    log_activity(db, user.id, "demo_data_seeded", "user", user.id, res)
    db.commit()
    return res
