"""Laboratory orders: ordered → collected → resulted → released, or cancelled before results."""

from __future__ import annotations

from ..core import audit, db, events
from ..core.errors import conflict, invalid
from ..core.people import author
from . import billing, clinic, clinical


def tell(order: dict, actor_id: str | None = None) -> None:
    events.publish(
        [*clinic.staff_ids(order['org_id']), order['patient_id']], 'lab.changed', {'order_id': order['_id']}
    )


def order_tests(encounter: dict, doctor: dict, service_ids: list[str], note: str, urgent: bool) -> list[dict]:
    services = [clinic.service_or_404(encounter['org_id'], sid, 'lab') for sid in dict.fromkeys(service_ids)]
    already = {
        o['service_id']
        for o in db.db().lab_orders.find(
            {'encounter_id': encounter['_id'], 'status': {'$ne': 'cancelled'}}, {'service_id': 1}
        )
    }
    repeat = [s['name'] for s in services if s['_id'] in already]
    if repeat:
        raise conflict(f'{", ".join(repeat)} already ordered for this visit.')
    now, rows = db.now(), []
    for s in services:
        rows.append(
            {
                '_id': db.new_id(),
                'org_id': encounter['org_id'],
                'patient_id': encounter['patient_id'],
                'encounter_id': encounter['_id'],
                'clinician_id': doctor['id'],
                'ordered_by': author(doctor),
                'service_id': s['_id'],
                'code': s['code'],
                'name': s['name'],
                'analytes': s.get('analytes', []),
                'note': note.strip(),
                'urgent': urgent,
                'accession': f'L{clinic.next_number("lab:" + encounter["org_id"]):06d}',
                'status': 'ordered',
                'ordered_at': now,
                'collected': None,
                'results': [],
                'comment': '',
                'resulted': None,
                'released': None,
                'record_id': None,
                'cancelled': None,
            }
        )
    with db.transaction() as session:
        db.db().lab_orders.insert_many(rows, session=session)
        billing.add_to_visit(
            encounter,
            doctor,
            [billing.line(s, ref=r['_id']) for s, r in zip(services, rows, strict=True)],
            session,
        )
        audit.record(
            encounter['patient_id'],
            doctor,
            'Tests ordered',
            ', '.join(s['name'] for s in services),
            session=session,
        )
    tell(rows[0], doctor['id'])
    return rows


def _move(order: dict, allowed: tuple[str, ...], values: dict, refused: str, session=None) -> dict:
    row = db.db().lab_orders.find_one_and_update(
        {'_id': order['_id'], 'status': {'$in': list(allowed)}},
        {'$set': values},
        return_document=True,
        session=session,
    )
    if not row:
        raise conflict(refused, 'order_moved_on')
    return row


def collect(order: dict, by: dict) -> dict:
    row = _move(
        order,
        ('ordered',),
        {'status': 'collected', 'collected': {'by': author(by), 'at': db.now()}},
        'This sample was already collected or the test was cancelled.',
    )
    tell(row, by['id'])
    return row


def interval(analyte: dict, sex: str | None) -> tuple[float | None, float | None]:
    if sex == 'female' and analyte.get('female'):
        return tuple(analyte['female'])
    return analyte.get('low'), analyte.get('high')


def interval_text(low, high) -> str:
    if low is None and high is None:
        return '—'
    return f'under {high:g}' if low is None else f'over {low:g}' if high is None else f'{low:g} – {high:g}'


def enter_results(order: dict, by: dict, values: dict[str, str], comment: str) -> dict:
    patient = db.db().users.find_one({'_id': order['patient_id']}, {'sex': 1})
    results, problems = [], {}
    for a in order['analytes']:
        raw = str(values.get(a['name'], '')).strip()
        if not raw:
            problems[a['name']] = 'Enter a value.'
            continue
        low, high = interval(a, (patient or {}).get('sex'))
        flag = ''
        try:
            number = float(raw.replace(',', ''))
            flag = (
                'L' if low is not None and number < low else 'H' if high is not None and number > high else ''
            )
        except ValueError:
            pass  # qualitative results such as "Not detected" carry no flag
        results.append(
            {
                'name': a['name'],
                'value': raw,
                'unit': a.get('unit', ''),
                'interval': interval_text(low, high),
                'flag': flag,
            }
        )
    if problems:
        raise invalid('Fill in every measurement before saving.', problems)
    row = _move(
        order,
        ('collected', 'resulted'),
        {
            'status': 'resulted',
            'results': results,
            'comment': comment.strip(),
            'resulted': {'by': author(by), 'at': db.now()},
        },
        'Collect the sample before entering results. Released results cannot be changed.',
    )
    tell(row, by['id'])
    return row


