from datetime import date, datetime, timedelta
from typing import List
from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.time_utils import ensure_utc_naive, get_zoneinfo
from app.models.models import (
    Category,
    SideBusinessLead,
    SideMoneyEntry,
    SidePlaybookProgress,
    SideWeeklyScore,
    Task,
    User,
    UserPreference,
)
from app.schemas.schemas import (
    SideChecklistToggle,
    SideLeadCreate,
    SideLeadOut,
    SideLeadUpdate,
    SideMoneyCreate,
    SideMoneyOut,
    SideWeeklyScoreUpdate,
)
from app.services.audit_service import log_activity
from app.services.scheduler_engine import schedule_reminders_for_task

router = APIRouter(prefix="/api/side-business", tags=["side_business"])


def _current_week_monday(tz_name: str) -> date:
    today_d = datetime.now(get_zoneinfo(tz_name)).date()
    return today_d - timedelta(days=today_d.weekday())


def _get_or_create_week_score(db: Session, user_id: str, week_start: date) -> SideWeeklyScore:
    row = (
        db.query(SideWeeklyScore)
        .filter(SideWeeklyScore.user_id == user_id, SideWeeklyScore.week_start == week_start)
        .first()
    )
    if not row:
        row = SideWeeklyScore(user_id=user_id, week_start=week_start)
        db.add(row)
        db.flush()
    return row


