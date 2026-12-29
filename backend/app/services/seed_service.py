from datetime import datetime, timedelta, timezone
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.core.time_utils import get_zoneinfo, utc_now
from app.models.models import (
    Category,
    Habit,
    Integration,
    Project,
    ProjectMilestone,
    Task,
    User,
    UserPreference,
)

DEFAULT_CATEGORIES = [
    {
        "slug": "personal",
        "name": "Personal Life",
        "color": "#10b981",
        "icon": "Heart",
        "description": "Meals, hydration, exercise, sleep, errands, and daily routines.",
    },
    {
        "slug": "learning",
        "name": "Learning & Education",
        "color": "#6366f1",
        "icon": "BookOpen",
        "description": "Programming topics, chapters, revision sessions, coding practice, and exams.",
    },
    {
        "slug": "office",
        "name": "Office & Work",
        "color": "#0ea5e9",
        "icon": "Briefcase",
        "description": "Attendance reminders, meetings, reports, emails, and work deadlines.",
    },
    {
        "slug": "career",
        "name": "Career & Jobs",
        "color": "#f59e0b",
        "icon": "Target",
        "description": "Job applications, resume updates, interview prep, and recruiter follow-ups.",
    },
    {
        "slug": "projects",
        "name": "Projects",
        "color": "#8b5cf6",
        "icon": "FolderKanban",
        "description": "Multi-step projects, milestones, deadlines, and progress tracking.",
    },
]

DEFAULT_INTEGRATIONS = [
    ("gmail", "Gmail", {"scopes": ["gmail.readonly", "gmail.compose"], "require_send_confirmation": True}),
    ("google_calendar", "Google Calendar", {"scopes": ["calendar.events"], "two_way_sync": False}),
    ("whatsapp", "WhatsApp Business Cloud API", {"phone_number_id": "", "opt_in_confirmed": False}),
    ("job_portals", "Job Portals (Authorized RSS/API)", {"sources": []}),
    ("office_attendance", "Office Attendance Portal", {"portal_url": "", "auto_submit_disabled": True}),
    ("learning_platforms", "Learning Platforms", {"platforms": []}),
]


def ensure_user_defaults(db: Session, user: User) -> None:
    if not user.preferences:
        pref = UserPreference(user_id=user.id)
        db.add(pref)

    existing_slugs = {c.slug for c in db.query(Category).filter(Category.user_id == user.id).all()}
    for cat in DEFAULT_CATEGORIES:
        if cat["slug"] not in existing_slugs:
            db.add(Category(user_id=user.id, is_system=True, **cat))

    existing_providers = {i.provider for i in db.query(Integration).filter(Integration.user_id == user.id).all()}
    for provider, display_name, cfg in DEFAULT_INTEGRATIONS:
        if provider not in existing_providers:
            db.add(
                Integration(
                    user_id=user.id,
                    provider=provider,
                    display_name=display_name,
                    status="disconnected",
                    config_json=cfg,
                )
            )
    db.flush()


def get_or_create_default_user(db: Session) -> User:
    user = db.query(User).order_by(User.created_at.asc()).first()
    if not user:
        user = User(
            email="local@lifeos.local",
            full_name="Personal Executive",
            hashed_password=hash_password("local-only-not-for-public"),
            role="owner",
        )
        db.add(user)
        db.flush()
    ensure_user_defaults(db, user)
    db.commit()
    db.refresh(user)
    return user


