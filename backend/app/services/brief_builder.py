"""Visit brief builder.

The brief only ever repeats what a source says: the patient's intake in their words, structured
medications and allergies with who reported them, recent readings, and verbatim passages from
records. Each item carries citations back to its source. Gaps and disagreements between sources
become flags for the clinician; nothing is inferred, diagnosed or paraphrased.
"""

from __future__ import annotations

import re

from ..core import clock, db
from .evidence import preserve_sentence_context

SCHEMA_VERSION = '3.0'
RECORD_LIMIT = 12
RECORD_BUDGET = 2400

ALLERGY_LINE = re.compile(r'\b(allerg\w*|nkda|nka|anaphylaxis)\b', re.I)
NEGATED_ALLERGY = re.compile(
    r'\b(no known (drug )?allergies|nkda|nka|denies (any )?allergies|no allergies|allergies:\s*(none|nil)\b)',
    re.I,
)
QUESTION_BREAK = re.compile(r'\n+|(?<=\?)\s+')
SEVERITY_ORDER = {'high': 0, 'medium': 1, 'low': 2}
VITAL_LABELS = {
    'blood_pressure': ('Blood pressure', 'mmHg'),
    'heart_rate': ('Heart rate', 'bpm'),
    'weight': ('Weight', 'kg'),
    'glucose': ('Blood glucose', 'mg/dL'),
    'temperature': ('Temperature', '°C'),
    'spo2': ('Oxygen saturation', '%'),
}


def _cite(
    source_id: str,
    title: str,
    quote: str,
    page: int | None = None,
    start: int | None = None,
    end: int | None = None,
    kind: str = 'record',
) -> dict:
    return {
        'source_id': source_id,
        'source_type': kind,
        'title': title,
        'page': page,
        'quote': quote,
        'start': start,
        'end': end,
    }


