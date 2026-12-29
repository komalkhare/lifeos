from datetime import datetime, date
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field, field_validator


PriorityType = Literal["low", "medium", "high", "urgent"]
TaskStatusType = Literal["pending", "in_progress", "completed", "missed", "cancelled"]
RecurrenceType = Literal["none", "daily", "weekdays", "weekly", "monthly"]
FollowUpIntervalType = Optional[Literal[15, 30, 60, 120]]


class CategoryOut(BaseModel):
    id: str
    slug: str
    name: str
    color: str
    icon: str
    description: str
    is_system: bool

    model_config = {"from_attributes": True}


class CategoryCreate(BaseModel):
    slug: str = Field(min_length=2, max_length=50)
    name: str = Field(min_length=1, max_length=100)
    color: str = "#6366f1"
    icon: str = "Folder"
    description: str = ""


class ReminderOut(BaseModel):
    id: str
    task_id: str
    reminder_type: str
    scheduled_at: datetime
    status: str
    attempt_count: int
    triggered_at: Optional[datetime] = None
    snoozed_until: Optional[datetime] = None
    cancelled_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class TaskBase(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str = ""
    category_slug: Optional[str] = "personal"
    category_id: Optional[str] = None
    project_id: Optional[str] = None
    milestone_id: Optional[str] = None
    priority: PriorityType = "medium"
    start_at: Optional[datetime] = None
    due_at: Optional[datetime] = None
    estimated_minutes: int = Field(default=30, ge=5, le=1440)
    reminder_enabled: bool = True
    reminder_before_minutes: int = Field(default=15, ge=0, le=1440)
    follow_up_interval_minutes: Optional[int] = None
    recurrence_rule: RecurrenceType = "none"
    recurrence_meta: Optional[Dict[str, Any]] = None
    external_link: str = ""
    tags: List[str] = Field(default_factory=list)
    is_protected_deadline: bool = False

    @field_validator("follow_up_interval_minutes")
    @classmethod
    def validate_follow_up(cls, v: Optional[int]) -> Optional[int]:
        if v is not None and v not in (15, 30, 60, 120):
            raise ValueError("follow_up_interval_minutes must be 15, 30, 60, 120, or null")
        return v


class TaskCreate(TaskBase):
    pass


class TaskUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    description: Optional[str] = None
    category_slug: Optional[str] = None
    category_id: Optional[str] = None
    project_id: Optional[str] = None
    milestone_id: Optional[str] = None
    priority: Optional[PriorityType] = None
    status: Optional[TaskStatusType] = None
    start_at: Optional[datetime] = None
    due_at: Optional[datetime] = None
    estimated_minutes: Optional[int] = Field(default=None, ge=5, le=1440)
    reminder_enabled: Optional[bool] = None
    reminder_before_minutes: Optional[int] = Field(default=None, ge=0, le=1440)
    follow_up_interval_minutes: Optional[int] = None
    recurrence_rule: Optional[RecurrenceType] = None
    external_link: Optional[str] = None
    tags: Optional[List[str]] = None
    is_protected_deadline: Optional[bool] = None

    @field_validator("follow_up_interval_minutes")
    @classmethod
    def validate_follow_up(cls, v: Optional[int]) -> Optional[int]:
        if v is not None and v not in (15, 30, 60, 120):
            raise ValueError("follow_up_interval_minutes must be 15, 30, 60, 120, or null")
        return v


class TaskOut(BaseModel):
    id: str
    title: str
    description: str
    category_id: Optional[str] = None
    category_slug: Optional[str] = None
    category_name: Optional[str] = None
    category_color: Optional[str] = None
    project_id: Optional[str] = None
    milestone_id: Optional[str] = None
    parent_task_id: Optional[str] = None
    priority: str
    status: str
    start_at: Optional[datetime] = None
    due_at: Optional[datetime] = None
    estimated_minutes: int
    reminder_enabled: bool
    reminder_before_minutes: int
    follow_up_interval_minutes: Optional[int] = None
    recurrence_rule: str
    external_link: str
    tags: List[str] = Field(default_factory=list)
    is_protected_deadline: bool
    completed_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    reminders: List[ReminderOut] = Field(default_factory=list)

    model_config = {"from_attributes": True}


class SnoozeRequest(BaseModel):
    minutes: int = Field(default=15, ge=1, le=1440)


class RescheduleRequest(BaseModel):
    new_due_at: datetime
    new_start_at: Optional[datetime] = None
    reason: str = ""


class HabitCreate(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: str = ""
    category_slug: str = "personal"
    frequency: Literal["daily", "weekdays", "custom"] = "daily"
    target_days: List[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4, 5, 6])
    target_per_day: int = Field(default=1, ge=1, le=20)
    preferred_time: str = "07:00"
    reminder_enabled: bool = True


class HabitUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    frequency: Optional[Literal["daily", "weekdays", "custom"]] = None
    target_days: Optional[List[int]] = None
    target_per_day: Optional[int] = Field(default=None, ge=1, le=20)
    preferred_time: Optional[str] = None
    reminder_enabled: Optional[bool] = None
    is_active: Optional[bool] = None


class HabitLogRequest(BaseModel):
    log_date: Optional[date] = None
    completed_count: int = Field(default=1, ge=0, le=50)
    status: Literal["completed", "missed", "partial"] = "completed"
    notes: str = ""


class HabitOut(BaseModel):
    id: str
    title: str
    description: str
    category_slug: str
    frequency: str
    target_days: List[int]
    target_per_day: int
    preferred_time: str
    reminder_enabled: bool
    current_streak: int
    best_streak: int
    is_active: bool
    today_status: Optional[str] = None
    today_count: int = 0
    weekly_completions: int = 0
    created_at: datetime

    model_config = {"from_attributes": True}


class MilestoneCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = ""
    due_at: Optional[datetime] = None
    sort_order: int = 0


class MilestoneUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    due_at: Optional[datetime] = None
    status: Optional[Literal["pending", "in_progress", "completed"]] = None
    sort_order: Optional[int] = None


class MilestoneOut(BaseModel):
    id: str
    project_id: str
    title: str
    description: str
    due_at: Optional[datetime] = None
    status: str
    sort_order: int
    completed_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class ProjectCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = ""
    priority: PriorityType = "medium"
    deadline_at: Optional[datetime] = None
    color: str = "#8b5cf6"


class ProjectUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    status: Optional[Literal["active", "paused", "completed", "archived"]] = None
    priority: Optional[PriorityType] = None
    deadline_at: Optional[datetime] = None
    color: Optional[str] = None


class ProjectOut(BaseModel):
    id: str
    title: str
    description: str
    status: str
    priority: str
    deadline_at: Optional[datetime] = None
    color: str
    completion_percent: float = 0.0
    total_tasks: int = 0
    completed_tasks: int = 0
    delayed_tasks: int = 0
    milestones: List[MilestoneOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class JobApplicationCreate(BaseModel):
    company: str = Field(min_length=1, max_length=160)
    role: str = Field(min_length=1, max_length=160)
    portal: str = "Direct"
    job_url: str = ""
    location: str = ""
    status: Literal["saved", "applied", "interview", "offer", "rejected"] = "saved"
    applied_at: Optional[datetime] = None
    interview_at: Optional[datetime] = None
    follow_up_at: Optional[datetime] = None
    notes: str = ""


class JobApplicationUpdate(BaseModel):
    company: Optional[str] = None
    role: Optional[str] = None
    portal: Optional[str] = None
    job_url: Optional[str] = None
    location: Optional[str] = None
    status: Optional[Literal["saved", "applied", "interview", "offer", "rejected"]] = None
    applied_at: Optional[datetime] = None
    interview_at: Optional[datetime] = None
    follow_up_at: Optional[datetime] = None
    notes: Optional[str] = None


class JobApplicationOut(BaseModel):
    id: str
    company: str
    role: str
    portal: str
    job_url: str
    location: str
    status: str
    applied_at: Optional[datetime] = None
    interview_at: Optional[datetime] = None
    follow_up_at: Optional[datetime] = None
    notes: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class AiChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    session_id: str = "default"
    confirm_proposed_action: bool = False
    proposed_payload: Optional[Dict[str, Any]] = None


class AiChatResponse(BaseModel):
    reply: str
    intent: str
    provider_used: str
    needs_clarification: bool = False
    clarification_question: Optional[str] = None
    needs_confirmation: bool = False
    proposed_action: Optional[Dict[str, Any]] = None
    created_tasks: List[TaskOut] = Field(default_factory=list)
    updated_tasks: List[TaskOut] = Field(default_factory=list)
    data: Optional[Dict[str, Any]] = None


class NotificationOut(BaseModel):
    id: str
    task_id: Optional[str] = None
    reminder_id: Optional[str] = None
    title: str
    body: str
    notification_type: str
    channel: str
    priority: str
    is_read: bool
    delivered_push: bool
    payload: Optional[Dict[str, Any]] = None
    created_at: datetime

    model_config = {"from_attributes": True}


class PushSubscriptionIn(BaseModel):
    endpoint: str = Field(min_length=10, max_length=700)
    keys: Dict[str, str]
    device_label: str = "Browser"


class UserPreferenceOut(BaseModel):
    timezone: str
    theme: str
    quiet_hours_start: str
    quiet_hours_end: str
    morning_report_time: str
    evening_report_time: str
    default_follow_up_minutes: int
    default_reminder_before_minutes: int
    work_start_time: str
    work_end_time: str
    ai_provider: str
    ai_model: str
    external_ai_consent: bool
    voice_auto_speak: bool
    desktop_notifications_enabled: bool
    push_notifications_enabled: bool
    office_attendance_url: str

    model_config = {"from_attributes": True}


class UserPreferenceUpdate(BaseModel):
    timezone: Optional[str] = None
    theme: Optional[Literal["dark", "light"]] = None
    quiet_hours_start: Optional[str] = None
    quiet_hours_end: Optional[str] = None
    morning_report_time: Optional[str] = None
    evening_report_time: Optional[str] = None
    default_follow_up_minutes: Optional[int] = None
    default_reminder_before_minutes: Optional[int] = None
    work_start_time: Optional[str] = None
    work_end_time: Optional[str] = None
    ai_provider: Optional[Literal["rule_based", "ollama", "openai_compatible"]] = None
    ai_model: Optional[str] = None
    external_ai_consent: Optional[bool] = None
    voice_auto_speak: Optional[bool] = None
    desktop_notifications_enabled: Optional[bool] = None
    push_notifications_enabled: Optional[bool] = None
    office_attendance_url: Optional[str] = None


class IntegrationOut(BaseModel):
    id: str
    provider: str
    display_name: str
    status: str
    config_json: Dict[str, Any]
    last_synced_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class IntegrationUpdate(BaseModel):
    status: Optional[Literal["disconnected", "configured", "connected", "disabled"]] = None
    config_json: Optional[Dict[str, Any]] = None


class AuthRegisterRequest(BaseModel):
    email: str = Field(min_length=4, max_length=255)
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(min_length=1, max_length=120)


class AuthLoginRequest(BaseModel):
    email: str
    password: str


LeadStatusType = Literal["not_contacted", "contacted", "replied", "demo", "proposal", "won", "lost"]


class SideLeadCreate(BaseModel):
    business_name: str = Field(min_length=1, max_length=180)
    contact_role: str = "Owner / Manager"
    niche: str = "Coaching"
    source: str = "Google Maps"
    contact_channel: str = ""
    problem_hypothesis: str = ""
    offer: str = ""
    package_name: str = "Starter workflow"
    estimated_value_inr: int = Field(default=5000, ge=0, le=10_000_000)
    status: LeadStatusType = "not_contacted"
    next_action: str = ""
    follow_up_at: Optional[datetime] = None
    notes: str = ""


class SideLeadUpdate(BaseModel):
    business_name: Optional[str] = None
    contact_role: Optional[str] = None
    niche: Optional[str] = None
    source: Optional[str] = None
    contact_channel: Optional[str] = None
    problem_hypothesis: Optional[str] = None
    offer: Optional[str] = None
    package_name: Optional[str] = None
    estimated_value_inr: Optional[int] = Field(default=None, ge=0, le=10_000_000)
    status: Optional[LeadStatusType] = None
    next_action: Optional[str] = None
    follow_up_at: Optional[datetime] = None
    notes: Optional[str] = None


class SideLeadOut(BaseModel):
    id: str
    business_name: str
    contact_role: str
    niche: str
    source: str
    contact_channel: str
    problem_hypothesis: str
    offer: str
    package_name: str
    estimated_value_inr: int
    status: str
    next_action: str
    follow_up_at: Optional[datetime] = None
    notes: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class SideMoneyCreate(BaseModel):
    entry_type: Literal["revenue", "expense"] = "revenue"
    category: str = "pilot_advance"
    title: str = Field(min_length=1, max_length=200)
    client_name: str = ""
    amount_inr: int = Field(gt=0, le=10_000_000)
    hours_spent: int = Field(default=0, ge=0, le=1000)
    payment_stage: str = "one_time"
    entry_date: Optional[date] = None
    notes: str = ""


class SideMoneyOut(BaseModel):
    id: str
    entry_type: str
    category: str
    title: str
    client_name: str
    amount_inr: int
    hours_spent: int
    payment_stage: str
    entry_date: date
    notes: str
    created_at: datetime

    model_config = {"from_attributes": True}


class SideWeeklyScoreUpdate(BaseModel):
    prospects_researched: Optional[int] = Field(default=None, ge=0, le=1000)
    first_contacts: Optional[int] = Field(default=None, ge=0, le=1000)
    follow_ups: Optional[int] = Field(default=None, ge=0, le=1000)
    demos_done: Optional[int] = Field(default=None, ge=0, le=1000)
    build_sessions: Optional[int] = Field(default=None, ge=0, le=1000)
    proposals_sent: Optional[int] = Field(default=None, ge=0, le=1000)


class SideChecklistToggle(BaseModel):
    item_key: str = Field(min_length=1, max_length=64)
    completed: bool
    notes: str = ""
