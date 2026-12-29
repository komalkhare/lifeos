from datetime import datetime, date, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from typing import Optional, Tuple


DEFAULT_TZ = "Asia/Kolkata"


def get_zoneinfo(tz_name: Optional[str] = None) -> ZoneInfo:
    name = tz_name or DEFAULT_TZ
    try:
        return ZoneInfo(name)
    except ZoneInfoNotFoundError:
        return ZoneInfo(DEFAULT_TZ)


def utc_now() -> datetime:
    """Return current UTC datetime as timezone-naive (for uniform SQLite/Postgres storage)."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def ensure_utc_naive(dt: Optional[datetime], source_tz: Optional[str] = None) -> Optional[datetime]:
    """Convert any datetime to timezone-naive UTC. Naive inputs are assumed to be in source_tz (or UTC if None)."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        if source_tz:
            local_dt = dt.replace(tzinfo=get_zoneinfo(source_tz))
            return local_dt.astimezone(timezone.utc).replace(tzinfo=None)
        return dt
    return dt.astimezone(timezone.utc).replace(tzinfo=None)


def to_local(dt_utc: Optional[datetime], tz_name: Optional[str] = None) -> Optional[datetime]:
    """Convert a stored naive UTC datetime to timezone-aware local datetime."""
    if dt_utc is None:
        return None
    aware_utc = dt_utc.replace(tzinfo=timezone.utc) if dt_utc.tzinfo is None else dt_utc.astimezone(timezone.utc)
    return aware_utc.astimezone(get_zoneinfo(tz_name))


def to_utc_iso(dt_utc: Optional[datetime]) -> Optional[str]:
    if dt_utc is None:
        return None
    naive = ensure_utc_naive(dt_utc)
    return naive.isoformat() + "Z"


def local_now(tz_name: Optional[str] = None) -> datetime:
    return datetime.now(get_zoneinfo(tz_name))


def local_day_bounds_utc(target_date: Optional[date] = None, tz_name: Optional[str] = None) -> Tuple[datetime, datetime]:
    """Return (start_utc_naive, end_utc_naive) for a calendar date in the user's timezone."""
    tz = get_zoneinfo(tz_name)
    d = target_date or datetime.now(tz).date()
    start_local = datetime.combine(d, time.min, tzinfo=tz)
    end_local = start_local + timedelta(days=1)
    return (
        start_local.astimezone(timezone.utc).replace(tzinfo=None),
        end_local.astimezone(timezone.utc).replace(tzinfo=None),
    )


def parse_hhmm(value: str) -> Tuple[int, int]:
    parts = value.strip().split(":")
    return int(parts[0]), int(parts[1])


def is_in_quiet_hours(dt_utc: datetime, quiet_start: Optional[str], quiet_end: Optional[str], tz_name: Optional[str] = None) -> bool:
    """Check whether dt_utc falls inside local quiet hours (handles overnight spans like 23:00-07:00)."""
    if not quiet_start or not quiet_end:
        return False
    try:
        sh, sm = parse_hhmm(quiet_start)
        eh, em = parse_hhmm(quiet_end)
    except Exception:
        return False
    local_dt = to_local(dt_utc, tz_name)
    current_minutes = local_dt.hour * 60 + local_dt.minute
    start_minutes = sh * 60 + sm
    end_minutes = eh * 60 + em
    if start_minutes == end_minutes:
        return False
    if start_minutes < end_minutes:
        return start_minutes <= current_minutes < end_minutes
    # Overnight wrap (e.g., 23:00 to 07:00)
    return current_minutes >= start_minutes or current_minutes < end_minutes
