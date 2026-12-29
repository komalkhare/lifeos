# My Life OS — Architecture & API Reference

## 1. Database Schema (SQLite -> PostgreSQL Ready)

All primary keys use `String(36)` UUIDs and all timestamps are stored consistently in **UTC** (converted to the user's configured `UserPreference.timezone`, initially `Asia/Kolkata`, at API/UI boundaries).

Core tables (15 total):
- `users`: Multi-user ready account table (`id`, `email`, `full_name`, `hashed_password`, `role`, `is_active`).
- `user_preferences`: Timezone, theme, quiet hours (`23:00`–`07:00`), report times, default follow-up interval, AI provider, external AI consent, and office portal URL.
- `categories`: 5 system categories (`personal`, `learning`, `office`, `career`, `projects`) + user-defined categories.
- `tasks`: Full task model with `start_at`, `due_at`, `estimated_minutes`, `priority`, `status`, `reminder_enabled`, `reminder_before_minutes`, `follow_up_interval_minutes` (`15|30|60|120`), `recurrence_rule`, `is_protected_deadline`, `project_id`, `milestone_id`, `completed_at`.
- `reminders`: Persistent scheduled reminder queue (`before_due`, `due`, `follow_up`, `snooze`) with `dedupe_key` uniqueness and statuses (`pending`, `triggered`, `snoozed`, `cancelled`, `skipped_quiet`).
- `habits` & `habit_logs`: Daily/weekday/custom habits with streak tracking (`current_streak`, `best_streak`).
- `projects` & `project_milestones`: Project progress percentage, delayed task detection, and ordered milestones.
- `job_applications`: Career pipeline (`saved`, `applied`, `interview`, `offer`, `rejected`) with optional automatic interview/follow-up task reminders.
- `notifications`: Persisted notification history + read state + Web Push status.
- `device_subscriptions`: Browser Web Push endpoints (`p256dh`, `auth`).
- `ai_conversations`: Per-session chat history & clarification state.
- `integrations`: Modular Phase 5 integration metadata (never stores third-party passwords).
- `activity_logs`: Security and action audit trail.

---

## 2. Smart Reminder Engine State Machine

1. **Task Created / Updated**: `schedule_reminders_for_task()` cancels any existing `pending`/`snoozed` reminders and schedules `before_due` and `due` reminders.
2. **Background Poll (`APScheduler`)**: Every `REMINDER_POLL_SECONDS` (default 20s), `process_due_reminders()` picks up due `pending` reminders.
3. **Completion Guard**: If the linked task is `completed` or `cancelled`, the reminder is marked `cancelled` without sending a notification.
4. **Quiet Hours Guard**: If current local time is inside `[quiet_hours_start, quiet_hours_end]` (e.g. `23:00`–`07:00`), repeated `follow_up` and non-urgent reminders are marked `skipped_quiet` and deferred to `quiet_hours_end`.
5. **Follow-up Chaining**: When a `due`, `follow_up`, or `snooze` reminder triggers and `task.follow_up_interval_minutes` is set, the next `follow_up` reminder is scheduled automatically.
6. **Task Completed**: `POST /api/tasks/{id}/complete` sets `status='completed'`, calls `cancel_task_reminders()` to stop all future reminders, and spawns the next task instance if `recurrence_rule != 'none'`.

---

## 3. REST & SSE API Endpoints

### Health & Auth
- `GET /api/health` — Service health & auth mode
- `GET /api/auth/status` — Current auth mode (`single_user_local` or `multi_user_jwt`)
- `POST /api/auth/register` — Register user (PBKDF2-SHA256 + JWT)
- `POST /api/auth/login` — Authenticate and receive Bearer JWT
- `GET /api/auth/me` — Current user profile

### Tasks, Categories & Calendar
- `GET /api/categories` | `POST /api/categories`
- `GET /api/tasks` (filters: `category_slug`, `status`, `priority`, `project_id`, `search`, `overdue_only`)
- `POST /api/tasks` | `GET /api/tasks/{id}` | `PATCH /api/tasks/{id}` | `DELETE /api/tasks/{id}`
- `POST /api/tasks/{id}/complete`
- `POST /api/tasks/{id}/snooze` (`{ "minutes": 15 }`)
- `POST /api/tasks/{id}/reschedule` (`{ "new_due_at": "...", "reason": "..." }`)
- `GET /api/calendar/ics` — Download standard `.ics` calendar feed

### Reminders & Notifications
- `GET /api/reminders` | `POST /api/reminders/tick`
- `GET /api/notifications` | `POST /api/notifications/{id}/read` | `POST /api/notifications/read-all`
- `GET /api/notifications/vapid-public-key`
- `POST /api/notifications/subscribe` | `DELETE /api/notifications/subscribe`
- `POST /api/notifications/test`
- `GET /api/notifications/stream` — Server-Sent Events stream

### AI Assistant & Daily Planner
- `POST /api/ai/chat` | `GET /api/ai/history` | `DELETE /api/ai/history`
- `GET /api/planner/daily`
- `POST /api/planner/apply-reschedule`
- `POST /api/planner/breakdown`

### Habits, Projects, Career & Reports
- `GET /api/habits` | `POST /api/habits` | `PATCH /api/habits/{id}` | `DELETE /api/habits/{id}`
- `POST /api/habits/{id}/log` | `GET /api/habits/{id}/logs`
- `GET /api/projects` | `POST /api/projects` | `PATCH /api/projects/{id}` | `DELETE /api/projects/{id}`
- `POST /api/projects/{id}/milestones` | `PATCH /api/projects/milestones/{id}` | `DELETE /api/projects/milestones/{id}`
- `GET /api/career/jobs` | `POST /api/career/jobs` | `PATCH /api/career/jobs/{id}` | `DELETE /api/career/jobs/{id}`
- `GET /api/reports/morning` | `GET /api/reports/evening` | `GET /api/reports/weekly`

### Settings, Privacy & Integrations
- `GET /api/settings/preferences` | `PATCH /api/settings/preferences`
- `GET /api/settings/ollama-status`
- `GET /api/settings/audit-logs`
- `GET /api/settings/export`
- `DELETE /api/settings/data`
- `POST /api/settings/seed-demo`
- `GET /api/integrations` | `PATCH /api/integrations/{provider}` | `POST /api/integrations/{provider}/disconnect`