def select_passages(
    text: str, pages: list[dict] | None, budget: int = RECORD_BUDGET
) -> tuple[list[dict], bool]:
    """Representative verbatim passages from early, middle and late in a document, with offsets."""
    text = text or ''
    if not text.strip():
        return [], False
    shortened = len(text) > budget
    passages: list[dict] = []
    if pages and len(pages) > 1:
        per_page = max(160, budget // len(pages))
        for info in pages:
            number = info.get('page_number') or 1
            header = f'--- Page {number} ---'
            at = text.find(header)
            if at == -1:
                continue
            begin = text.find('\n', at) + 1
            nxt = text.find(f'--- Page {number + 1} ---', begin)
            body = text[begin : nxt if nxt != -1 else len(text)].strip()
            if body:
                chunk = body[:per_page].strip()
                offset = text.find(chunk, begin)
                passages.append({'quote': chunk, 'page': number, 'start': offset, 'end': offset + len(chunk)})
        return passages, shortened
    if not shortened:
        stripped = text.strip()
        offset = text.find(stripped)
        return [{'quote': stripped, 'page': 1, 'start': offset, 'end': offset + len(stripped)}], False
    paragraphs = [p.strip() for p in text.split('\n') if p.strip()]
    if len(paragraphs) > 3:
        picks = [paragraphs[0], paragraphs[len(paragraphs) // 2], paragraphs[-1]]
    elif len(paragraphs) > 1:
        picks = paragraphs
    else:
        third = len(text) // 3
        picks = [text[:800].strip(), text[third : third + 800].strip(), text[-800:].strip()]
    cursor = 0
    for i, part in enumerate(picks):
        chunk = (part[-750:] if i == len(picks) - 1 and len(part) > 750 else part[:750]).strip()
        if not chunk:
            continue
        at = text.find(chunk, cursor)
        at = text.find(chunk) if at == -1 else at
        passages.append({'quote': chunk, 'page': 1, 'start': at, 'end': at + len(chunk)})
        cursor = max(cursor, at + len(chunk))
    return passages, True


def _allergy_flags(allergies: list[dict], records: list[dict]) -> list[dict]:
    affirm: list[dict] = []
    deny: list[dict] = []
    for a in allergies:
        affirm.append(
            _cite(
                a['_id'],
                f'Allergy list ({"confirmed by clinician" if a.get("source") == "clinician_verified" else "patient reported"})',
                f'{a["substance"]}' + (f' — {a["reaction"]}' if a.get('reaction') else ''),
                kind='allergy',
            )
        )
    for r in records:
        for line in (r.get('text') or '').splitlines():
            if not ALLERGY_LINE.search(line):
                continue
            quote = line.strip()[:300]
            start = r['text'].find(quote)
            cite = _cite(r['_id'], r['title'], quote, start=start, end=start + len(quote))
            (deny if NEGATED_ALLERGY.search(line) else affirm).append(cite)
    flags = []
    if affirm and deny:
        flags.append(
            _flag(
                'conflict-allergies',
                'conflict',
                'high',
                'Sources disagree about allergies',
                'At least one source records an allergy and another says there are none. Confirm with the patient before prescribing.',
                affirm[:3] + deny[:3],
            )
        )
    return flags


def _flag(
    flag_id: str, kind: str, severity: str, title: str, detail: str, citations: list | None = None
) -> dict:
    return {
        'id': flag_id,
        'kind': kind,
        'severity': severity,
        'title': title,
        'detail': detail,
        'citations': citations or [],
    }


def _reported(
    text: str, source_id: str, title: str, quote: str, kind: str, by: str = 'patient_reported'
) -> dict:
    return {'text': text, 'attribution': by, 'citations': [_cite(source_id, title, quote, kind=kind)]}


def _visit_details(intake: dict | None) -> tuple[list[dict], list[dict]]:
    """Why the patient is coming and what they want answered, in their own words."""
    if not intake:
        return [], []

    def said(text: str, quote: str) -> dict:
        return _reported(text, intake['_id'], 'Visit details', quote, 'intake')

    reason = []
    if intake.get('reason'):
        reason.append(said(intake['reason'], intake['reason']))
    if intake.get('duration'):
        reason.append(said(f'Going on for: {intake["duration"]}', intake['duration']))
    questions = (q.strip() for q in QUESTION_BREAK.split(intake.get('questions') or ''))
    return reason, [said(q, q) for q in questions if q]


def _medication(m: dict) -> dict:
    schedule = m.get('schedule') or [0, 0, 0]
    if any(schedule):
        when = f'{"-".join(map(str, schedule))} (morning-noon-night)'
    else:
        when = 'as needed' if m.get('as_needed') else ''
    detail = ', '.join(x for x in (m.get('dose'), when, (m.get('timing') or '').replace('_', ' ')) if x)
    text = f'{m["name"]} — {detail}' if detail else m['name']
    return _reported(
        text, m['_id'], 'Medication list', m['name'], 'medication', m.get('source', 'patient_reported')
    )


def _allergy(a: dict) -> dict:
    text = a['substance']
    if a.get('reaction'):
        text += f' — {a["reaction"]}'
    if a.get('severity') not in (None, '', 'unknown'):
        text += f' ({a["severity"]})'
    return _reported(
        text, a['_id'], 'Allergy list', a['substance'], 'allergy', a.get('source', 'patient_reported')
    )


def _readings(vitals: list[dict]) -> list[dict]:
    """The newest reading of each kind. Readings arrive newest first."""
    latest: dict[str, dict] = {}
    for v in vitals:
        latest.setdefault(v['type'], v)
    items = []
    for kind, v in latest.items():
        label, unit = VITAL_LABELS.get(kind, (kind, v.get('unit', '')))
        value = f'{v["systolic"]}/{v["diastolic"]}' if kind == 'blood_pressure' else f'{v["value"]:g}'
        text = f'{label}: {value} {unit} on {clock.written(v["measured_at"])}'
        items.append(_reported(text, v['_id'], 'Readings', f'{value} {unit}', 'vital', 'measured'))
    return items


def _passages(record: dict, model_evidence: list[dict]) -> tuple[list[dict], bool]:
    """The model's excerpts that really appear in the record, else representative passages."""
    text = record.get('text', '')
    quotes = [q['quote'].strip() for q in model_evidence if q.get('source_id') == record['_id']]
    found = [
        {'quote': q, 'page': 1, 'start': text.find(q), 'end': text.find(q) + len(q)}
        for q in quotes
        if q in text
    ]
    return (found, False) if found else select_passages(text, record.get('pages'))


def _history(record: dict, passages: list[dict]) -> list[dict]:
    items = []
    for p in passages:
        quote = preserve_sentence_context(p['quote'], record.get('text', ''))
        cite = _cite(record['_id'], record['title'], quote, page=p['page'], start=p['start'], end=p['end'])
        items.append(
            {
                'text': quote,
                'attribution': 'document',
                'record_kind': record.get('kind'),
                'record_date': record.get('date'),
                'citations': [cite],
            }
        )
    return items


def _reading_flags(record: dict) -> list[dict]:
    """How far the text of a file can be trusted."""
    title, cite = record['title'], [_cite(record['_id'], record['title'], record['title'])]
    flags = []
    if record.get('method') in ('tesseract_ocr', 'mixed_pdf'):
        detail = 'Text was recognised automatically. Check key details against the original file.'
        flags.append(
            _flag(
                f'ocr-{record["_id"]}', 'extraction', 'low', f'“{title}” was read from a scan', detail, cite
            )
        )
    for n, warning in enumerate(record.get('warnings') or [], 1):
        flags.append(
            _flag(
                f'warn-{record["_id"]}-{n}',
                'extraction',
                'medium',
                f'Part of “{title}” could not be read',
                warning,
                cite,
            )
        )
    return flags


def _gap_flags(intake: dict | None, medications: list[dict]) -> list[dict]:
    flags = []
    if not intake:
        flags.append(
            _flag(
                'missing-intake',
                'missing',
                'medium',
                'No visit details yet',
                'The patient has not said why they are coming in. Ask at the start of the visit.',
            )
        )
    if not medications:
        flags.append(
            _flag(
                'missing-medications',
                'missing',
                'medium',
                'No current medications listed',
                'Neither the patient nor the records list current medicines. Confirm during the visit.',
            )
        )
    unconfirmed = [m for m in medications if m.get('source') != 'clinician_verified']
    if unconfirmed:
        noun = 'medication' if len(unconfirmed) == 1 else 'medications'
        flags.append(
            _flag(
                'unverified-medications',
                'unverified',
                'low',
                f'{len(unconfirmed)} {noun} not yet confirmed',
                'Reported by the patient. Confirm name, dose and timing.',
                [_cite(m['_id'], 'Medication list', m['name'], kind='medication') for m in unconfirmed[:5]],
            )
        )
    return flags


def _sources(intake: dict | None, medications: list, allergies: list, records: list[dict]) -> list[dict]:
    sources = []
    if intake:
        date = db.serialize(intake.get('updated_at') or intake['created_at'])
        sources.append(
            {'id': intake['_id'], 'type': 'intake', 'title': 'Visit details from patient', 'date': date}
        )
    if medications:
        title = f'Medication list ({len(medications)})'
        sources.append({'id': 'medications', 'type': 'medications', 'title': title})
    if allergies:
        title = f'Allergy list ({len(allergies)})'
        sources.append({'id': 'allergies', 'type': 'allergies', 'title': title})
    for r in records:
        about = {key: r.get(key) for key in ('date', 'provider', 'kind')}
        sources.append({'id': r['_id'], 'type': 'record', 'title': r['title'], **about})
    return sources


def build(
    intake: dict | None,
    records: list[dict],
    medications: list[dict],
    allergies: list[dict],
    vitals: list[dict],
    revision: int,
    *,
    selected: list[str] | None = None,
    model_evidence: list[dict] | None = None,
    engine: dict | None = None,
) -> dict:
    """Assemble the brief. `selected` limits it to records the clinician picked."""
    if selected is None:
        chosen, why_not = records[:RECORD_LIMIT], f'Beyond the {RECORD_LIMIT} most recent records'
    else:
        chosen, why_not = [r for r in records if r['_id'] in set(selected)], 'Not selected'

    history, shortened, reading_flags = [], [], []
    for record in chosen:
        passages, was_short = _passages(record, model_evidence or [])
        history += _history(record, passages)
        reading_flags += _reading_flags(record)
        if was_short:
            size = len(record.get('text', ''))
            shortened.append({'id': record['_id'], 'title': record['title'], 'characters': size})

    flags = _allergy_flags(allergies, chosen) + _gap_flags(intake, medications) + reading_flags
    if not allergies and not any(f['id'] == 'conflict-allergies' for f in flags):
        flags.append(
            _flag(
                'missing-allergies',
                'missing',
                'medium',
                'No allergy information',
                'No allergies are listed and no record states the allergy status. Ask before prescribing.',
            )
        )
    flags.sort(key=lambda f: SEVERITY_ORDER[f['severity']])

    reason, questions = _visit_details(intake)
    sections = [
        ('reason', 'Reason for visit', reason),
        ('questions', 'Questions the patient wants answered', questions),
        ('medications', 'Medications', [_medication(m) for m in medications]),
        ('allergies', 'Allergies', [_allergy(a) for a in allergies]),
        ('readings', 'Recent readings', _readings(vitals)),
        ('records', 'From the records', history),
    ]
    return {
        'schema_version': SCHEMA_VERSION,
        'source_revision': revision,
        'sections': [{'key': key, 'label': label, 'items': items} for key, label, items in sections],
        'flags': flags,
        'sources': _sources(intake, medications, allergies, chosen),
        'coverage': {
            'records_available': len(records),
            'records_included': len(chosen),
            'excluded': [
                {'id': r['_id'], 'title': r['title'], 'reason': why_not} for r in records if r not in chosen
            ],
            'shortened': shortened,
        },
        'engine': engine or {'mode': 'extractive', 'model': None, 'latency_ms': 0},
    }
