import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
import httpx
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.time_utils import get_zoneinfo, local_day_bounds_utc, to_local, utc_now
from app.models.models import AiConversation, Category, Task, User, UserPreference
from app.services.audit_service import log_activity
from app.services.nlp_parser import ParsedCommand, extract_date, extract_time, parse_user_message
from app.services.planner_engine import build_daily_plan, suggest_next_task
from app.services.report_service import generate_evening_report, generate_morning_report
from app.services.scheduler_engine import cancel_task_reminders, schedule_reminders_for_task

logger = logging.getLogger(__name__)


async def _try_llm_intent_enrichment(message: str, prefs: Optional[UserPreference], tz_name: str) -> Optional[Dict[str, Any]]:
    """
    Optional AI provider integration (Ollama local or OpenAI-compatible external with explicit user consent).
    Falls back seamlessly to deterministic rule-based parsing if unavailable.
    """
    settings = get_settings()
    provider = prefs.ai_provider if prefs else settings.AI_PROVIDER

    if provider == "rule_based":
        return None

    if provider == "openai_compatible":
        # Privacy guard: never send personal task text to an external AI service without explicit consent
        if not prefs or not prefs.external_ai_consent or not settings.OPENAI_API_KEY or not settings.OPENAI_API_BASE:
            return None

    system_prompt = (
        f"You are My Life OS assistant. User timezone: {tz_name}. "
        "Extract task intent as JSON only with keys: "
        "{intent: 'create_task'|'query'|'other', title: str, category_slug: 'personal'|'learning'|'office'|'career'|'projects', "
        "priority: 'low'|'medium'|'high'|'urgent', due_iso_local: str|null, recurrence_rule: 'none'|'daily'|'weekdays'|'weekly'|'monthly', "
        "follow_up_minutes: 15|30|60|120|null, needs_clarification: bool, clarification_question: str|null}. "
        "Never invent a date or time if ambiguous."
    )

    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            if provider == "ollama":
                model = (prefs.ai_model if prefs and prefs.ai_model else settings.OLLAMA_MODEL)
                resp = await client.post(
                    f"{settings.OLLAMA_BASE_URL.rstrip('/')}/api/chat",
                    json={
                        "model": model,
                        "stream": False,
                        "format": "json",
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": message},
                        ],
                    },
                )
                if resp.status_code == 200:
                    content = resp.json().get("message", {}).get("content", "")
                    return json.loads(content)
            elif provider == "openai_compatible":
                model = (prefs.ai_model if prefs and prefs.ai_model else settings.OPENAI_MODEL)
                resp = await client.post(
                    f"{settings.OPENAI_API_BASE.rstrip('/')}/chat/completions",
                    headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"},
                    json={
                        "model": model,
                        "response_format": {"type": "json_object"},
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": message},
                        ],
                    },
                )
                if resp.status_code == 200:
                    content = resp.json()["choices"][0]["message"]["content"]
                    return json.loads(content)
    except Exception as exc:
        logger.info("LLM provider '%s' unavailable, using rule-based fallback: %s", provider, exc)
    return None


def _get_category_map(db: Session, user_id: str) -> Dict[str, Category]:
    return {c.slug: c for c in db.query(Category).filter(Category.user_id == user_id).all()}


def _save_chat_turn(
    db: Session,
    user_id: str,
    session_id: str,
    user_msg: str,
    assistant_msg: str,
    intent: str,
    provider_used: str,
    meta: Optional[Dict[str, Any]] = None,
) -> None:
    db.add(
        AiConversation(
            user_id=user_id,
            session_id=session_id,
            role="user",
            content=user_msg,
            intent=intent,
            provider_used=provider_used,
        )
    )
    db.add(
        AiConversation(
            user_id=user_id,
            session_id=session_id,
            role="assistant",
            content=assistant_msg,
            intent=intent,
            provider_used=provider_used,
            metadata_json=meta or {},
        )
    )
    db.commit()


def _create_task_from_parsed(
    db: Session,
    user: User,
    prefs: Optional[UserPreference],
    cat_map: Dict[str, Category],
    title: str,
    category_slug: str,
    priority: str,
    due_at_utc: Optional[datetime],
    start_at_utc: Optional[datetime],
    estimated_minutes: int = 30,
    follow_up_interval_minutes: Optional[int] = None,
    recurrence_rule: str = "none",
) -> Task:
    cat = cat_map.get(category_slug) or cat_map.get("personal")
    t = Task(
        user_id=user.id,
        category_id=cat.id if cat else None,
        title=title,
        priority=priority,
        status="pending",
        start_at=start_at_utc,
        due_at=due_at_utc,
        estimated_minutes=estimated_minutes,
        reminder_enabled=bool(due_at_utc),
        reminder_before_minutes=prefs.default_reminder_before_minutes if prefs else 15,
        follow_up_interval_minutes=follow_up_interval_minutes,
        recurrence_rule=recurrence_rule,
    )
    db.add(t)
    db.flush()
    schedule_reminders_for_task(db, t, prefs)
    log_activity(db, user.id, "ai_created_task", "task", t.id, {"title": t.title})
    return t


