import re
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.core.time_utils import get_zoneinfo


WORD_NUMBERS = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5,
    "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
}

CATEGORY_KEYWORDS = {
    "personal": [
        "breakfast", "lunch", "dinner", "meal", "eat", "water", "drink", "hydrate",
        "exercise", "walk", "gym", "workout", "run", "yoga", "sleep", "wake",
        "doctor", "dentist", "shop", "grocery", "groceries", "errand", "personal",
    ],
    "learning": [
        "python", "learn", "study", "chapter", "topic", "topics", "revise", "revision",
        "exam", "assignment", "homework", "course", "coding", "practice", "leetcode",
        "tutorial", "book", "read", "algorithm", "sql", "react", "fastapi",
    ],
    "office": [
        "office", "attendance", "check in", "check out", "checkout", "meeting",
        "standup", "sync", "report", "hr", "email", "client", "manager", "sprint",
        "deploy", "ticket", "jira", "slack", "work", "presentation", "review",
    ],
    "career": [
        "job", "jobs", "vacancy", "vacancies", "apply", "application", "resume",
        "cv", "interview", "recruiter", "linkedin", "naukri", "portfolio", "career",
    ],
    "projects": [
        "project", "milestone", "deliverable", "release", "roadmap", "architecture", "prototype",
    ],
}

WEEKDAY_MAP = {
    "monday": 0, "mon": 0,
    "tuesday": 1, "tue": 1, "tues": 1,
    "wednesday": 2, "wed": 2,
    "thursday": 3, "thu": 3, "thur": 3, "thurs": 3,
    "friday": 4, "fri": 4,
    "saturday": 5, "sat": 5,
    "sunday": 6, "sun": 6,
}


@dataclass
class ParsedCommand:
    intent: str
    title: str = ""
    category_slug: str = "personal"
    priority: str = "medium"
    due_at_utc: Optional[datetime] = None
    start_at_utc: Optional[datetime] = None
    estimated_minutes: int = 30
    follow_up_interval_minutes: Optional[int] = None
    recurrence_rule: str = "none"
    needs_clarification: bool = False
    clarification_question: Optional[str] = None
    subtasks: List[Dict[str, Any]] = field(default_factory=list)
    target_query: str = ""
    raw_extracted: Dict[str, Any] = field(default_factory=dict)


def detect_category(text: str) -> str:
    lower = text.lower()
    scores = {cat: 0 for cat in CATEGORY_KEYWORDS}
    for cat, words in CATEGORY_KEYWORDS.items():
        for w in words:
            if re.search(rf"\b{re.escape(w)}\b", lower):
                scores[cat] += 1
    best_cat = max(scores, key=lambda k: scores[k])
    return best_cat if scores[best_cat] > 0 else "personal"


def detect_priority(text: str) -> str:
    lower = text.lower()
    if any(w in lower for w in ("urgent", "asap", "immediately", "critical", "emergency")):
        return "urgent"
    if any(w in lower for w in ("important", "high priority", "must", "deadline", "crucial")):
        return "high"
    if any(w in lower for w in ("low priority", "whenever", "optional", "someday")):
        return "low"
    return "medium"


def detect_follow_up_interval(text: str) -> Optional[int]:
    lower = text.lower()
    m = re.search(r"every\s+(\d+)\s*(?:min|mins|minute|minutes)", lower)
    if m:
        val = int(m.group(1))
        for allowed in (15, 30, 60, 120):
            if val <= allowed:
                return allowed
        return 120
    m_hr = re.search(r"every\s+(\d+)\s*(?:hr|hrs|hour|hours)", lower)
    if m_hr:
        mins = int(m_hr.group(1)) * 60
        return 120 if mins >= 120 else 60
    return None


def detect_recurrence(text: str) -> str:
    lower = text.lower()
    if any(p in lower for p in ("every weekday", "weekdays", "mon-fri", "monday to friday")):
        return "weekdays"
    if any(p in lower for p in ("every day", "everyday", "daily", "every morning", "every night", "every evening")):
        return "daily"
    if any(p in lower for p in ("every week", "weekly")):
        return "weekly"
    if any(p in lower for p in ("every month", "monthly")):
        return "monthly"
    return "none"