def seed_optional_demo_data(db: Session, user: User, schedule_fn) -> dict:
    """Optionally populate starter habits, projects, and tasks when user requests sample starter data."""
    tz = get_zoneinfo(user.preferences.timezone if user.preferences else "Asia/Kolkata")
    now_local = datetime.now(tz)
    today_date = now_local.date()

    categories = {c.slug: c for c in db.query(Category).filter(Category.user_id == user.id).all()}

    starter_habits = [
        ("Wake up on time", "personal", "daily", "06:30", 1),
        ("Morning exercise & walk", "personal", "daily", "07:00", 1),
        ("Drink 8 glasses of water", "personal", "daily", "10:00", 8),
        ("Eat meals on schedule", "personal", "daily", "13:00", 3),
        ("Focused coding / study", "learning", "daily", "20:00", 1),
        ("Sleep by 11 PM", "personal", "daily", "23:00", 1),
    ]
    habits_created = 0
    existing_habit_titles = {h.title for h in db.query(Habit).filter(Habit.user_id == user.id).all()}
    for title, cat_slug, freq, pref_time, target in starter_habits:
        if title not in existing_habit_titles:
            db.add(
                Habit(
                    user_id=user.id,
                    title=title,
                    category_slug=cat_slug,
                    frequency=freq,
                    target_days=[0, 1, 2, 3, 4, 5, 6],
                    target_per_day=target,
                    preferred_time=pref_time,
                )
            )
            habits_created += 1

    project = db.query(Project).filter(Project.user_id == user.id, Project.title == "Python Mastery & Portfolio").first()
    if not project:
        project = Project(
            user_id=user.id,
            title="Python Mastery & Portfolio",
            description="Complete core Python topics and build a FastAPI portfolio project.",
            priority="high",
            deadline_at=(now_local + timedelta(days=14)).astimezone(timezone.utc).replace(tzinfo=None),
            color="#8b5cf6",
        )
        db.add(project)
        db.flush()
        m1 = ProjectMilestone(
            project_id=project.id,
            user_id=user.id,
            title="Core Python Foundations",
            description="Asyncio, decorators, and generators",
            due_at=(now_local + timedelta(days=5)).astimezone(timezone.utc).replace(tzinfo=None),
            sort_order=1,
        )
        db.add(m1)
        db.flush()
    else:
        m1 = db.query(ProjectMilestone).filter(ProjectMilestone.project_id == project.id).first()

    def local_dt(hour: int, minute: int, day_offset: int = 0) -> datetime:
        d = today_date + timedelta(days=day_offset)
        dt = datetime(d.year, d.month, d.day, hour, minute, tzinfo=tz)
        return dt.astimezone(timezone.utc).replace(tzinfo=None)

    # Create sample tasks only if none exist yet or unique titles
    existing_titles = {t.title for t in db.query(Task).filter(Task.user_id == user.id).all()}
    starter_tasks = [
        ("Mark office attendance", "office", "high", local_dt(9, 30, 1), 10, 30, "weekdays"),
        ("Lunch break", "personal", "medium", local_dt(13, 0, 1), 30, 30, "daily"),
        ("Prepare weekly status report", "office", "high", local_dt(16, 30, 1), 30, 30, "none"),
        ("Complete Python Chapter 4: Asyncio", "learning", "high", local_dt(20, 0, 1), 60, 30, "none"),
        ("Apply to 2 backend Python roles", "career", "medium", local_dt(18, 30, 1), 45, 60, "none"),
    ]
    tasks_created = 0
    for title, slug, prio, due_utc, est, followup, rec in starter_tasks:
        if title not in existing_titles:
            t = Task(
                user_id=user.id,
                category_id=categories[slug].id if slug in categories else None,
                project_id=project.id if slug == "learning" else None,
                milestone_id=m1.id if (slug == "learning" and m1) else None,
                title=title,
                priority=prio,
                start_at=due_utc - timedelta(minutes=est),
                due_at=due_utc,
                estimated_minutes=est,
                reminder_enabled=True,
                reminder_before_minutes=15,
                follow_up_interval_minutes=followup,
                recurrence_rule=rec,
            )
            db.add(t)
            db.flush()
            schedule_fn(db, t, user.preferences)
            tasks_created += 1

    db.commit()
    return {"habits_created": habits_created, "tasks_created": tasks_created, "project_id": project.id}
