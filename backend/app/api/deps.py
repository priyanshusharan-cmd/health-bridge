"""Dependencies the routes share: who is asking, and whether their role covers the task."""

from __future__ import annotations

from fastapi import Depends, Request

from ..core import permissions
from ..core.errors import AppError, forbidden
from . import sessions


def setup_path(request: Request) -> bool:
    path = request.url.path.rstrip('/')
    return (path.endswith('/api/v1/me') and request.method == 'GET') or '/api/v1/me/two-step' in path


def current_user(request: Request) -> dict:
    hashed = sessions.session_hash(request)
    if not hashed:
        raise AppError(401, 'Sign in to continue.', 'unauthenticated')
    user_id = sessions.session_owner(hashed)
    if not user_id:
        raise AppError(401, 'Your session has ended. Sign in again.', 'unauthenticated')
    user = sessions.load_user(user_id)
    if not user:
        raise AppError(401, 'Your account is no longer available.', 'unauthenticated')
    if user['two_step_required'] and not user['two_step'] and not setup_path(request):
        raise AppError(
            403, 'Your clinic asks staff to use two-step sign-in. Set it up to continue.', 'two_step_setup'
        )
    request.state.user = user
    return user


def clinician(user: dict = Depends(current_user)) -> dict:
    if user['role'] != 'clinician':
        raise forbidden('Only clinicians can do this.')
    return user


def patient(user: dict = Depends(current_user)) -> dict:
    if user['role'] != 'patient':
        raise forbidden('Only patients can do this.')
    return user


def allow(area: str):
    """Dependency: a staff member of a clinic whose role covers this area."""

    def check(user: dict = Depends(current_user)) -> dict:
        if not user.get('organization') or not permissions.has(user, area):
            raise forbidden('Your role does not include this. Ask your clinic administrator.')
        return user

    return check


def org_id(user: dict) -> str:
    if not user.get('organization'):
        raise forbidden('Your account is not part of a clinic.')
    return user['organization']['id']
