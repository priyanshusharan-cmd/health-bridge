"""Visits, waiting times and money for an administrator."""

from __future__ import annotations

import statistics
from collections import Counter
from datetime import date, datetime, timedelta
from typing import NamedTuple
from zoneinfo import ZoneInfo

from ..core import cache, clock, db
from . import billing, clinic

CACHE_SECONDS = 45  # every open screen asks again when something changes
TOP_SERVICES = 8


class Period(NamedTuple):
    org_id: str
    zone: ZoneInfo
    first: date
    last: date

    @property
    def begins(self) -> datetime:
        return clock.day_span(self.first, self.zone)[0]

    @property
    def days(self) -> list[str]:
        return [
            (self.first + timedelta(days=i)).isoformat() for i in range((self.last - self.first).days + 1)
        ]


def summary(organization_id: str, days: int) -> dict:
    name = cache.key('report', organization_id, days)
    if cached := cache.get_json(name):
        return cached
    zone = clinic.clinic_zone(clinic.org_or_404(organization_id))
    last = datetime.now(zone).date()
    period = Period(organization_id, zone, last - timedelta(days=days - 1), last)
    registered = {'org_id': organization_id}
    report = {
        'days': days,
        'from': period.first.isoformat(),
        'to': period.last.isoformat(),
        **_visits(period),
        'money': _money(period),
        'services': _services(period),
        'patients': db.db().org_patients.count_documents(registered),
        'new_patients': db.db().org_patients.count_documents(
            {**registered, 'created_at': {'$gte': period.begins}}
        ),
    }
    cache.set_json(name, report, CACHE_SECONDS)
    return report


def _minutes(start: datetime | None, end: datetime | None) -> float | None:
    return (end - start).total_seconds() / 60 if start and end else None


def _median(values: list[float | None]) -> int | None:
    known = [v for v in values if v is not None]
    return round(statistics.median(known)) if known else None


def _visits(period: Period) -> dict:
    rows = list(
        db.db().encounters.find(
            {'org_id': period.org_id, 'day': {'$gte': period.first.isoformat()}},
            dict.fromkeys(
                ('day', 'status', 'kind', 'clinician', 'arrived_at', 'started_at', 'completed_at'), 1
            ),
        )
    )
    seen = [r for r in rows if r['status'] == 'completed']
    left = [r for r in rows if r['status'] == 'left']
    seen_on, left_on = Counter(r['day'] for r in seen), Counter(r['day'] for r in left)
    by_doctor: dict[str, list[dict]] = {}
    for row in rows:
        by_doctor.setdefault(row['clinician']['id'], []).append(row)
    doctors = [
        {
            'name': own[-1]['clinician']['name'],
            'seen': sum(r['status'] == 'completed' for r in own),
            'median_wait': _median([_minutes(r['arrived_at'], r['started_at']) for r in own]),
        }
        for own in by_doctor.values()
    ]
    return {
        'visits': {
            'seen': len(seen),
            'left': len(left),
            'no_show': db.db().appointments.count_documents(
                {
                    'clinician_id': {'$in': clinic.staff_ids(period.org_id)},
                    'status': 'no_show',
                    'starts_at': {'$gte': period.begins},
                }
            ),
            'walk_in': sum(r['kind'] == 'walk_in' for r in rows),
            'total': len(rows),
            'by_day': [{'day': day, 'seen': seen_on[day], 'left': left_on[day]} for day in period.days],
        },
        'median_wait': _median([_minutes(r['arrived_at'], r['started_at']) for r in rows]),
        'median_consult': _median([_minutes(r['started_at'], r['completed_at']) for r in seen]),
        'doctors': sorted(doctors, key=lambda d: -d['seen']),
    }


def _money(period: Period) -> dict:
    local_day = {
        '$dateToString': {'date': '$payments.at', 'format': '%Y-%m-%d', 'timezone': str(period.zone)}
    }
    by_method = billing.received(period.org_id, period.begins)
    due = billing.outstanding(period.org_id)
    return {
        'by_method': by_method,
        'by_day': billing.received(period.org_id, period.begins, by=local_day),
        'collected': sum(r['amount'] for r in by_method),
        'due': due['amount'],
        'due_count': due['count'],
    }


def _services(period: Period) -> list[dict]:
    billed = {'org_id': period.org_id, 'created_at': {'$gte': period.begins}, 'status': {'$ne': 'void'}}
    rows = db.db().invoices.aggregate(
        [
            {'$match': billed},
            {'$unwind': '$items'},
            {
                '$group': {
                    '_id': '$items.name',
                    'count': {'$sum': '$items.quantity'},
                    'amount': {'$sum': '$items.amount'},
                }
            },
            {'$sort': {'amount': -1, '_id': 1}},
            {'$limit': TOP_SERVICES},
        ]
    )
    return [{'name': r['_id'], 'count': r['count'], 'amount': r['amount']} for r in rows]