@router.get("/summary")
def get_summary(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"
    today_d = datetime.now(get_zoneinfo(tz_name)).date()
    month_start = today_d.replace(day=1)

    entries = db.query(SideMoneyEntry).filter(SideMoneyEntry.user_id == user.id).all()
    leads = db.query(SideBusinessLead).filter(SideBusinessLead.user_id == user.id).all()
    week_start = _current_week_monday(tz_name)
    score = _get_or_create_week_score(db, user.id, week_start)
    checklist_rows = db.query(SidePlaybookProgress).filter(SidePlaybookProgress.user_id == user.id).all()
    db.commit()

    gross_revenue = sum(e.amount_inr for e in entries if e.entry_type == "revenue")
    total_expenses = sum(e.amount_inr for e in entries if e.entry_type == "expense")
    net_profit = gross_revenue - total_expenses

    month_revenue = sum(
        e.amount_inr for e in entries if e.entry_type == "revenue" and e.entry_date >= month_start
    )
    month_expenses = sum(
        e.amount_inr for e in entries if e.entry_type == "expense" and e.entry_date >= month_start
    )
    total_hours = sum(e.hours_spent for e in entries)
    hourly_rate = round(net_profit / total_hours, 1) if total_hours > 0 else 0.0

    # Monthly trend (last 6 months)
    monthly_map: dict[str, dict[str, int]] = {}
    for offset in range(5, -1, -1):
        m_num = today_d.month - offset
        y_num = today_d.year
        while m_num <= 0:
            m_num += 12
            y_num -= 1
        key = f"{y_num}-{m_num:02d}"
        lbl = date(y_num, m_num, 1).strftime("%b")
        monthly_map[key] = {"month": lbl, "revenue": 0, "expenses": 0}

    for e in entries:
        key = e.entry_date.strftime("%Y-%m")
        if key in monthly_map:
            if e.entry_type == "revenue":
                monthly_map[key]["revenue"] += e.amount_inr
            else:
                monthly_map[key]["expenses"] += e.amount_inr

    pipeline_by_status: dict[str, int] = {}
    pipeline_value_inr = 0
    for l in leads:
        pipeline_by_status[l.status] = pipeline_by_status.get(l.status, 0) + 1
        if l.status not in ("lost",):
            pipeline_value_inr += l.estimated_value_inr

    return {
        "gross_revenue_inr": gross_revenue,
        "total_expenses_inr": total_expenses,
        "net_profit_inr": net_profit,
        "month_revenue_inr": month_revenue,
        "month_expenses_inr": month_expenses,
        "month_net_inr": month_revenue - month_expenses,
        "monthly_target_min_inr": 10000,
        "monthly_target_max_inr": 30000,
        "total_hours_spent": total_hours,
        "effective_inr_per_hour": hourly_rate,
        "pipeline_count": len(leads),
        "pipeline_value_inr": pipeline_value_inr,
        "pipeline_by_status": pipeline_by_status,
        "monthly_series": list(monthly_map.values()),
        "weekly_score": {
            "week_start": score.week_start.isoformat(),
            "prospects_researched": score.prospects_researched,
            "first_contacts": score.first_contacts,
            "follow_ups": score.follow_ups,
            "demos_done": score.demos_done,
            "build_sessions": score.build_sessions,
            "proposals_sent": score.proposals_sent,
        },
        "checklist": {row.item_key: {"completed": row.completed, "notes": row.notes} for row in checklist_rows},
    }


@router.get("/leads", response_model=List[SideLeadOut])
def list_leads(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return (
        db.query(SideBusinessLead)
        .filter(SideBusinessLead.user_id == user.id)
        .order_by(SideBusinessLead.updated_at.desc())
        .all()
    )


@router.post("/leads", response_model=SideLeadOut, status_code=status.HTTP_201_CREATED)
def create_lead(
    payload: SideLeadCreate,
    create_follow_up_task: bool = True,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"
    follow_utc = ensure_utc_naive(payload.follow_up_at, tz_name) if payload.follow_up_at else None

    lead = SideBusinessLead(
        user_id=user.id,
        business_name=payload.business_name.strip(),
        contact_role=payload.contact_role.strip(),
        niche=payload.niche.strip(),
        source=payload.source.strip(),
        contact_channel=payload.contact_channel.strip(),
        problem_hypothesis=payload.problem_hypothesis.strip(),
        offer=payload.offer.strip(),
        package_name=payload.package_name.strip(),
        estimated_value_inr=payload.estimated_value_inr,
        status=payload.status,
        next_action=payload.next_action.strip(),
        follow_up_at=follow_utc,
        notes=payload.notes.strip(),
    )
    db.add(lead)
    db.flush()

    if create_follow_up_task and follow_utc:
        proj_cat = db.query(Category).filter(Category.user_id == user.id, Category.slug == "projects").first()
        t = Task(
            user_id=user.id,
            category_id=proj_cat.id if proj_cat else None,
            title=f"Follow up lead: {lead.business_name} ({lead.next_action or lead.status})",
            description=f"Niche: {lead.niche} | Package: {lead.package_name} (₹{lead.estimated_value_inr})",
            priority="high",
            start_at=follow_utc - timedelta(minutes=20),
            due_at=follow_utc,
            estimated_minutes=20,
            reminder_enabled=True,
            reminder_before_minutes=15,
            follow_up_interval_minutes=60,
        )
        db.add(t)
        db.flush()
        schedule_reminders_for_task(db, t, prefs)

    log_activity(db, user.id, "side_lead_created", "side_business_lead", lead.id, {"business": lead.business_name})
    db.commit()
    db.refresh(lead)
    return lead


@router.patch("/leads/{lead_id}", response_model=SideLeadOut)
def update_lead(
    lead_id: str,
    payload: SideLeadUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    lead = db.query(SideBusinessLead).filter(SideBusinessLead.id == lead_id, SideBusinessLead.user_id == user.id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found.")
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"
    data = payload.model_dump(exclude_unset=True)
    if "follow_up_at" in data:
        data["follow_up_at"] = ensure_utc_naive(data["follow_up_at"], tz_name) if data["follow_up_at"] else None
    for k, v in data.items():
        setattr(lead, k, v)
    db.commit()
    db.refresh(lead)
    return lead


@router.delete("/leads/{lead_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_lead(lead_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    lead = db.query(SideBusinessLead).filter(SideBusinessLead.id == lead_id, SideBusinessLead.user_id == user.id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found.")
    db.delete(lead)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/money", response_model=List[SideMoneyOut])
def list_money_entries(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return (
        db.query(SideMoneyEntry)
        .filter(SideMoneyEntry.user_id == user.id)
        .order_by(SideMoneyEntry.entry_date.desc(), SideMoneyEntry.created_at.desc())
        .all()
    )


@router.post("/money", response_model=SideMoneyOut, status_code=status.HTTP_201_CREATED)
def create_money_entry(payload: SideMoneyCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"
    entry_d = payload.entry_date or datetime.now(get_zoneinfo(tz_name)).date()

    entry = SideMoneyEntry(
        user_id=user.id,
        entry_type=payload.entry_type,
        category=payload.category,
        title=payload.title.strip(),
        client_name=payload.client_name.strip(),
        amount_inr=payload.amount_inr,
        hours_spent=payload.hours_spent,
        payment_stage=payload.payment_stage,
        entry_date=entry_d,
        notes=payload.notes.strip(),
    )
    db.add(entry)
    db.flush()
    log_activity(
        db,
        user.id,
        "side_money_logged",
        "side_money_entry",
        entry.id,
        {"type": entry.entry_type, "amount_inr": entry.amount_inr},
    )
    db.commit()
    db.refresh(entry)
    return entry


@router.delete("/money/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_money_entry(entry_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    entry = db.query(SideMoneyEntry).filter(SideMoneyEntry.id == entry_id, SideMoneyEntry.user_id == user.id).first()
    if not entry:
        raise HTTPException(status_code=404, detail="Money entry not found.")
    db.delete(entry)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch("/weekly-score")
def update_weekly_score(payload: SideWeeklyScoreUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"
    row = _get_or_create_week_score(db, user.id, _current_week_monday(tz_name))
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(row, k, v)
    db.commit()
    db.refresh(row)
    return {
        "week_start": row.week_start.isoformat(),
        "prospects_researched": row.prospects_researched,
        "first_contacts": row.first_contacts,
        "follow_ups": row.follow_ups,
        "demos_done": row.demos_done,
        "build_sessions": row.build_sessions,
        "proposals_sent": row.proposals_sent,
    }


@router.post("/checklist")
def toggle_checklist_item(payload: SideChecklistToggle, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = (
        db.query(SidePlaybookProgress)
        .filter(SidePlaybookProgress.user_id == user.id, SidePlaybookProgress.item_key == payload.item_key)
        .first()
    )
    if row:
        row.completed = payload.completed
        if payload.notes:
            row.notes = payload.notes
    else:
        row = SidePlaybookProgress(
            user_id=user.id,
            item_key=payload.item_key,
            completed=payload.completed,
            notes=payload.notes,
        )
        db.add(row)
    db.commit()
    return {"item_key": row.item_key, "completed": row.completed, "notes": row.notes}
