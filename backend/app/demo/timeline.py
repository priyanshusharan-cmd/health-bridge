"""Moments counted back from now, so the demo never goes stale."""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta

from ..core import clock, db

SUNDAY = 6


class Timeline:
    def __init__(self):
        self.now = db.now()
        self.zone = clock.zone()

    def ago(self, **span: float) -> datetime:
        return self.now - timedelta(**span)

    @property
    def iso_today(self) -> str:
        return self.now.astimezone(self.zone).date().isoformat()

    def day(self, days_ago: int) -> date:
        """The date that many days ago; the clinic is closed on Sunday, so the Saturday before instead."""
        day = self.now.astimezone(self.zone).date() - timedelta(days=days_ago)
        return day - timedelta(days=1) if day.weekday() == SUNDAY else day

    def at(self, days_ago: int, hour: int, minute: int = 0) -> datetime:
        """That day at this time on the clinic's clock."""
        return datetime.combine(self.day(days_ago), time(hour, minute), self.zone).astimezone(UTC)

    # The three ways laboratories and hospitals write a date
    def iso(self, days_ago: int) -> str:
        return self.day(days_ago).isoformat()

    def slashed(self, days_ago: int) -> str:
        return self.day(days_ago).strftime('%d/%m/%Y')

    def spelled(self, days_ago: int) -> str:
        return self.day(days_ago).strftime('%d %b %Y')
