"""Values no form would send, tried on every route by the people allowed to use it."""

import copy
import random
import re

import pytest
from conftest import client_for
from fastapi.testclient import TestClient
from test_outsiders import API, SPEC, example, targets  # noqa: F401  (fixture)

from app.core import cache
from app.main import app

HOSTILE = [
    None,
    '',
    'a\x00b',
    {'$gt': ''},
    ['x'],
    -1,
    2**70,
    1e308,
    'x' * 5000,
    '<script>alert(1)</script>',
    '../../etc/passwd',
    '\u202e',
    '0001-01-01T00:00:00Z',
    '9999-12-31',
]
HOSTILE_IDS = ['%00', '$ne', 'x' * 3000, '%7B%7D', '..%2F..']
# Would end the session under test, or never answer
SKIPPED = {'/events', '/auth/logout', '/me', '/me/password'}
ON_PURPOSE = {('/contact', 503)}  # closed until a contact address is set
ROUNDS = 5


@pytest.fixture(scope='module')
def people(targets):  # noqa: F811
    clients = [
        client_for(f'{name}@healthbridge.demo')
        for name in ('patient', 'doctor', 'admin', 'frontdesk', 'nurse', 'lab')
    ]
    return [TestClient(app, cookies=c.cookies, raise_server_exceptions=False) for c in clients]


def places(value, path=()):
    """Every spot in a body where something hostile could go."""
    yield path
    inside = value.items() if isinstance(value, dict) else enumerate(value) if isinstance(value, list) else ()
    for key, item in inside:
        yield from places(item, (*path, key))


def spoil(body, pick: random.Random):
    path = pick.choice(list(places(body)))
    if not path:
        return pick.choice(HOSTILE)
    body = copy.deepcopy(body)
    at = body
    for key in path[:-1]:
        at = at[key]
    at[path[-1]] = pick.choice(HOSTILE)
    return body


def whole(schema: dict, ids: dict) -> dict:
    """Like `example`, with the optional fields filled in as well."""
    fields = SPEC['components']['schemas'][schema['$ref'].rsplit('/', 1)[1]].get('properties', {})
    return {name: example(field, ids, name) for name, field in fields.items()}


@pytest.mark.parametrize('round_', range(ROUNDS))
def test_no_route_breaks(round_, people, targets):  # noqa: F811
    pick = random.Random(round_)  # the same values every time, so a failure can be repeated
    broken = {}
    for path, methods in SPEC['paths'].items():
        short = path.removeprefix(API)
        if short in SKIPPED:
            continue
        kind = short.split('/')[1]
        for method, details in methods.items():
            for name in cache.r().scan_iter(match='hb:rl:*'):
                cache.r().delete(name)
            bad_id = pick.random() < 0.15
            url = re.sub(
                r'\{(\w+)\}',
                lambda m, bad_id=bad_id, kind=kind: (
                    pick.choice(HOSTILE_IDS)
                    if bad_id
                    else targets.get(f'{kind}/{m[1]}') or targets.get(m[1], 'x' * 24)
                ),
                path,
            )
            query = {
                q['name']: str(pick.choice(HOSTILE))
                for q in details.get('parameters', [])
                if q['in'] == 'query'
            }
            json = details.get('requestBody', {}).get('content', {}).get('application/json')
            body = spoil(whole(json['schema'], targets), pick) if json and '$ref' in json['schema'] else None
            answer = pick.choice(people).request(method.upper(), url, params=query, json=body)
            if answer.status_code >= 500 and (short, answer.status_code) not in ON_PURPOSE:
                broken[f'{method.upper()} {short}'] = (answer.status_code, query, str(body)[:200])
    assert broken == {}


def test_searching_for_a_pattern_finds_only_that_text(people):
    doctor = people[1]
    assert doctor.get(f'{API}/search', params={'q': 'asha'}).json()['patients']
    for term in ('.*', '^A', 'a\x00sha.', '(a+)+$'):
        assert doctor.get(f'{API}/search', params={'q': term}).json()['patients'] == []


@pytest.mark.parametrize('day', ['0001-01-01', '9999-12-31'])
def test_a_day_outside_the_calendar_is_refused_politely(people, day):
    for path in ('/desk/day', '/queue'):
        assert people[3].get(f'{API}{path}', params={'day': day}).status_code in (200, 422)