def extract_time(text: str) -> Tuple[Optional[time], bool]:
    """Return (time_obj, explicit_found)."""
    lower = text.lower()
    # e.g., "at 1 PM", "at 7:30 am", "13:30", "8 pm", "9.30 am"
    m = re.search(r"(?:at\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b", lower)
    if m:
        hour = int(m.group(1))
        minute = int(m.group(2) or 0)
        ampm = m.group(3)
        if 1 <= hour <= 12 and 0 <= minute < 60:
            if ampm == "pm" and hour != 12:
                hour += 12
            elif ampm == "am" and hour == 12:
                hour = 0
            return time(hour, minute), True

    # 24-hour HH:MM
    m24 = re.search(r"(?:at\s+)?\b([01]?\d|2[0-3]):([0-5]\d)\b", lower)
    if m24:
        return time(int(m24.group(1)), int(m24.group(2))), True

    # Named time of day only if explicitly requested like "this morning at ..."? Do NOT invent exact hour for vague "morning" unless recurring "every morning at 7 AM"
    return None, False


def extract_date(text: str, now_local: datetime) -> Tuple[Optional[date], bool]:
    lower = text.lower()
    today = now_local.date()

    if re.search(r"\btomorrow\b", lower):
        return today + timedelta(days=1), True
    if re.search(r"\btoday\b|\btonight\b", lower):
        return today, True
    if re.search(r"\bday after tomorrow\b", lower):
        return today + timedelta(days=2), True

    # YYYY-MM-DD
    m_iso = re.search(r"\b(20\d{2})-(\d{2})-(\d{2})\b", lower)
    if m_iso:
        try:
            return date(int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3))), True
        except ValueError:
            pass

    # "next Monday", "on Friday"
    for name, idx in WEEKDAY_MAP.items():
        if re.search(rf"\b(?:on\s+|next\s+)?{name}\b", lower):
            delta = (idx - today.weekday()) % 7
            if delta == 0 and "next" in lower:
                delta = 7
            return today + timedelta(days=delta), True

    return None, False


def clean_task_title(text: str) -> str:
    cleaned = text.strip()
    prefixes = [
        r"^(?:hey\s*,?\s*)?(?:please\s+)?remind\s+me\s+to\s+",
        r"^(?:hey\s*,?\s*)?(?:please\s+)?schedule\s+",
        r"^(?:hey\s*,?\s*)?(?:please\s+)?add\s+(?:a\s+)?task\s*(?:to|:)?\s*",
        r"^(?:hey\s*,?\s*)?i\s+need\s+to\s+",
        r"^(?:hey\s*,?\s*)?tomorrow\s+remind\s+me\s+to\s+",
        r"^(?:hey\s*,?\s*)?today\s+remind\s+me\s+to\s+",
    ]
    for pat in prefixes:
        cleaned = re.sub(pat, "", cleaned, flags=re.IGNORECASE).strip()

    # Strip trailing time/date phrases
    cleaned = re.sub(r"\b(?:today|tomorrow|tonight|every\s+day|every\s+morning|every\s+evening|every\s+weekday|weekdays|daily)\b", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b(?:at\s+)?\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)\b", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\b(?:at\s+)?([01]?\d|2[0-3]):[0-5]\d\b", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\bon\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" .,-:")
    if not cleaned:
        return text.strip()[:120]
    return cleaned[0].upper() + cleaned[1:]


