"""Keeps docs/api-reference.md equal to the routes. Write it again with:

UPDATE_DOCS=1 python -m pytest backend/tests/test_api_reference.py
"""

import os
from pathlib import Path

from fastapi.routing import APIRoute

from app.api import deps
from app.main import API, ROUTES

FILE = Path(__file__).resolve().parents[2] / 'docs' / 'api-reference.md'
INTRO = f"""# API reference

Every route, with who may call it. Paths start with `{API}`. [How the API works](api.md) explains signing in, errors and
live updates. This page is written from the code by `backend/tests/test_api_reference.py`.

“Signed in” routes also check that the record is the caller's own, or belongs to a patient or clinic they work with.
"""
WHO = {deps.clinician: 'Doctor', deps.patient: 'Patient', deps.current_user: 'Signed in'}


def dependencies(dependant):
    for d in dependant.dependencies:
        yield d.call
        yield from dependencies(d)


def access(route: APIRoute) -> str:
    calls = list(dependencies(route.dependant))
    areas = [c.__closure__[0].cell_contents for c in calls if c.__qualname__.startswith('allow.')]
    if areas:
        return f'Staff: {areas[0]}'
    return next((who for call, who in WHO.items() if call in calls), 'Anyone')


def purpose(route: APIRoute) -> str:
    text = (route.summary or route.endpoint.__doc__ or route.name.replace('_', ' ').capitalize()).strip()
    return ' '.join(text.split('\n\n')[0].split()).rstrip('.').replace('|', '\\|')


def reference() -> str:
    parts = [INTRO]
    groups: dict[str, list[APIRoute]] = {}
    for module in ROUTES:
        for route in module.router.routes:
            if isinstance(route, APIRoute):
                groups.setdefault(str(module.router.tags[0]), []).append(route)
    for name, routes in groups.items():
        rows = [f'| `{min(r.methods)} {r.path}` | {purpose(r)} | {access(r)} |' for r in routes]
        parts.append(
            f'## {name[0].upper()}{name[1:]}\n\n| Route | Purpose | Who |\n| --- | --- | --- |\n'
            + '\n'.join(rows)
            + '\n'
        )
    return '\n'.join(parts)


def test_the_reference_lists_every_route():
    text = reference()
    if os.getenv('UPDATE_DOCS'):
        FILE.write_text(text)
    assert FILE.read_text() == text, 'Routes changed. Run this test with UPDATE_DOCS=1 and commit the page.'
