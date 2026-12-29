import uuid
from sqlalchemy import (
    Boolean,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from app.core.database import Base
from app.core.time_utils import utc_now


def gen_uuid() -> str:
    return str(uuid.uuid4())


class User(Base):
    __tablename__ = "users"

    id = Column(String(36), primary_key=True, default=gen_uuid)
    email = Column(String(255), unique=True, nullable=False, index=True)
    full_name = Column(String(120), nullable=False, default="Personal User")
    hashed_password = Column(String(255), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    role = Column(String(32), default="owner", nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    preferences = relationship("UserPreference", back_populates="user", uselist=False, cascade="all, delete-orphan")
    categories = relationship("Category", back_populates="user", cascade="all, delete-orphan")
    tasks = relationship("Task", back_populates="user", cascade="all, delete-orphan")
    habits = relationship("Habit", back_populates="user", cascade="all, delete-orphan")
    projects = relationship("Project", back_populates="user", cascade="all, delete-orphan")
    job_applications = relationship("JobApplication", back_populates="user", cascade="all, delete-orphan")


class UserPreference(Base):
    __tablename__ = "user_preferences"

    id = Column(String(36), primary_key=True, default=gen_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    timezone = Column(String(64), default="Asia/Kolkata", nullable=False)
    theme = Column(String(16), default="dark", nullable=False)
    quiet_hours_start = Column(String(8), default="23:00", nullable=False)
    quiet_hours_end = Column(String(8), default="07:00", nullable=False)
    morning_report_time = Column(String(8), default="08:00", nullable=False)
    evening_report_time = Column(String(8), default="21:00", nullable=False)
    default_follow_up_minutes = Column(Integer, default=30, nullable=False)
    default_reminder_before_minutes = Column(Integer, default=15, nullable=False)
    work_start_time = Column(String(8), default="09:30", nullable=False)
    work_end_time = Column(String(8), default="18:30", nullable=False)
    ai_provider = Column(String(32), default="rule_based", nullable=False)
    ai_model = Column(String(120), default="llama3.2", nullable=False)
    external_ai_consent = Column(Boolean, default=False, nullable=False)
    voice_auto_speak = Column(Boolean, default=True, nullable=False)
    desktop_notifications_enabled = Column(Boolean, default=True, nullable=False)
    push_notifications_enabled = Column(Boolean, default=True, nullable=False)
    office_attendance_url = Column(String(500), default="", nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    user = relationship("User", back_populates="preferences")


class Category(Base):
    __tablename__ = "categories"
    __table_args__ = (UniqueConstraint("user_id", "slug", name="uq_category_user_slug"),)

    id = Column(String(36), primary_key=True, default=gen_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    slug = Column(String(50), nullable=False)
    name = Column(String(100), nullable=False)
    color = Column(String(32), default="#6366f1", nullable=False)
    icon = Column(String(50), default="CheckSquare", nullable=False)
    description = Column(Text, default="", nullable=False)
    is_system = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    user = relationship("User", back_populates="categories")
    tasks = relationship("Task", back_populates="category")


class Project(Base):
    __tablename__ = "projects"

    id = Column(String(36), primary_key=True, default=gen_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(200), nullable=False)
    description = Column(Text, default="", nullable=False)
    status = Column(String(32), default="active", nullable=False)
    priority = Column(String(16), default="medium", nullable=False)
    deadline_at = Column(DateTime, nullable=True)
    color = Column(String(32), default="#8b5cf6", nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    user = relationship("User", back_populates="projects")
    milestones = relationship("ProjectMilestone", back_populates="project", cascade="all, delete-orphan")
    tasks = relationship("Task", back_populates="project")


class ProjectMilestone(Base):
    __tablename__ = "project_milestones"

    id = Column(String(36), primary_key=True, default=gen_uuid)
    project_id = Column(String(36), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(200), nullable=False)
    description = Column(Text, default="", nullable=False)
    due_at = Column(DateTime, nullable=True)
    status = Column(String(32), default="pending", nullable=False)
    sort_order = Column(Integer, default=0, nullable=False)
    completed_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    project = relationship("Project", back_populates="milestones")
    tasks = relationship("Task", back_populates="milestone")


class Task(Base):
    __tablename__ = "tasks"

    id = Column(String(36), primary_key=True, default=gen_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    category_id = Column(String(36), ForeignKey("categories.id", ondelete="SET NULL"), nullable=True, index=True)
    project_id = Column(String(36), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True, index=True)
    milestone_id = Column(String(36), ForeignKey("project_milestones.id", ondelete="SET NULL"), nullable=True)
    parent_task_id = Column(String(36), ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True)

    title = Column(String(255), nullable=False)
    description = Column(Text, default="", nullable=False)
    priority = Column(String(16), default="medium", nullable=False, index=True)
    status = Column(String(24), default="pending", nullable=False, index=True)

    start_at = Column(DateTime, nullable=True, index=True)
    due_at = Column(DateTime, nullable=True, index=True)
    estimated_minutes = Column(Integer, default=30, nullable=False)

    reminder_enabled = Column(Boolean, default=True, nullable=False)
    reminder_before_minutes = Column(Integer, default=15, nullable=False)
    follow_up_interval_minutes = Column(Integer, nullable=True)
    recurrence_rule = Column(String(32), default="none", nullable=False)
    recurrence_meta = Column(JSON, nullable=True)

    external_link = Column(String(500), default="", nullable=False)
    tags = Column(JSON, default=list, nullable=False)
    is_protected_deadline = Column(Boolean, default=False, nullable=False)

    completed_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    user = relationship("User", back_populates="tasks")
    category = relationship("Category", back_populates="tasks")
    project = relationship("Project", back_populates="tasks")
    milestone = relationship("ProjectMilestone", back_populates="tasks")
    reminders = relationship("Reminder", back_populates="task", cascade="all, delete-orphan")


class Reminder(Base):
    __tablename__ = "reminders"

    id = Column(String(36), primary_key=True, default=gen_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    task_id = Column(String(36), ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False, index=True)

    reminder_type = Column(String(32), default="due", nullable=False)
    scheduled_at = Column(DateTime, nullable=False, index=True)
    status = Column(String(24), default="pending", nullable=False, index=True)
    attempt_count = Column(Integer, default=0, nullable=False)
    dedupe_key = Column(String(128), unique=True, nullable=True)

    triggered_at = Column(DateTime, nullable=True)
    snoozed_until = Column(DateTime, nullable=True)
    cancelled_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    task = relationship("Task", back_populates="reminders")


class Habit(Base):
    __tablename__ = "habits"

    id = Column(String(36), primary_key=True, default=gen_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(160), nullable=False)
    description = Column(Text, default="", nullable=False)
    category_slug = Column(String(50), default="personal", nullable=False)
    frequency = Column(String(32), default="daily", nullable=False)
    target_days = Column(JSON, default=list, nullable=False)
    target_per_day = Column(Integer, default=1, nullable=False)
    preferred_time = Column(String(8), default="07:00", nullable=False)
    reminder_enabled = Column(Boolean, default=True, nullable=False)
    current_streak = Column(Integer, default=0, nullable=False)
    best_streak = Column(Integer, default=0, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    user = relationship("User", back_populates="habits")
    logs = relationship("HabitLog", back_populates="habit", cascade="all, delete-orphan")


class HabitLog(Base):
    __tablename__ = "habit_logs"
    __table_args__ = (UniqueConstraint("habit_id", "log_date", name="uq_habit_log_date"),)

    id = Column(String(36), primary_key=True, default=gen_uuid)
    habit_id = Column(String(36), ForeignKey("habits.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    log_date = Column(Date, nullable=False, index=True)
    completed_count = Column(Integer, default=1, nullable=False)
    status = Column(String(24), default="completed", nullable=False)
    notes = Column(Text, default="", nullable=False)
    logged_at = Column(DateTime, default=utc_now, nullable=False)

    habit = relationship("Habit", back_populates="logs")


class JobApplication(Base):
    __tablename__ = "job_applications"

    id = Column(String(36), primary_key=True, default=gen_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    company = Column(String(160), nullable=False)
    role = Column(String(160), nullable=False)
    portal = Column(String(80), default="Direct", nullable=False)
    job_url = Column(String(500), default="", nullable=False)
    location = Column(String(120), default="", nullable=False)
    status = Column(String(32), default="saved", nullable=False)
    applied_at = Column(DateTime, nullable=True)
    interview_at = Column(DateTime, nullable=True)
    follow_up_at = Column(DateTime, nullable=True)
    notes = Column(Text, default="", nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    user = relationship("User", back_populates="job_applications")


class Notification(Base):
    __tablename__ = "notifications"

    id = Column(String(36), primary_key=True, default=gen_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    task_id = Column(String(36), ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True, index=True)
    reminder_id = Column(String(36), ForeignKey("reminders.id", ondelete="SET NULL"), nullable=True)
    title = Column(String(200), nullable=False)
    body = Column(Text, nullable=False)
    notification_type = Column(String(32), default="reminder", nullable=False)
    channel = Column(String(32), default="in_app", nullable=False)
    priority = Column(String(16), default="medium", nullable=False)
    is_read = Column(Boolean, default=False, nullable=False, index=True)
    delivered_push = Column(Boolean, default=False, nullable=False)
    payload = Column(JSON, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False, index=True)


class ActivityLog(Base):
    __tablename__ = "activity_logs"

    id = Column(String(36), primary_key=True, default=gen_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    action = Column(String(80), nullable=False, index=True)
    entity_type = Column(String(50), nullable=False)
    entity_id = Column(String(36), nullable=True)
    details = Column(JSON, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False, index=True)


class AiConversation(Base):
    __tablename__ = "ai_conversations"

    id = Column(String(36), primary_key=True, default=gen_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    session_id = Column(String(64), default="default", nullable=False, index=True)
    role = Column(String(16), nullable=False)
    content = Column(Text, nullable=False)
    intent = Column(String(64), nullable=True)
    provider_used = Column(String(32), default="rule_based", nullable=False)
    metadata_json = Column(JSON, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False, index=True)


class DeviceSubscription(Base):
    __tablename__ = "device_subscriptions"
    __table_args__ = (UniqueConstraint("endpoint", name="uq_device_endpoint"),)

    id = Column(String(36), primary_key=True, default=gen_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    endpoint = Column(String(700), nullable=False)
    p256dh = Column(String(255), nullable=False)
    auth = Column(String(255), nullable=False)
    device_label = Column(String(120), default="Browser", nullable=False)
    user_agent = Column(String(300), default="", nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    last_used_at = Column(DateTime, nullable=True)


class Integration(Base):
    __tablename__ = "integrations"
    __table_args__ = (UniqueConstraint("user_id", "provider", name="uq_integration_user_provider"),)

    id = Column(String(36), primary_key=True, default=gen_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    provider = Column(String(50), nullable=False)
    display_name = Column(String(120), nullable=False)
    status = Column(String(32), default="disconnected", nullable=False)
    config_json = Column(JSON, default=dict, nullable=False)
    last_synced_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)


class SideBusinessLead(Base):
    __tablename__ = "side_business_leads"

    id = Column(String(36), primary_key=True, default=gen_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    business_name = Column(String(180), nullable=False)
    contact_role = Column(String(120), default="Owner / Manager", nullable=False)
    niche = Column(String(80), default="Coaching", nullable=False)
    source = Column(String(80), default="Google Maps", nullable=False)
    contact_channel = Column(String(200), default="", nullable=False)
    problem_hypothesis = Column(Text, default="", nullable=False)
    offer = Column(String(240), default="", nullable=False)
    package_name = Column(String(80), default="Starter workflow", nullable=False)
    estimated_value_inr = Column(Integer, default=5000, nullable=False)
    status = Column(String(32), default="not_contacted", nullable=False)  # not_contacted|contacted|replied|demo|proposal|won|lost
    next_action = Column(String(240), default="", nullable=False)
    follow_up_at = Column(DateTime, nullable=True)
    notes = Column(Text, default="", nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)


class SideMoneyEntry(Base):
    __tablename__ = "side_money_entries"

    id = Column(String(36), primary_key=True, default=gen_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    entry_type = Column(String(16), default="revenue", nullable=False)  # revenue | expense
    category = Column(String(64), default="pilot_advance", nullable=False)
    title = Column(String(200), nullable=False)
    client_name = Column(String(160), default="", nullable=False)
    amount_inr = Column(Integer, nullable=False)
    hours_spent = Column(Integer, default=0, nullable=False)
    payment_stage = Column(String(32), default="one_time", nullable=False)
    entry_date = Column(Date, nullable=False, index=True)
    notes = Column(Text, default="", nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)


class SideWeeklyScore(Base):
    __tablename__ = "side_weekly_scores"
    __table_args__ = (UniqueConstraint("user_id", "week_start", name="uq_side_weekly_user_week"),)

    id = Column(String(36), primary_key=True, default=gen_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    week_start = Column(Date, nullable=False, index=True)
    prospects_researched = Column(Integer, default=0, nullable=False)
    first_contacts = Column(Integer, default=0, nullable=False)
    follow_ups = Column(Integer, default=0, nullable=False)
    demos_done = Column(Integer, default=0, nullable=False)
    build_sessions = Column(Integer, default=0, nullable=False)
    proposals_sent = Column(Integer, default=0, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)


class SidePlaybookProgress(Base):
    __tablename__ = "side_playbook_progress"
    __table_args__ = (UniqueConstraint("user_id", "item_key", name="uq_side_playbook_user_key"),)

    id = Column(String(36), primary_key=True, default=gen_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    item_key = Column(String(64), nullable=False)
    completed = Column(Boolean, default=False, nullable=False)
    notes = Column(Text, default="", nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)
