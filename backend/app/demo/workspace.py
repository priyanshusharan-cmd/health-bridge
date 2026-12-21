"""Builds the demo clinic, opens its roles, and rebuilds it every day.

A fresh build each day keeps the visits current and clears whatever the last visitors changed. Only demo
accounts and the demo clinic are ever touched.
"""

from __future__ import annotations

import contextlib
import logging
import secrets
from datetime import datetime, timedelta

from gridfs.errors import NoFile

from ..core import cache, clock, db
from ..core.config import get_settings
from ..core.errors import AppError
from ..core.people import person
from ..core.permissions import ROLE_LABEL
from ..core.security import hash_password, initials
from ..services import clinic
from ..services.scheduling import free_slots
from . import activity, charts
from .batch import Batch
from .people import (
    ARJUN,
    ASHA,
    CLINIC_ID,
    CLINIC_NAME,
    FARHAN,
    MEERA,
    OPENS,
    PATIENTS,
    RITU,
    STAFF,
    signed,
)
from .timeline import Timeline

log = logging.getLogger('healthbridge.demo')

REBUILD_SECONDS = 60
VISIT_MINUTES = 20
ROOMS = {
    MEERA: {
        'location': f'{CLINIC_NAME} · Room 204, Indiranagar',
        'video': True,
        'windows': [(d, '09:30', '13:30') for d in range(6)] + [(d, '16:00', '19:00') for d in (0, 2, 4)],
    },
    ARJUN: {
        'location': f'{CLINIC_NAME} · Room 206, Indiranagar',
        'video': False,
        'windows': [(d, '10:00', '14:00') for d in range(6)],
    },
}
# Everything a patient or the clinic can leave behind, by the field that says whose it is
OF_PATIENTS = (
    'intakes',
    'records',
    'upload_jobs',
    'briefs',
    'conversations',
    'messages',
    'instructions',
    'care_tasks',
    'medications',
    'allergies',
    'vitals',
    'appointments',
    'audit',
)
OF_CLINIC = ('org_patients', 'services', 'encounters', 'lab_orders', 'invoices', 'access_log', 'org_audit')


def roles() -> list[dict]:
    """The roles a visitor can open, in the order to show them."""
    if not get_settings().demo_enabled:
        return []
    return [
        {'role': role, 'label': ROLE_LABEL[role], 'name': signed(uid)['name']} for role, uid in OPENS.items()
    ]


def open_as(role: str) -> str:
    """The account this role opens, with the clinic rebuilt first if it is from an earlier day."""
    if not get_settings().demo_enabled:
        raise AppError(404, 'The demo clinic is not available here.', 'demo_off')
    ensure()
    user_id = OPENS[role]
    if not db.db().users.find_one({'_id': user_id}, {'_id': 1}):
        raise AppError(503, 'The demo clinic is being prepared. Try again in a moment.', 'demo_preparing')
    return user_id


def ensure() -> bool:
    """Build the demo clinic, or rebuild it when the last build is from an earlier day."""
    if not get_settings().demo_enabled:
        return False
    today = clock.today().isoformat()
    if db.db().organizations.find_one({'_id': CLINIC_ID, 'demo_day': today}, {'_id': 1}):
        return False
    # One process rebuilds; the others carry on and see the new data when it is done.
    lock = cache.key('lock', 'demo')
    if not cache.r().set(lock, '1', nx=True, ex=REBUILD_SECONDS):
        return False
    try:
        clear()
        build(today)
    finally:
        cache.delete(lock)
    return True


def build(today: str) -> None:
    log.info('building the demo clinic')
    t, batch = Timeline(), Batch()
    _clinic(today)
    _accounts(batch, t)
    services = {s['code']: s for s in db.db().services.find({'org_id': CLINIC_ID})}
    charts.fill(batch, t)
    activity.fill(batch, t, services)
    _notifications(batch, t)
    batch.write()
    charts.prepare_briefs(t)
    _appointments(t)


def _clinic(today: str) -> None:
    clinic.create_org(CLINIC_NAME, 'Bengaluru', RITU, org_id=CLINIC_ID)
    db.db().organizations.update_one(
        {'_id': CLINIC_ID},
        {
            '$set': {
                'address': '14, 12th Main, Indiranagar, Bengaluru 560038',
                'phone': '+91 80 4123 5500',
                'registration_no': 'Demo clinic, not registered',
                'departments': sorted({who.department for who in STAFF}),
                'demo_day': today,
            }
        },
    )
    db.db().services.insert_one(
        {
            '_id': db.new_id(),
            'org_id': CLINIC_ID,
            'code': activity.CONSULT_FEE[ARJUN],
            'name': 'Orthopaedic consultation',
            'category': 'consultation',
            'price': 80000,
            'clinician_id': ARJUN,
            'analytes': [],
            'active': True,
            'created_at': db.now(),
        }
    )