async def handle_ai_chat(
    db: Session,
    user: User,
    message: str,
    session_id: str = "default",
    confirm_proposed_action: bool = False,
    proposed_payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    tz_name = prefs.timezone if prefs else "Asia/Kolkata"
    tz = get_zoneinfo(tz_name)
    cat_map = _get_category_map(db, user.id)

    # Handle confirmed proposed actions (e.g. breakdown_goal, move_unfinished_tomorrow, adjust_schedule)
    if confirm_proposed_action and proposed_payload:
        action_type = proposed_payload.get("action_type")
        created_tasks: List[Task] = []
        updated_tasks: List[Task] = []

        if action_type == "create_subtasks":
            for item in proposed_payload.get("tasks", []):
                due_utc = datetime.fromisoformat(item["due_at_utc"].replace("Z", "")) if item.get("due_at_utc") else None
                start_utc = datetime.fromisoformat(item["start_at_utc"].replace("Z", "")) if item.get("start_at_utc") else None
                t = _create_task_from_parsed(
                    db, user, prefs, cat_map,
                    title=item["title"],
                    category_slug=item.get("category_slug", "learning"),
                    priority=item.get("priority", "medium"),
                    due_at_utc=due_utc,
                    start_at_utc=start_utc,
                    estimated_minutes=item.get("estimated_minutes", 45),
                )
                created_tasks.append(t)
            db.commit()
            reply = f"Scheduled {len(created_tasks)} tasks across your week with reminders enabled."
            _save_chat_turn(db, user.id, session_id, message, reply, "breakdown_goal", "rule_based")
            return {
                "reply": reply,
                "intent": "breakdown_goal",
                "provider_used": "rule_based",
                "created_tasks": created_tasks,
                "updated_tasks": [],
            }

        if action_type == "reschedule_tasks":
            for item in proposed_payload.get("moves", []):
                t = db.query(Task).filter(Task.id == item["task_id"], Task.user_id == user.id).first()
                if t and t.status in ("pending", "in_progress", "missed"):
                    new_due = datetime.fromisoformat(item["proposed_due_utc"].replace("Z", ""))
                    new_start = (
                        datetime.fromisoformat(item["proposed_start_utc"].replace("Z", ""))
                        if item.get("proposed_start_utc")
                        else new_due - timedelta(minutes=t.estimated_minutes)
                    )
                    t.due_at = new_due
                    t.start_at = new_start
                    t.status = "pending"
                    schedule_reminders_for_task(db, t, prefs)
                    updated_tasks.append(t)
            log_activity(db, user.id, "ai_rescheduled_tasks", "task", None, {"count": len(updated_tasks)})
            db.commit()
            reply = f"Rescheduled {len(updated_tasks)} task(s) and updated their reminders."
            _save_chat_turn(db, user.id, session_id, message, reply, "reschedule_confirmed", "rule_based")
            return {
                "reply": reply,
                "intent": "reschedule_confirmed",
                "provider_used": "rule_based",
                "created_tasks": [],
                "updated_tasks": updated_tasks,
            }

    # Check if previous assistant message asked for clarification on this session
    last_assistant = (
        db.query(AiConversation)
        .filter(
            AiConversation.user_id == user.id,
            AiConversation.session_id == session_id,
            AiConversation.role == "assistant",
        )
        .order_by(AiConversation.created_at.desc())
        .first()
    )
    if last_assistant and last_assistant.metadata_json and last_assistant.metadata_json.get("pending_clarification"):
        ctx = last_assistant.metadata_json["pending_clarification"]
        lower = message.strip().lower()
        now_local = datetime.now(tz)
        if any(w in lower for w in ("no deadline", "unscheduled", "without deadline", "save anyway")):
            t = _create_task_from_parsed(
                db, user, prefs, cat_map,
                title=ctx.get("title", message),
                category_slug=ctx.get("category_slug", "personal"),
                priority=ctx.get("priority", "medium"),
                due_at_utc=None,
                start_at_utc=None,
                follow_up_interval_minutes=ctx.get("follow_up_interval_minutes"),
                recurrence_rule=ctx.get("recurrence_rule", "none"),
            )
            db.commit()
            reply = f"Saved \"{t.title}\" in {ctx.get('category_slug', 'personal')} (unscheduled, no deadline)."
            _save_chat_turn(db, user.id, session_id, message, reply, "create_task", "rule_based")
            return {"reply": reply, "intent": "create_task", "provider_used": "rule_based", "created_tasks": [t], "updated_tasks": []}

        # Try extracting date/time from clarification answer
        p_time, has_t = extract_time(message)
        p_date, has_d = extract_date(message, now_local)
        if lower in ("yes", "yeah", "sure", "ok", "tomorrow") and ctx.get("suggested_date") and ctx.get("time"):
            p_date = datetime.fromisoformat(ctx["suggested_date"]).date()
            hh, mm = map(int, ctx["time"].split(":"))
            p_time = datetime.min.replace(hour=hh, minute=mm).time()
            has_t, has_d = True, True
        elif ctx.get("date") and has_t and not has_d:
            p_date = datetime.fromisoformat(ctx["date"]).date()
            has_d = True
        elif has_t and not has_d:
            p_date = now_local.date()

        if p_time:
            d_final = p_date or now_local.date()
            local_due = datetime.combine(d_final, p_time, tzinfo=tz)
            if not has_d and local_due <= now_local:
                local_due += timedelta(days=1)
            due_utc = local_due.astimezone(timezone.utc).replace(tzinfo=None)
            t = _create_task_from_parsed(
                db, user, prefs, cat_map,
                title=ctx.get("title", "Task"),
                category_slug=ctx.get("category_slug", "personal"),
                priority=ctx.get("priority", "medium"),
                due_at_utc=due_utc,
                start_at_utc=due_utc - timedelta(minutes=30),
                follow_up_interval_minutes=ctx.get("follow_up_interval_minutes"),
                recurrence_rule=ctx.get("recurrence_rule", "none"),
            )
            db.commit()
            reply = (
                f"Done! Scheduled \"{t.title}\" for {local_due.strftime('%a, %b %d at %I:%M %p')} "
                f"in {ctx.get('category_slug', 'personal').title()} with reminders active."
            )
            _save_chat_turn(db, user.id, session_id, message, reply, "create_task", "rule_based")
            return {"reply": reply, "intent": "create_task", "provider_used": "rule_based", "created_tasks": [t], "updated_tasks": []}

    # Run optional LLM enrichment (or skip if rule_based)
    provider_used = "rule_based"
    llm_data = await _try_llm_intent_enrichment(message, prefs, tz_name)
    parsed: ParsedCommand = parse_user_message(message, tz_name)

    if llm_data and not parsed.needs_clarification:
        provider_used = prefs.ai_provider if prefs else "ollama"

    # Dispatch intents
    if parsed.intent == "list_pending":
        pending = (
            db.query(Task)
            .filter(Task.user_id == user.id, Task.status.in_(["pending", "in_progress", "missed"]))
            .order_by(Task.due_at.asc().nullslast())
            .limit(15)
            .all()
        )
        if not pending:
            reply = "You have zero pending tasks right now. Enjoy your free time or add a new goal!"
        else:
            lines = []
            for idx, t in enumerate(pending, 1):
                due_s = to_local(t.due_at, tz_name).strftime("%b %d, %I:%M %p") if t.due_at else "No deadline"
                lines.append(f"{idx}. **{t.title}** ({t.priority}, {due_s})")
            reply = f"You have {len(pending)} pending task(s):\n" + "\n".join(lines)
        _save_chat_turn(db, user.id, session_id, message, reply, parsed.intent, provider_used)
        return {"reply": reply, "intent": parsed.intent, "provider_used": provider_used, "data": {"count": len(pending)}}

    if parsed.intent == "suggest_next":
        nxt = suggest_next_task(db, user)
        if not nxt:
            reply = "You have no pending tasks right now! Want to work on a habit or plan tomorrow?"
        else:
            reply = f"Next up: **{nxt['title']}** ({nxt['priority']} priority, due {nxt['due_local']}). {nxt['reason']}"
        _save_chat_turn(db, user.id, session_id, message, reply, parsed.intent, provider_used)
        return {"reply": reply, "intent": parsed.intent, "provider_used": provider_used, "data": nxt}

    if parsed.intent == "productivity_report":
        morning = generate_morning_report(db, user)
        evening = generate_evening_report(db, user)
        reply = (
            f"**Today's Productivity Report ({evening['date']})**\n"
            f"- Completed today: {len(evening['completed_tasks'])} task(s) ({evening['completion_rate']}% completion rate)\n"
            f"- Pending today: {len(evening['pending_tasks'])}\n"
            f"- Overdue: {len(evening['overdue_tasks'])}\n"
            f"- Missed habits: {len(evening['missed_habits'])}\n"
            f"- Upcoming today: {len(morning['today_schedule'])} scheduled\n"
            f"Suggestion: {evening['suggestions_for_tomorrow'][0]}"
        )
        _save_chat_turn(db, user.id, session_id, message, reply, parsed.intent, provider_used)
        return {"reply": reply, "intent": parsed.intent, "provider_used": provider_used, "data": {"morning": morning, "evening": evening}}

    if parsed.intent == "complete_task":
        q = parsed.target_query.lower()
        candidates = (
            db.query(Task)
            .filter(Task.user_id == user.id, Task.status.in_(["pending", "in_progress", "missed"]))
            .all()
        )
        matched = [t for t in candidates if q in t.title.lower()]
        if not matched:
            reply = f"I couldn't find an active task matching \"{parsed.target_query}\". Try checking My Tasks or naming the exact title."
            _save_chat_turn(db, user.id, session_id, message, reply, parsed.intent, provider_used)
            return {"reply": reply, "intent": parsed.intent, "provider_used": provider_used}
        task = matched[0]
        task.status = "completed"
        task.completed_at = utc_now()
        cancelled = cancel_task_reminders(db, task.id)
        log_activity(db, user.id, "completed_task", "task", task.id, {"via": "ai_chat", "cancelled_reminders": cancelled})
        db.commit()
        reply = f"Marked **{task.title}** as completed and stopped {cancelled} pending reminder(s)."
        _save_chat_turn(db, user.id, session_id, message, reply, parsed.intent, provider_used)
        return {"reply": reply, "intent": parsed.intent, "provider_used": provider_used, "updated_tasks": [task]}

    if parsed.intent == "set_follow_up":
        latest = (
            db.query(Task)
            .filter(Task.user_id == user.id, Task.status.in_(["pending", "in_progress"]))
            .order_by(Task.updated_at.desc())
            .first()
        )
        if not latest:
            reply = "You don't have an active pending task to attach follow-up reminders to. Create a task first!"
            _save_chat_turn(db, user.id, session_id, message, reply, parsed.intent, provider_used)
            return {"reply": reply, "intent": parsed.intent, "provider_used": provider_used}
        latest.follow_up_interval_minutes = parsed.follow_up_interval_minutes
        if not latest.due_at:
            latest.due_at = utc_now() + timedelta(minutes=parsed.follow_up_interval_minutes)
            latest.reminder_enabled = True
        schedule_reminders_for_task(db, latest, prefs)
        db.commit()
        reply = (
            f"Updated **{latest.title}** to follow up every **{parsed.follow_up_interval_minutes} minutes** "
            f"until you mark it completed (respecting quiet hours)."
        )
        _save_chat_turn(db, user.id, session_id, message, reply, parsed.intent, provider_used)
        return {"reply": reply, "intent": parsed.intent, "provider_used": provider_used, "updated_tasks": [latest]}

    if parsed.intent == "breakdown_goal":
        payload_tasks = [
            {
                "title": s["title"],
                "category_slug": s["category_slug"],
                "priority": s["priority"],
                "estimated_minutes": s["estimated_minutes"],
                "due_at_utc": s["due_at_utc"].isoformat() + "Z",
                "start_at_utc": s["start_at_utc"].isoformat() + "Z",
                "due_local": to_local(s["due_at_utc"], tz_name).strftime("%a %b %d, %I:%M %p"),
            }
            for s in parsed.subtasks
        ]
        summary_lines = "\n".join(f"- {x['title']} ({x['due_local']})" for x in payload_tasks)
        reply = (
            f"I broke \"{parsed.title}\" into {len(payload_tasks)} manageable sessions:\n{summary_lines}\n\n"
            "Confirm if you'd like me to add these to your schedule and set reminders."
        )
        _save_chat_turn(db, user.id, session_id, message, reply, parsed.intent, provider_used)
        return {
            "reply": reply,
            "intent": parsed.intent,
            "provider_used": provider_used,
            "needs_confirmation": True,
            "proposed_action": {"action_type": "create_subtasks", "tasks": payload_tasks},
        }

    if parsed.intent in ("move_unfinished_tomorrow", "adjust_schedule"):
        now_local = datetime.now(tz)
        tomorrow_d = now_local.date() + timedelta(days=1)
        if parsed.intent == "move_unfinished_tomorrow":
            today_start_utc, today_end_utc = local_day_bounds_utc(now_local.date(), tz_name)
            unfinished = (
                db.query(Task)
                .filter(
                    Task.user_id == user.id,
                    Task.status.in_(["pending", "in_progress", "missed"]),
                    Task.due_at.isnot(None),
                    Task.due_at < today_end_utc,
                )
                .all()
            )
            moves = []
            cursor_local = datetime(tomorrow_d.year, tomorrow_d.month, tomorrow_d.day, 9, 30, tzinfo=tz)
            for t in unfinished:
                new_start_utc = cursor_local.astimezone(timezone.utc).replace(tzinfo=None)
                new_due_utc = new_start_utc + timedelta(minutes=t.estimated_minutes)
                moves.append({
                    "task_id": t.id,
                    "title": t.title,
                    "is_protected_deadline": t.is_protected_deadline,
                    "proposed_start_utc": new_start_utc.isoformat() + "Z",
                    "proposed_due_utc": new_due_utc.isoformat() + "Z",
                    "proposed_window_local": f"Tomorrow {cursor_local.strftime('%I:%M %p')}",
                })
                cursor_local += timedelta(minutes=t.estimated_minutes + 15)
        else:
            plan = build_daily_plan(db, user, tomorrow_d if now_local.hour >= 21 else now_local.date())
            moves = plan["proposed_reschedules"]
            if not moves and plan.get("overdue_count", 0) > 0:
                plan = build_daily_plan(db, user, tomorrow_d)
                moves = plan["proposed_reschedules"]

        if not moves:
            reply = "You don't have any unfinished or overdue tasks that need rescheduling."
            _save_chat_turn(db, user.id, session_id, message, reply, parsed.intent, provider_used)
            return {"reply": reply, "intent": parsed.intent, "provider_used": provider_used}

        protected_warn = any(m.get("is_protected_deadline") for m in moves)
        lines = "\n".join(
            f"- **{m['title']}** -> {m['proposed_window_local']}"
            + (" (Protected deadline!)" if m.get("is_protected_deadline") else "")
            for m in moves
        )
        reply = (
            f"Here is my proposed schedule adjustment for {len(moves)} task(s):\n{lines}\n\n"
            + ("Note: Some tasks have protected deadlines. " if protected_warn else "")
            + "Please confirm to apply these changes and update reminders."
        )
        _save_chat_turn(db, user.id, session_id, message, reply, parsed.intent, provider_used)
        return {
            "reply": reply,
            "intent": parsed.intent,
            "provider_used": provider_used,
            "needs_confirmation": True,
            "proposed_action": {"action_type": "reschedule_tasks", "moves": moves},
        }

    # Default: create_task
    if parsed.needs_clarification:
        _save_chat_turn(
            db, user.id, session_id, message,
            parsed.clarification_question or "Could you clarify the date and time?",
            "clarification",
            provider_used,
            meta={"pending_clarification": parsed.raw_extracted},
        )
        return {
            "reply": parsed.clarification_question or "Could you clarify the date and time?",
            "intent": "clarification",
            "provider_used": provider_used,
            "needs_clarification": True,
            "clarification_question": parsed.clarification_question,
        }

    t = _create_task_from_parsed(
        db, user, prefs, cat_map,
        title=parsed.title,
        category_slug=parsed.category_slug,
        priority=parsed.priority,
        due_at_utc=parsed.due_at_utc,
        start_at_utc=parsed.start_at_utc,
        follow_up_interval_minutes=parsed.follow_up_interval_minutes,
        recurrence_rule=parsed.recurrence_rule,
    )
    db.commit()
    local_due = to_local(t.due_at, tz_name) if t.due_at else None
    when_str = local_due.strftime("%a, %b %d at %I:%M %p") if local_due else "unscheduled"
    rec_note = f" (repeats {t.recurrence_rule})" if t.recurrence_rule != "none" else ""
    fu_note = f", following up every {t.follow_up_interval_minutes} min" if t.follow_up_interval_minutes else ""
    reply = f"Scheduled **{t.title}** for {when_str} in {parsed.category_slug.title()}{rec_note}{fu_note}."
    _save_chat_turn(db, user.id, session_id, message, reply, "create_task", provider_used)
    return {
        "reply": reply,
        "intent": "create_task",
        "provider_used": provider_used,
        "created_tasks": [t],
    }
