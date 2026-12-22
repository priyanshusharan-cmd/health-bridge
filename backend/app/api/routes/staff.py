"""The clinic's staff: invitations, roles and access."""

from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from pydantic import BaseModel, Field

from ...core import audit, db, permissions
from ...core.errors import AppError, conflict, not_found
from ...core.ratelimit import hit
from ...services import invitations, mail, scheduling, two_step
from ..deps import allow, org_id
from ..fields import Email, StaffRole
from ..invite_links import share
from ..sessions import end_all_sessions, forget_user

router = APIRouter(prefix='/staff', tags=['staff'])


class StaffEdit(BaseModel):
    role: StaffRole
    department: str = Field(default='', max_length=60)
    is_admin: bool = False


class StaffInvite(StaffEdit):
    email: Email
    name: str = Field(min_length=2, max_length=100)


def staff_view(u: dict) -> dict:
    return db.serialize(
        {
            '_id': u['_id'],
            'name': u['name'],
            'initials': u.get('initials', ''),
            'email': u.get('email'),
            'role': u['role'],
            'department': u.get('department', ''),
            'specialty': u.get('specialty', ''),
            'is_admin': bool(u.get('is_admin')),
            'status': u.get('status', 'active'),
            'last_login_at': u.get('last_login_at'),
            'two_step': bool(u.get('two_step')),
            'created_at': u['created_at'],
        }
    )


@router.get('', summary='Staff and open invitations')
def list_staff(user=Depends(allow('staff'))):
    rows = (
        db.db()
        .users.find(
            {'organization_id': org_id(user), 'role': {'$ne': 'patient'}, 'status': {'$ne': 'closed'}}
        )
        .sort('name', 1)
    )
    pending = (
        db.db()
        .invitations.find(
            {
                'organization_id': org_id(user),
                'kind': 'staff',
                'accepted_by': None,
                'revoked_at': None,
                'expires_at': {'$gt': db.now()},
            }
        )
        .sort('created_at', -1)
    )
    return {
        'staff': [staff_view(u) for u in rows],
        'invited': [
            db.serialize(
                {
                    '_id': i['_id'],
                    'name': i['name'],
                    'email': i['email'],
                    'role': i['role'],
                    'department': i.get('department', ''),
                    'expires_at': i['expires_at'],
                }
            )
            for i in pending
        ],
    }


@router.post('/invitations', summary='Invite a staff member', status_code=201)
def invite_staff(
    body: StaffInvite, request: Request, background: BackgroundTasks, user=Depends(allow('staff'))
):
    hit('invite', user['id'])
    row, token = invitations.create_staff(user, **body.model_dump())
    audit.record_clinic(user, 'Staff invited', f'{body.name} as {permissions.ROLE_LABEL[body.role]}')
    return {'id': row['_id'], **share(row, token, user, request, background)}


@router.delete('/invitations/{invitation_id}', summary='Cancel a staff invitation')
def revoke_staff_invitation(invitation_id: str, user=Depends(allow('staff'))):
    done = db.db().invitations.update_one(
        {'_id': invitation_id, 'organization_id': org_id(user), 'kind': 'staff', 'accepted_by': None},
        {'$set': {'revoked_at': db.now()}},
    )
    if not done.matched_count:
        raise not_found('That invitation')
    return {'ok': True}


def colleague(user: dict, staff_id: str) -> dict:
    row = db.db().users.find_one(
        {
            '_id': staff_id,
            'organization_id': org_id(user),
            'role': {'$ne': 'patient'},
            'status': {'$ne': 'closed'},
        }
    )
    if not row:
        raise not_found('That staff member')
    if user['is_demo']:
        raise AppError(
            403,
            'Staff changes are unavailable in the demo clinic. Create a clinic account to manage your own staff.',
            'demo_locked',
        )
    return row