def release(order: dict, by: dict) -> dict:
    """Publish a checked result: it becomes a record in the patient's file and reaches the doctor."""
    org = clinic.org_or_404(order['org_id'])
    now, record_id = db.now(), db.new_id()
    width = max([len(r['name']) for r in order['results']] + [12])
    table = '\n'.join(
        f'{r["name"]:<{width}}  {r["value"]} {r["unit"]}{"  " + ("(high)" if r["flag"] == "H" else "(low)") if r["flag"] else ""}   reference {r["interval"]}'
        for r in order['results']
    )
    text = (
        f'{org["name"]}\nLaboratory report: {order["name"]}\nReport date: {clinic.local_day(org)}\nSample {order["accession"]}\nRequested by {order["ordered_by"]["name"]}\n\n{table}\n'
        + (f'\nComment: {order["comment"]}\n' if order['comment'] else '')
        + f'\nReleased by {by["name"]}'
    )
    with db.transaction() as session:
        row = _move(
            order,
            ('resulted',),
            {'status': 'released', 'released': {'by': author(by), 'at': now}, 'record_id': record_id},
            'Enter results before releasing them.',
            session,
        )
        db.db().records.insert_one(
            {
                '_id': record_id,
                'patient_id': order['patient_id'],
                'title': order['name'],
                'kind': 'Lab report',
                'date': clinic.local_day(org),
                'provider': org['name'],
                'text': text,
                'file_id': None,
                'filename': f'{order["accession"]}.txt',
                'media_type': 'text/plain',
                'size': len(text.encode()),
                'sha256': f'lab-{order["_id"]}',
                'method': 'direct_text',
                'ocr_lang': None,
                'pages': [{'page_number': 1, 'method': 'direct_text', 'length': len(text)}],
                'warnings': [],
                'version': 1,
                'status': 'active',
                'lab_order_id': order['_id'],
                'uploaded_by': author(by),
                'created_at': now,
                'updated_at': now,
            },
            session=session,
        )
        clinical.mark_outdated(order['patient_id'], f'New lab report: {order["name"]}', session=session)
        audit.record(
            order['patient_id'],
            by,
            'Lab report released',
            f'{order["name"]} · {order["accession"]}',
            session=session,
            ref={'record_id': record_id},
        )
        outside = sum(1 for r in row['results'] if r['flag'])
        events.notify(
            [order['clinician_id']],
            'lab',
            f'{order["name"]} is ready',
            f'{outside} outside the reference interval' if outside else 'All within the reference interval',
            patient_id=order['patient_id'],
            link=f'/patients/{order["patient_id"]}/records/{record_id}',
            actor_id=by['id'],
            session=session,
        )
        events.notify(
            [order['patient_id']],
            'lab',
            f'Your {order["name"]} report is ready',
            f'{order["ordered_by"]["name"]} has it too.',
            patient_id=order['patient_id'],
            link=f'/records/{record_id}',
            actor_id=by['id'],
            session=session,
        )
    events.changed(order['patient_id'], 'records', 'brief', actor_id=by['id'])
    tell(row, by['id'])
    return row


def cancel(order: dict, by: dict, reason: str) -> dict:
    with db.transaction() as session:
        row = _move(
            order,
            ('ordered', 'collected'),
            {'status': 'cancelled', 'cancelled': {'by': author(by), 'reason': reason, 'at': db.now()}},
            'Tests with results cannot be cancelled.',
            session,
        )
        billing.drop_ref(order['_id'], session)
        audit.record(
            order['patient_id'], by, 'Test cancelled', f'{order["name"]} — {reason}', session=session
        )
    tell(row, by['id'])
    return row
