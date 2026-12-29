from datetime import timedelta
from typing import List
from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.time_utils import ensure_utc_naive
from app.models.models import Category, JobApplication, Task, User, UserPreference
from app.schemas.schemas import JobApplicationCreate, JobApplicationOut, JobApplicationUpdate
from app.services.audit_service import log_activity
from app.services.scheduler_engine import schedule_reminders_for_task

router = APIRouter(prefix="/api/career", tags=["career"])


@router.get("/jobs", response_model=List[JobApplicationOut])
def list_jobs(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return (
        db.query(JobApplication)
        .filter(JobApplication.user_id == user.id)
        .order_by(JobApplication.updated_at.desc())
        .all()
    )


@router.post("/jobs", response_model=JobApplicationOut, status_code=status.HTTP_201_CREATED)
def create_job(
    payload: JobApplicationCreate,
    create_reminder_task: bool = True,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"

    job = JobApplication(
        user_id=user.id,
        company=payload.company.strip(),
        role=payload.role.strip(),
        portal=payload.portal.strip(),
        job_url=payload.job_url.strip(),
        location=payload.location.strip(),
        status=payload.status,
        applied_at=ensure_utc_naive(payload.applied_at, tz_name) if payload.applied_at else None,
        interview_at=ensure_utc_naive(payload.interview_at, tz_name) if payload.interview_at else None,
        follow_up_at=ensure_utc_naive(payload.follow_up_at, tz_name) if payload.follow_up_at else None,
        notes=payload.notes.strip(),
    )
    db.add(job)
    db.flush()

    if create_reminder_task and (job.interview_at or job.follow_up_at):
        career_cat = db.query(Category).filter(Category.user_id == user.id, Category.slug == "career").first()
        due_utc = job.interview_at or job.follow_up_at
        title = (
            f"Interview: {job.role} at {job.company}"
            if job.interview_at
            else f"Follow up on {job.role} application ({job.company})"
        )
        t = Task(
            user_id=user.id,
            category_id=career_cat.id if career_cat else None,
            title=title,
            priority="high" if job.interview_at else "medium",
            start_at=due_utc - timedelta(minutes=45),
            due_at=due_utc,
            estimated_minutes=45,
            reminder_enabled=True,
            reminder_before_minutes=30,
            follow_up_interval_minutes=60,
            external_link=job.job_url,
            is_protected_deadline=bool(job.interview_at),
        )
        db.add(t)
        db.flush()
        schedule_reminders_for_task(db, t, prefs)

    log_activity(db, user.id, "job_created", "job_application", job.id, {"company": job.company, "role": job.role})
    db.commit()
    db.refresh(job)
    return job


@router.patch("/jobs/{job_id}", response_model=JobApplicationOut)
def update_job(job_id: str, payload: JobApplicationUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    job = db.query(JobApplication).filter(JobApplication.id == job_id, JobApplication.user_id == user.id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job application not found.")
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"
    data = payload.model_dump(exclude_unset=True)
    for dt_field in ("applied_at", "interview_at", "follow_up_at"):
        if dt_field in data:
            data[dt_field] = ensure_utc_naive(data[dt_field], tz_name) if data[dt_field] else None
    for k, v in data.items():
        setattr(job, k, v)
    db.commit()
    db.refresh(job)
    return job


@router.delete("/jobs/{job_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_job(job_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    job = db.query(JobApplication).filter(JobApplication.id == job_id, JobApplication.user_id == user.id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job application not found.")
    db.delete(job)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