def keep_an_admin(user: dict, staff_id: str) -> None:
    others = db.db().users.count_documents(
        {
            'organization_id': org_id(user),
            'is_admin': True,
            '_id': {'$ne': staff_id},
            'status': {'$nin': ['deactivated', 'closed']},
        }
    )
    if not others:
        raise conflict(
            'This is the only administrator. Give someone else administrator access first.', 'last_admin'
        )


@router.put('/{staff_id}', summary='Change role, department or administrator')
def edit_staff(staff_id: str, body: StaffEdit, user=Depends(allow('staff'))):
    row = colleague(user, staff_id)
    admin = body.is_admin or body.role == 'admin'
    if row.get('is_admin') and not admin:
        keep_an_admin(user, staff_id)
    if (
        row['role'] == 'clinician'
        and body.role != 'clinician'
        and db.db().encounters.find_one({'clinician_id': staff_id, 'open': True}, {'_id': 1})
    ):
        raise conflict(f"{row['name']} still has patients waiting. Finish today's queue first.")
    db.db().users.update_one(
        {'_id': staff_id},
        {'$set': {'role': body.role, 'department': body.department.strip(), 'is_admin': admin}},
    )
    invitations.withdraw_from(staff_id, permissions.grants({'role': body.role, 'is_admin': admin}))
    if row['role'] == 'clinician' and body.role != 'clinician':
        scheduling.stop_seeing_patients(row, by=user)
    forget_user(staff_id)
    audit.record_clinic(
        user,
        'Staff access changed',
        f'{row["name"]}: {permissions.ROLE_LABEL[body.role]}{", administrator" if admin and body.role != "admin" else ""}',
    )
    return staff_view(db.db().users.find_one({'_id': staff_id}))


@router.post('/{staff_id}/deactivate', summary='Remove access and sign out everywhere')
def deactivate(staff_id: str, user=Depends(allow('staff'))):
    row = colleague(user, staff_id)
    if staff_id == user['id']:
        raise conflict('You cannot deactivate your own account.')
    if row.get('is_admin'):
        keep_an_admin(user, staff_id)
    if db.db().encounters.find_one({'clinician_id': staff_id, 'open': True}, {'_id': 1}):
        raise conflict(f"{row['name']} still has patients waiting. Finish today's queue first.")
    db.db().users.update_one({'_id': staff_id}, {'$set': {'status': 'deactivated'}})
    invitations.withdraw_from(staff_id)
    end_all_sessions(staff_id)
    two_step.forget_devices(staff_id)
    forget_user(staff_id)
    cancelled = scheduling.stop_seeing_patients(row, by=user)
    audit.record_clinic(user, 'Staff deactivated', row['name'])
    return {'ok': True, 'cancelled_visits': cancelled}


@router.post('/{staff_id}/reset-two-step')
def reset_two_step(staff_id: str, background: BackgroundTasks, user=Depends(allow('staff'))):
    """For someone who lost their phone and recovery codes. They set it up again at the next sign-in."""
    row = colleague(user, staff_id)
    if staff_id == user['id']:
        raise conflict('Use Settings for your own account.')
    if not row.get('two_step'):
        raise conflict(f'{row["name"]} does not use two-step sign-in.')
    two_step.turn_off(staff_id)
    end_all_sessions(staff_id)
    forget_user(staff_id)
    audit.record_clinic(user, 'Two-step sign-in reset', row['name'])
    background.add_task(
        mail.notice,
        row.get('email'),
        'Your clinic administrator removed two-step sign-in from your account so you can set it up on a new phone.',
    )
    return {'ok': True}


@router.post('/{staff_id}/reactivate', summary='Give access back')
def reactivate(staff_id: str, user=Depends(allow('staff'))):
    row = colleague(user, staff_id)
    db.db().users.update_one({'_id': staff_id}, {'$set': {'status': 'active'}})
    audit.record_clinic(user, 'Staff reactivated', row['name'])
    return {'ok': True}