def _accounts(batch: Batch, t: Timeline) -> None:
    # A password no one knows: demo accounts are opened from the sign-in page and never signed in to.
    unusable = hash_password(secrets.token_urlsafe(32))
    shared = {
        'password_hash': unusable,
        'status': 'active',
        'organization_id': CLINIC_ID,
        'is_demo': True,
    }
    for who in STAFF:
        batch.add(
            'users',
            {
                '_id': who.id,
                'email': who.email,
                'name': who.name,
                'initials': initials(who.name),
                'role': who.role,
                'is_admin': who.is_admin,
                'department': who.department,
                'specialty': who.specialty,
                'language': 'en',
                'phone': '',
                'created_at': t.ago(days=200),
                **shared,
            },
        )
    for who in PATIENTS:
        joined = t.ago(days=60)
        batch.add(
            'users',
            {
                '_id': who.id,
                'email': who.email,
                'name': who.name,
                'initials': initials(who.name),
                'role': 'patient',
                'language': who.language,
                'phone': who.phone,
                'phone_digits': clinic.digits(who.phone),
                'date_of_birth': who.born,
                'sex': who.sex,
                'clinical_rev': 0,
                'created_at': joined,
                **shared,
            },
        )
        batch.care_team.add((MEERA, who.id))
        activity.register(batch, who.id, joined)
    for doctor_id, room in ROOMS.items():
        batch.add(
            'availability',
            {
                '_id': doctor_id,
                'timezone': get_settings().default_timezone,
                'slot_minutes': VISIT_MINUTES,
                'in_person': True,
                'updated_at': t.now,
                **room,
                'windows': [{'weekday': d, 'start': start, 'end': end} for d, start, end in room['windows']],
            },
        )
    for action, detail, days in (
        ('Staff invited', f'{signed(ARJUN)["name"]} as Doctor', 41),
        ('Service added', 'Orthopaedic consultation · ₹800', 40),
        ('Clinic profile updated', CLINIC_NAME, 12),
    ):
        batch.add(
            'org_audit',
            {
                'org_id': CLINIC_ID,
                'actor': person(signed(RITU)),
                'action': action,
                'detail': detail,
                'at': t.ago(days=days),
            },
        )


def _notifications(batch: Batch, t: Timeline) -> None:
    doctor = signed(MEERA)['name']
    for user_id, kind, title, body, patient_id, link, at in (
        (
            MEERA,
            'message',
            f'{signed(FARHAN)["name"]}: Timing of tablets',
            charts.FARHAN_QUESTION,
            FARHAN,
            '/messages',
            t.ago(minutes=42),
        ),
        (
            MEERA,
            'brief.ready',
            f'{signed(ASHA)["name"]}’s brief is ready to review',
            'Sources disagree about allergies.',
            ASHA,
            f'/patients/{ASHA}/brief',
            t.ago(hours=2),
        ),
        (
            ASHA,
            'task',
            f'{doctor} added a task for you',
            'Bring your earlier reports to the visit',
            ASHA,
            '/care-plan',
            t.ago(days=1),
        ),
    ):
        batch.add(
            'notifications',
            {
                'user_id': user_id,
                'kind': kind,
                'title': title,
                'body': body,
                'patient_id': patient_id,
                'link': link,
                'read_at': None,
                'created_at': at,
            },
        )


def _next_visits(count: int) -> list[datetime]:
    """Real open slots: up to three on the first clinic day, then one a day after that."""
    by_day: dict = {}
    for slot in free_slots(MEERA, days=14, lead_minutes=45):
        by_day.setdefault(slot.astimezone(clock.zone()).date(), []).append(slot)
    first, *later = [by_day[day] for day in sorted(by_day)]
    return [*first[::3][:3], *(slots[min(2, len(slots) - 1)] for slots in later)][:count]


def _appointments(t: Timeline) -> None:
    db.db().appointments.insert_many(
        [
            {
                '_id': f'{who.id}-visit',
                'patient_id': who.id,
                'org_id': CLINIC_ID,
                'clinician_id': MEERA,
                'starts_at': starts,
                'ends_at': starts + timedelta(minutes=VISIT_MINUTES),
                'mode': who.mode,
                'location': 'Video call' if who.mode == 'video' else ROOMS[MEERA]['location'],
                'reason': who.reason,
                'status': 'booked',
                'booked_by': signed(who.id),
                'created_at': t.ago(days=3),
                'cancelled': None,
            }
            for who, starts in zip(PATIENTS, _next_visits(len(PATIENTS)), strict=False)
        ]
    )


def clear() -> None:
    """Remove the demo clinic, its accounts and everything visitors added to them."""
    database = db.db()
    ids = [u['_id'] for u in database.users.find({'is_demo': True}, {'_id': 1})]
    ours, theirs = {'$in': ids}, {'patient_id': {'$in': ids}}
    records = list(database.records.find(theirs, {'file_id': 1}))
    for record in records:
        if record.get('file_id'):
            with contextlib.suppress(NoFile):
                db.files().delete(record['file_id'])
    database.record_versions.delete_many({'record_id': {'$in': [r['_id'] for r in records]}})
    for name in OF_PATIENTS:
        database[name].delete_many(theirs)
    for name in OF_CLINIC:
        database[name].delete_many({'org_id': CLINIC_ID})
    database.counters.delete_many({'_id': {'$regex': f':{CLINIC_ID}(:|$)'}})
    database.appointments.delete_many({'clinician_id': ours})
    database.care_team.delete_many({'$or': [theirs, {'clinician_id': ours}]})
    database.notifications.delete_many({'user_id': ours})
    database.sessions.delete_many({'user_id': ours})
    database.invitations.delete_many({'clinician_id': ours})
    database.availability.delete_many({'_id': ours})
    database.organizations.delete_one({'_id': CLINIC_ID})
    database.users.delete_many({'_id': ours})
    if ids:
        cache.delete(*[cache.key('user', uid) for uid in ids])
