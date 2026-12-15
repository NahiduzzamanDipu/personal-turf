"""Asia/Dhaka helpers. Dhaka is UTC+6 with no DST, so a fixed offset is exact.

Datetimes are stored in UTC (USE_TZ=True). "Local date" means the calendar date in Dhaka;
"minute" means minutes from local midnight (may exceed 1440 for overnight operating days).
"""
from datetime import date, datetime, timedelta, timezone

OFFSET = timedelta(hours=6)
DHAKA = timezone(OFFSET, "Asia/Dhaka")
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def now() -> datetime:
    return datetime.now(timezone.utc)


def local_to_utc(local_date: date | str, minute: int) -> datetime:
    d = parse_date(local_date) if isinstance(local_date, str) else local_date
    return datetime(d.year, d.month, d.day, tzinfo=timezone.utc) + timedelta(minutes=minute) - OFFSET


def to_local(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(DHAKA)


def local_date_of(dt: datetime) -> date:
    return to_local(dt).date()


def local_minute_of(dt: datetime) -> int:
    l = to_local(dt)
    return l.hour * 60 + l.minute


def today() -> date:
    return local_date_of(now())


def parse_date(s: str) -> date:
    return date.fromisoformat(s)


def safe_date(s: str | None, default: date | None = None) -> date | None:
    try:
        return date.fromisoformat(s) if s else default
    except ValueError:
        return default


def weekday_sun0(d: date) -> int:
    """0 = Sunday … 6 = Saturday (matches the days-of-week encoding used in price rules)."""
    return (d.weekday() + 1) % 7


def fmt_date(d: date | datetime | None) -> str:
    """DD MMM YYYY"""
    if d is None:
        return "—"
    if isinstance(d, datetime):
        d = local_date_of(d)
    return f"{d.day:02d} {MONTHS[d.month - 1]} {d.year}"


def fmt_minute(minute: int) -> str:
    m = minute % 1440
    h, mm = divmod(m, 60)
    suffix = "AM" if h < 12 else "PM"
    h12 = 12 if h % 12 == 0 else h % 12
    return f"{h12}:{mm:02d} {suffix}"


def fmt_time(dt: datetime | None) -> str:
    return fmt_minute(local_minute_of(dt)) if dt else "—"


def fmt_datetime(dt: datetime | None) -> str:
    return f"{fmt_date(dt)}, {fmt_time(dt)}" if dt else "—"


def fmt_range(a: datetime, b: datetime) -> str:
    return f"{fmt_time(a)} – {fmt_time(b)}"


def fmt_duration(minutes: int) -> str:
    h, m = divmod(max(0, int(minutes)), 60)
    if not h:
        return f"{m} min"
    return f"{h} hr {m} min" if m else f"{h} hr"


def hhmm(minute: int) -> str:
    m = minute % 1440
    return f"{m // 60:02d}:{m % 60:02d}"


def parse_hhmm(s: str) -> int:
    if not isinstance(s, str):
        raise ValueError("Invalid HH:MM time")
    h_str, sep, m_str = s.strip().partition(":")
    if not sep or not h_str.isdigit() or (m_str and not m_str.isdigit()):
        raise ValueError("Invalid HH:MM time")
    h, m = int(h_str), int(m_str or 0)
    if h > 24 or m >= 60 or (h == 24 and m > 0):
        raise ValueError("Time out of range")
    return h * 60 + m