def parse_user_message(message: str, tz_name: str = "Asia/Kolkata") -> ParsedCommand:
    text = message.strip()
    lower = text.lower()
    tz = get_zoneinfo(tz_name)
    now_local = datetime.now(tz)

    # 1. Query: Pending tasks
    if re.search(r"\b(what(?:'s| is| are)\s+(?:my\s+)?pending|show\s+(?:my\s+)?pending|pending\s+tasks|what\s+do\s+i\s+have\s+left)\b", lower):
        return ParsedCommand(intent="list_pending")

    # 2. Query: What should I do next?
    if re.search(r"\b(what\s+should\s+i\s+do\s+next|what\s+next|next\s+task|recommend\s+a\s+task)\b", lower):
        return ParsedCommand(intent="suggest_next")

    # 3. Query: Productivity report
    if re.search(r"\b(productivity\s+report|today'?s\s+report|evening\s+report|morning\s+report|daily\s+summary|how\s+did\s+i\s+do)\b", lower):
        return ParsedCommand(intent="productivity_report")

    # 4. Complete task via text or voice ("mark breakfast as completed", "complete python chapter")
    m_complete = re.search(
        r"\b(?:mark|set)\s+(.+?)\s+(?:as\s+)?(?:completed|complete|done|finished)\b",
        lower,
    )
    if not m_complete:
        m_complete = re.search(r"\b(?:i\s+finished|i\s+completed|complete\s+task)\s+(.+)$", lower)
    if m_complete:
        target = m_complete.group(1).strip(" .?!\"'")
        return ParsedCommand(intent="complete_task", target_query=target)

    # 5. Follow-up rule on existing/recent task ("Remind me every 30 minutes until I complete this task")
    if re.search(r"every\s+\d+\s*(?:min|mins|minute|minutes|hr|hour|hours).*until\s+i\s+(?:complete|finish)", lower) or (
        "this task" in lower and detect_follow_up_interval(lower) is not None
    ):
        interval = detect_follow_up_interval(lower) or 30
        return ParsedCommand(intent="set_follow_up", follow_up_interval_minutes=interval)

    # 6. Move unfinished tasks to tomorrow
    if re.search(r"\b(move|push|shift|reschedule)\s+(?:my\s+|all\s+)?unfinished\s+tasks?\s+(?:to\s+tomorrow|for\s+tomorrow)\b", lower):
        return ParsedCommand(intent="move_unfinished_tomorrow")

    # 7. Missed session / adjust schedule
    if re.search(r"\b(missed\s+(?:my\s+)?|adjust\s+(?:my\s+)?schedule|rebalance\s+schedule|reschedule\s+missed)\b", lower):
        cat = detect_category(text)
        return ParsedCommand(intent="adjust_schedule", category_slug=cat, target_query=text)

    # 8. Multi-task breakdown ("I need to finish three Python topics this week", "complete 4 chapters this week")
    m_multi = re.search(
        r"\b(?:finish|complete|learn|study|cover|do)\s+(?:(\d+|one|two|three|four|five|six|seven)\s+)?(.+?)\s+(?:this\s+week|over\s+the\s+week|in\s+\d+\s+days)\b",
        lower,
    )
    if m_multi:
        raw_num = m_multi.group(1)
        count = int(raw_num) if (raw_num and raw_num.isdigit()) else WORD_NUMBERS.get(raw_num or "", 3)
        count = max(2, min(count, 7))
        topic = m_multi.group(2).strip(" .,-")
        cat = detect_category(topic)
        prio = detect_priority(text)
        subtasks = []
        for idx in range(1, count + 1):
            day_offset = min(6, idx - 1)
            sub_day = now_local.date() + timedelta(days=day_offset)
            # Default suggested evening learning slot 8 PM if current time < 8 PM or tomorrow onwards
            local_due = datetime(sub_day.year, sub_day.month, sub_day.day, 20, 0, tzinfo=tz)
            if local_due <= now_local:
                local_due += timedelta(days=1)
            due_utc = local_due.astimezone(timezone.utc).replace(tzinfo=None)
            subtasks.append({
                "title": f"{topic.title()} — Part {idx}/{count}",
                "category_slug": cat,
                "priority": prio,
                "estimated_minutes": 45,
                "due_at_utc": due_utc,
                "start_at_utc": due_utc - timedelta(minutes=45),
            })
        return ParsedCommand(
            intent="breakdown_goal",
            title=f"{count}x {topic}",
            category_slug=cat,
            priority=prio,
            subtasks=subtasks,
        )

    # 9. Task creation (default natural-language intent)
    cat = detect_category(text)
    prio = detect_priority(text)
    recurrence = detect_recurrence(text)
    follow_up = detect_follow_up_interval(text)
    parsed_time, has_time = extract_time(text)
    parsed_date, has_date = extract_date(text, now_local)
    title = clean_task_title(text)

    # Relative offset e.g. "in 30 minutes" / "in 2 hours"
    m_rel = re.search(r"\bin\s+(\d+)\s*(min|mins|minute|minutes|hr|hrs|hour|hours)\b", lower)
    if m_rel:
        qty = int(m_rel.group(1))
        unit = m_rel.group(2)
        delta = timedelta(minutes=qty) if unit.startswith("min") else timedelta(hours=qty)
        local_due = now_local + delta
        due_utc = local_due.astimezone(timezone.utc).replace(tzinfo=None)
        return ParsedCommand(
            intent="create_task",
            title=title,
            category_slug=cat,
            priority=prio,
            due_at_utc=due_utc,
            start_at_utc=due_utc - timedelta(minutes=30),
            follow_up_interval_minutes=follow_up,
            recurrence_rule=recurrence,
        )

    # Enforce rule: Never invent date or time when ambiguous!
    if has_date and not has_time:
        return ParsedCommand(
            intent="create_task",
            title=title,
            category_slug=cat,
            priority=prio,
            recurrence_rule=recurrence,
            follow_up_interval_minutes=follow_up,
            needs_clarification=True,
            clarification_question=(
                f"I got the task \"{title}\" for {parsed_date.strftime('%A, %b %d')}, "
                f"but no time was specified. What time should I schedule and remind you?"
            ),
            raw_extracted={"date": parsed_date.isoformat(), "title": title, "category_slug": cat, "priority": prio},
        )

    if not has_time and not has_date and recurrence == "none":
        return ParsedCommand(
            intent="create_task",
            title=title,
            category_slug=cat,
            priority=prio,
            follow_up_interval_minutes=follow_up,
            needs_clarification=True,
            clarification_question=(
                f"I understood the task \"{title}\", but no date or time was mentioned. "
                f"When is it due? (e.g., \"today at 5 PM\" or \"tomorrow at 10 AM\", or say \"no deadline\" to save it unscheduled.)"
            ),
            raw_extracted={"title": title, "category_slug": cat, "priority": prio, "allow_unscheduled": True},
        )

    if recurrence != "none" and not has_time:
        return ParsedCommand(
            intent="create_task",
            title=title,
            category_slug=cat,
            priority=prio,
            recurrence_rule=recurrence,
            needs_clarification=True,
            clarification_question=f"What time of day should I schedule recurring \"{title}\" ({recurrence})?",
            raw_extracted={"title": title, "category_slug": cat, "recurrence_rule": recurrence},
        )

    # We have explicit time! Determine date if not explicitly given:
    target_date = parsed_date or now_local.date()
    local_due = datetime.combine(target_date, parsed_time, tzinfo=tz)
    if not has_date and local_due <= now_local:
        # Explicit time (e.g. "at 1 PM") when it's already past 1 PM today -> clarify or if recurring start tomorrow
        if recurrence != "none":
            local_due += timedelta(days=1)
        else:
            return ParsedCommand(
                intent="create_task",
                title=title,
                category_slug=cat,
                priority=prio,
                needs_clarification=True,
                clarification_question=(
                    f"{parsed_time.strftime('%I:%M %p')} has already passed today. "
                    f"Should I schedule \"{title}\" for tomorrow at {parsed_time.strftime('%I:%M %p')}?"
                ),
                raw_extracted={
                    "title": title,
                    "category_slug": cat,
                    "priority": prio,
                    "suggested_date": (now_local.date() + timedelta(days=1)).isoformat(),
                    "time": parsed_time.strftime("%H:%M"),
                },
            )

    due_utc = local_due.astimezone(timezone.utc).replace(tzinfo=None)
    return ParsedCommand(
        intent="create_task",
        title=title,
        category_slug=cat,
        priority=prio,
        due_at_utc=due_utc,
        start_at_utc=due_utc - timedelta(minutes=30),
        follow_up_interval_minutes=follow_up,
        recurrence_rule=recurrence,
    )
