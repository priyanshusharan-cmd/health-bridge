"""Calendar dates as people at the clinic see them. The server's own clock usually runs in UTC."""

from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from .config import get_settings


def zone(name: str | None = None) -> ZoneInfo:
    return ZoneInfo(name or get_settings().default_timezone)


def today(name: str | None = None) -> date:
    return datetime.now(zone(name)).date()


def day_span(first: date, tz: ZoneInfo, days: int = 1) -> tuple[datetime, datetime]:
    """The moments these days begin and end on the clinic's clock."""
    begin, end = (datetime.combine(d, time.min, tz) for d in (first, first + timedelta(days=days)))
    return begin.astimezone(UTC), end.astimezone(UTC)


def written(when: datetime, name: str | None = None) -> str:
    """A date to read inside a sentence: 9 Dec 2026."""
    local = when.astimezone(zone(name))
    return f'{local.day} {local:%b %Y}'
