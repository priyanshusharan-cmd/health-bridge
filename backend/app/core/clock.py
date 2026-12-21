"""Calendar dates as people at the clinic see them. The server's own clock usually runs in UTC."""

from datetime import date, datetime
from zoneinfo import ZoneInfo

from .config import get_settings


def zone(name: str | None = None) -> ZoneInfo:
    return ZoneInfo(name or get_settings().default_timezone)


def today(name: str | None = None) -> date:
    return datetime.now(zone(name)).date()
