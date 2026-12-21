"""Every route that names something is tried by people who have nothing to do with it.

The routes come from the API's own description, so a new one is attacked here from the day it is added.
"""

import re

import pytest
from conftest import client_for, register
from test_clinic import join

from app.core import db
from app.demo import CLINIC_ID, ensure
from app.main import app

API = '/api/v1'
ASHA, MEERA = 'demo-asha', 'demo-meera'
SPEC = app.openapi()

# Opened with a secret link instead of an account
BY_LINK = {'/invitations/lookup/{token}', '/board/{board_key}'}

# Bodies whose rules go beyond what the description can say
BODIES = {
    'TriageIn': {'note': 'Measured by an outsider'},
    'MedicationIn': {'name': 'Aspirin', 'dose': '75 mg', 'schedule': [1, 0, 0]},
    'MedicationUpdate': {'dose': '5 mg'},
    'RecordUpdate': {'title': 'Renamed by an outsider', 'reason': 'No reason'},
    'TaskUpdate': {'done': True},
    'VitalIn': {'type': 'weight', 'value': 60},
}


def operations() -> list[tuple[str, str, dict]]:
    found = []
    for path, methods in SPEC['paths'].items():
        short = path.removeprefix(API)
        if '{' in short and short not in BY_LINK:
            found += [(method.upper(), short, details) for method, details in methods.items()]
    return found


def one(collection: str, **query) -> str:
    row = db.db()[collection].find_one(query, {'_id': 1})
    assert row, f'nothing in {collection} to attack'
    return row['_id']


@pytest.fixture(scope='module')
def targets() -> dict[str, str]:
    """Real things in the demo clinic, by the name routes give them. Built afresh, since other tests change it."""
    db.db().organizations.update_one({'_id': CLINIC_ID}, {'$unset': {'demo_day': ''}})
    assert ensure()
    asha = client_for('patient@healthbridge.demo')
    asha.post(f'{API}/patients/{ASHA}/records', files={'file': ('report.txt', b'Haemoglobin 9.8 g/dL today')})
    _, stranger = register('clinic', clinic_name='Elsewhere')
    invitation = db.new_id()  # new each time, since every file that uses these targets adds one
    db.db().invitations.insert_one(
        {'_id': invitation, 'token_hash': invitation, 'clinician_id': stranger['id'], 'kind': 'staff'}
    )
    mine = {'patient_id': ASHA}
    ids = {
        'patient_id': ASHA,
        'clinician_id': MEERA,
        'staff_id': MEERA,
        'invitation_id': invitation,
        'session_id': one('sessions', user_id=ASHA)[:16],
        'job_id': one('upload_jobs', **mine),
        'task_id': one('care_tasks', **mine),
        'order_id': one('lab_orders', org_id=CLINIC_ID),
        'service_id': one('services', org_id=CLINIC_ID),
        'encounter_id': one('encounters', **mine),
        'appointment_id': one('appointments', **mine),
        'invoice_id': one('invoices', org_id=CLINIC_ID),
    }
    for name in ('allergies', 'medications', 'vitals'):
        ids[f'{name}/item_id'] = one(name, **mine)
    for name in ('briefs', 'conversations', 'instructions', 'records'):
        ids[f'{name[:-1]}_id'] = one(name, **mine)
    return ids


@pytest.fixture(scope='module')
def outsiders() -> dict:
    owner, _ = register('clinic', clinic_name='Outside Clinic')
    return {
        'visitor': client_for(),
        'patient': register()[0],
        'owner': owner,
        **{role: join(owner, role, f'Outside {role}')[0] for role in ('reception', 'nurse', 'lab')},
    }


def example(schema: dict, ids: dict, name: str = ''):
    """A valid value for this part of a request, using real ids where one is asked for."""
    if '$ref' in schema:
        kind = schema['$ref'].rsplit('/', 1)[1]
        return BODIES.get(kind) or example(SPEC['components']['schemas'][kind], ids)
    if 'anyOf' in schema:
        return example(schema['anyOf'][0], ids, name)
    if name in ids:
        return ids[name]
    if name.rstrip('s') in ids and schema.get('type') == 'array':
        return [ids[name.rstrip('s')]]
    if 'enum' in schema or 'const' in schema:
        return schema.get('const') or schema['enum'][0]
    match schema.get('type'):
        case 'object':
            wanted = schema.get('required', [])
            return {k: example(v, ids, k) for k, v in schema.get('properties', {}).items() if k in wanted}
        case 'array':
            return [example(schema['items'], ids)] * max(schema.get('minItems', 0), 1)
        case 'integer' | 'number':
            return max(schema.get('minimum', 1), schema.get('exclusiveMinimum', 0) + 1)
        case 'boolean':
            return True
    if schema.get('format') == 'date-time':
        return '2031-01-06T10:00:00Z'
    if schema.get('format') == 'date':
        return '2031-01-06'
    return {'email': 'outsider@example.com', 'phone': '9876543210', 'code': 'X-1'}.get(
        name, 'Text from an outsider'
    )


def attempt(client, method: str, path: str, details: dict, ids: dict):
    kind = path.split('/')[1]
    url = re.sub(r'\{(\w+)\}', lambda m: ids.get(f'{kind}/{m[1]}') or ids[m[1]], path)
    content = details.get('requestBody', {}).get('content', {})
    if 'multipart/form-data' in content:
        return client.request(
            method, API + url, files={'file': ('a.txt', b'Planted by an outsider, not a report')}
        )
    body = content.get('application/json')
    return client.request(method, API + url, json=example(body['schema'], ids) if body else None)


@pytest.mark.parametrize('who', ['visitor', 'patient', 'owner', 'reception', 'nurse', 'lab'])
def test_no_route_answers_an_outsider(who, outsiders, targets):
    refused = {401} if who == 'visitor' else {403, 404}
    answers = {
        f'{method} {path}': attempt(outsiders[who], method, path, details, targets).status_code
        for method, path, details in operations()
    }
    assert len(answers) > 80
    assert {route: status for route, status in answers.items() if status not in refused} == {}


def test_the_targets_are_real(targets):
    """Otherwise "not found" above would prove nothing: the right person can open every one of them."""
    people = [
        client_for(f'{name}@healthbridge.demo') for name in ('patient', 'doctor', 'admin', 'frontdesk', 'lab')
    ]
    for method, path, details in operations():
        if method == 'GET':
            answers = [attempt(person, method, path, details, targets).status_code for person in people]
            assert 200 in answers, (path, answers)
