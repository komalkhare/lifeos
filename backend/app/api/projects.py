from typing import List
from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.time_utils import ensure_utc_naive, utc_now
from app.models.models import Project, ProjectMilestone, Task, User, UserPreference
from app.schemas.schemas import (
    MilestoneCreate,
    MilestoneOut,
    MilestoneUpdate,
    ProjectCreate,
    ProjectOut,
    ProjectUpdate,
)
from app.services.audit_service import log_activity

router = APIRouter(prefix="/api/projects", tags=["projects"])


def _serialize_project(db: Session, project: Project) -> ProjectOut:
    tasks = db.query(Task).filter(Task.project_id == project.id, Task.status != "cancelled").all()
    milestones = sorted(project.milestones, key=lambda m: (m.sort_order, m.created_at))
    now = utc_now()

    total_tasks = len(tasks)
    completed_tasks = sum(1 for t in tasks if t.status == "completed")
    delayed_tasks = sum(
        1 for t in tasks
        if t.due_at and t.due_at < now and t.status in ("pending", "in_progress", "missed")
    )

    if total_tasks > 0:
        pct = round((completed_tasks / total_tasks) * 100.0, 1)
    elif milestones:
        done_m = sum(1 for m in milestones if m.status == "completed")
        pct = round((done_m / len(milestones)) * 100.0, 1)
    else:
        pct = 100.0 if project.status == "completed" else 0.0

    return ProjectOut(
        id=project.id,
        title=project.title,
        description=project.description,
        status=project.status,
        priority=project.priority,
        deadline_at=project.deadline_at,
        color=project.color,
        completion_percent=pct,
        total_tasks=total_tasks,
        completed_tasks=completed_tasks,
        delayed_tasks=delayed_tasks,
        milestones=milestones,
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


@router.get("", response_model=List[ProjectOut])
def list_projects(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    projects = (
        db.query(Project)
        .options(joinedload(Project.milestones))
        .filter(Project.user_id == user.id)
        .order_by(Project.created_at.desc())
        .all()
    )
    return [_serialize_project(db, p) for p in projects]


@router.post("", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
def create_project(payload: ProjectCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"
    p = Project(
        user_id=user.id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        priority=payload.priority,
        deadline_at=ensure_utc_naive(payload.deadline_at, tz_name) if payload.deadline_at else None,
        color=payload.color,
    )
    db.add(p)
    db.flush()
    log_activity(db, user.id, "project_created", "project", p.id, {"title": p.title})
    db.commit()
    db.refresh(p)
    return _serialize_project(db, p)


@router.patch("/{project_id}", response_model=ProjectOut)
def update_project(project_id: str, payload: ProjectUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    p = (
        db.query(Project)
        .options(joinedload(Project.milestones))
        .filter(Project.id == project_id, Project.user_id == user.id)
        .first()
    )
    if not p:
        raise HTTPException(status_code=404, detail="Project not found.")
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"
    data = payload.model_dump(exclude_unset=True)
    if "deadline_at" in data:
        data["deadline_at"] = ensure_utc_naive(data["deadline_at"], tz_name) if data["deadline_at"] else None
    for k, v in data.items():
        setattr(p, k, v)
    db.commit()
    db.refresh(p)
    return _serialize_project(db, p)


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(project_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id, Project.user_id == user.id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found.")
    db.delete(p)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{project_id}/milestones", response_model=MilestoneOut, status_code=status.HTTP_201_CREATED)
def add_milestone(project_id: str, payload: MilestoneCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id, Project.user_id == user.id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found.")
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"
    m = ProjectMilestone(
        project_id=p.id,
        user_id=user.id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        due_at=ensure_utc_naive(payload.due_at, tz_name) if payload.due_at else None,
        sort_order=payload.sort_order,
    )
    db.add(m)
    db.commit()
    db.refresh(m)
    return m


@router.patch("/milestones/{milestone_id}", response_model=MilestoneOut)
def update_milestone(milestone_id: str, payload: MilestoneUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    m = db.query(ProjectMilestone).filter(ProjectMilestone.id == milestone_id, ProjectMilestone.user_id == user.id).first()
    if not m:
        raise HTTPException(status_code=404, detail="Milestone not found.")
    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(m, k, v)
    if m.status == "completed" and not m.completed_at:
        m.completed_at = utc_now()
    db.commit()
    db.refresh(m)
    return m


@router.delete("/milestones/{milestone_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_milestone(milestone_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    m = db.query(ProjectMilestone).filter(ProjectMilestone.id == milestone_id, ProjectMilestone.user_id == user.id).first()
    if not m:
        raise HTTPException(status_code=404, detail="Milestone not found.")
    db.delete(m)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
