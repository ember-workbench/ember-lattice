"""The checks of single values: strings, dates and numbers, as JavaScript holds them."""

from __future__ import annotations

import math
import re
from datetime import UTC, datetime, timedelta

_ISO_DATE = re.compile(
    r"([0-9]{4})-([0-9]{2})-([0-9]{2})"
    r"(?:T([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:\.([0-9]{1,9}))?)?(Z|[+-][0-9]{2}:[0-9]{2})?)?"
)
_MAX_SAFE = 2**53 - 1
_SURROGATE = re.compile("[\ud800-\udfff]")


def bad_string(s: str) -> bool:
    """True when the string holds U+0000 or a lone UTF-16 surrogate. A surrogate pair is valid."""
    if "\x00" in s:
        return True
    if not _SURROGATE.search(s):
        return False
    try:
        s.encode("utf-16-le", "surrogatepass").decode("utf-16-le")
    except UnicodeDecodeError:
        return True
    return False


def utf16_len(s: str) -> int:
    """The JavaScript `length` of a string."""
    return len(s.encode("utf-16-le", "surrogatepass")) // 2


def _days_in_month(year: int, month: int) -> int:
    if month == 2:
        leap = year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)
        return 29 if leap else 28
    return 30 if month in (4, 6, 9, 11) else 31


def _date_exists(year: int, month: int, day: int) -> bool:
    return year >= 1 and 1 <= month <= 12 and 1 <= day <= _days_in_month(year, month)


def _time_exists(hour: int, minute: int, second: int, fraction: int) -> bool:
    """Hour 24 is only the end of the day."""
    if hour == 24:
        return minute == second == fraction == 0
    return hour < 24 and minute < 60 and second < 60


def _offset_minutes(zone: str | None) -> int | None:
    """The offset of a zone (`Z`, `+02:00` or none), or None when it does not exist."""
    if not zone or zone == "Z":
        return 0
    hours, minutes = int(zone[1:3]), int(zone[4:6])
    if hours > 23 or minutes > 59:
        return None
    return (hours * 60 + minutes) * (-1 if zone[0] == "-" else 1)


def parse_date(s: str) -> datetime | None:
    """An ISO 8601 date string as an aware UTC datetime, or None when it is not valid.

    Each field must exist on the calendar (leap years included). Hour 24 is only the end of the
    day (`24:00`, `24:00:00`, a zero fraction), which is the next midnight. The written year is
    0001 to 9999. A date-time without a zone is UTC. The time is truncated to milliseconds, as in
    JavaScript.
    """
    m = _ISO_DATE.fullmatch(s)
    if not m:
        return None
    *parts, fraction, zone = m.groups()
    fields = [int(p) if p else 0 for p in parts]
    offset = _offset_minutes(zone)
    if offset is None or not _fields_exist(fields, int(fraction or 0)):
        return None
    return _instant(fields, int((fraction or "")[:3].ljust(3, "0")), offset)


def _fields_exist(fields: list[int], fraction: int) -> bool:
    year, month, day, hour, minute, second = fields
    return _date_exists(year, month, day) and _time_exists(hour, minute, second, fraction)


def _instant(fields: list[int], milliseconds: int, offset: int) -> datetime:
    """The UTC instant. The day and the hour can be past the end: hour 24 is the next midnight."""
    year, month, day, hour, minute, second = fields
    try:
        return datetime(year, month, 1, tzinfo=UTC) + timedelta(
            days=day - 1,
            hours=hour,
            minutes=minute - offset,
            seconds=second,
            milliseconds=milliseconds,
        )
    except OverflowError:
        # shortcut: a zone offset moves the instant out of the years that Python holds; clamp it.
        # Only rows in the first or last hours of year 0001 or 9999 can compare wrong.
        return (datetime.min if year == 1 else datetime.max).replace(tzinfo=UTC)


def _js_int(x: int) -> int | float | None:
    if abs(x) <= _MAX_SAFE:
        return x
    try:
        return float(x)
    except OverflowError:
        return None


def json_number(x: object) -> int | float | None:
    """A finite JSON number, as JavaScript holds it. A bool is not a number."""
    if isinstance(x, bool):
        return None
    if isinstance(x, int):
        return _js_int(x)
    return x if isinstance(x, float) and math.isfinite(x) else None


def safe_int(x: object) -> int | None:
    n = json_number(x)
    if n is None or abs(n) > _MAX_SAFE or (isinstance(n, float) and not n.is_integer()):
        return None
    return int(n)
