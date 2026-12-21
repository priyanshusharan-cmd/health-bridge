"""Visit brief builder.

The brief only ever repeats what a source says: the patient's intake in their words, structured
medications and allergies with who reported them, recent readings, and verbatim passages from
records. Each item carries citations back to its source. Gaps and disagreements between sources
become flags for the clinician; nothing is inferred, diagnosed or paraphrased.
"""

from __future__ import annotations

import re

from ..core import db
from .evidence import preserve_sentence_context

SCHEMA_VERSION = '3.0'
RECORD_LIMIT = 12
RECORD_BUDGET = 2400

ALLERGY_LINE = re.compile(r'\b(allerg\w*|nkda|nka|anaphylaxis)\b', re.I)
NEGATED_ALLERGY = re.compile(
    r'\b(no known (drug )?allergies|nkda|nka|denies (any )?allergies|no allergies|allergies:\s*(none|nil)\b)',
    re.I,
)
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
            {
                'id': 'conflict-allergies',
                'kind': 'conflict',
                'severity': 'high',
                'title': 'Sources disagree about allergies',
                'detail': 'At least one source records an allergy and another says there are none. Confirm with the patient before prescribing.',
                'citations': (affirm[:3] + deny[:3]),
            }
        )
    return flags


def build(
    patient: dict,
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
    flags: list[dict] = []
    sources: list[dict] = []
    sections: list[dict] = []

    # Reason and questions, in the patient's words
    reason_items, question_items = [], []
    if intake:
        sources.append(
            {
                'id': intake['_id'],
                'type': 'intake',
                'title': 'Visit details from patient',
                'date': db.serialize(intake.get('updated_at') or intake['created_at']),
            }
        )
        if intake.get('reason'):
            reason_items.append(
                {
                    'text': intake['reason'],
                    'attribution': 'patient_reported',
                    'citations': [_cite(intake['_id'], 'Visit details', intake['reason'], kind='intake')],
                }
            )
        if intake.get('duration'):
            reason_items.append(
                {
                    'text': f'Going on for: {intake["duration"]}',
                    'attribution': 'patient_reported',
                    'citations': [_cite(intake['_id'], 'Visit details', intake['duration'], kind='intake')],
                }
            )
        for q in [q.strip() for q in re.split(r'\n+|(?<=\?)\s+', intake.get('questions') or '') if q.strip()]:
            question_items.append(
                {
                    'text': q,
                    'attribution': 'patient_reported',
                    'citations': [_cite(intake['_id'], 'Visit details', q, kind='intake')],
                }
            )
    else:
        flags.append(
            {
                'id': 'missing-intake',
                'kind': 'missing',
                'severity': 'medium',
                'title': 'No visit details yet',
                'detail': 'The patient has not said why they are coming in. Ask at the start of the visit.',
                'citations': [],
            }
        )
    sections.append({'key': 'reason', 'label': 'Reason for visit', 'items': reason_items})
    sections.append(
        {'key': 'questions', 'label': 'Questions the patient wants answered', 'items': question_items}
    )

    # Medications
    med_items = []
    for m in medications:
        schedule = m.get('schedule') or [0, 0, 0]
        dose_line = '-'.join(str(x) for x in schedule)
        detail = ', '.join(
            x
            for x in [
                m.get('dose', ''),
                f'{dose_line} (morning-noon-night)'
                if any(schedule)
                else ('as needed' if m.get('as_needed') else ''),
                (m.get('timing') or '').replace('_', ' '),
            ]
            if x
        )
        med_items.append(
            {
                'text': f'{m["name"]}' + (f' — {detail}' if detail else ''),
                'attribution': m.get('source', 'patient_reported'),
                'citations': [_cite(m['_id'], 'Medication list', m['name'], kind='medication')],
            }
        )
    if medications:
        sources.append(
            {'id': 'medications', 'type': 'medications', 'title': f'Medication list ({len(medications)})'}
        )
    else:
        flags.append(
            {
                'id': 'missing-medications',
                'kind': 'missing',
                'severity': 'medium',
                'title': 'No current medications listed',
                'detail': 'Neither the patient nor the records list current medicines. Confirm during the visit.',
                'citations': [],
            }
        )
    unverified_meds = [m for m in medications if m.get('source') != 'clinician_verified']
    if unverified_meds:
        flags.append(
            {
                'id': 'unverified-medications',
                'kind': 'unverified',
                'severity': 'low',
                'title': f'{len(unverified_meds)} medication{"s" if len(unverified_meds) != 1 else ""} not yet confirmed',
                'detail': 'Reported by the patient. Confirm name, dose and timing.',
                'citations': [
                    _cite(m['_id'], 'Medication list', m['name'], kind='medication')
                    for m in unverified_meds[:5]
                ],
            }
        )
    sections.append({'key': 'medications', 'label': 'Medications', 'items': med_items})

    # Allergies
    allergy_items = [
        {
            'text': a['substance']
            + (f' — {a["reaction"]}' if a.get('reaction') else '')
            + (f' ({a["severity"]})' if a.get('severity') not in (None, '', 'unknown') else ''),
            'attribution': a.get('source', 'patient_reported'),
            'citations': [_cite(a['_id'], 'Allergy list', a['substance'], kind='allergy')],
        }
        for a in allergies
    ]
    if allergies:
        sources.append({'id': 'allergies', 'type': 'allergies', 'title': f'Allergy list ({len(allergies)})'})
    sections.append({'key': 'allergies', 'label': 'Allergies', 'items': allergy_items})

    # Recent readings
    latest: dict[str, dict] = {}
    for v in vitals:
        latest.setdefault(v['type'], v)
    vital_items = []
    for kind, v in latest.items():
        label, unit = VITAL_LABELS.get(kind, (kind, v.get('unit', '')))
        value = f'{v["systolic"]}/{v["diastolic"]}' if kind == 'blood_pressure' else f'{v["value"]:g}'
        when = db.serialize(v['measured_at'])[:10]
        vital_items.append(
            {
                'text': f'{label}: {value} {unit} on {when}',
                'attribution': 'measured',
                'citations': [_cite(v['_id'], 'Readings', f'{value} {unit}', kind='vital')],
            }
        )
    sections.append({'key': 'readings', 'label': 'Recent readings', 'items': vital_items})

    # Records
    chosen = (
        [r for r in records if r['_id'] in set(selected)] if selected is not None else records[:RECORD_LIMIT]
    )
    excluded = [
        {
            'id': r['_id'],
            'title': r['title'],
            'reason': 'Not selected'
            if selected is not None
            else f'Beyond the {RECORD_LIMIT} most recent records',
        }
        for r in records
        if r not in chosen
    ]
    shortened = []
    history_items = []
    for r in chosen:
        sources.append(
            {
                'id': r['_id'],
                'type': 'record',
                'title': r['title'],
                'date': r.get('date'),
                'provider': r.get('provider'),
                'kind': r.get('kind'),
            }
        )
        quotes = [
            q
            for q in (model_evidence or [])
            if q.get('source_id') == r['_id'] and q.get('quote', '').strip() in r.get('text', '')
        ]
        if quotes:
            passages = [
                {
                    'quote': q['quote'].strip(),
                    'page': 1,
                    'start': r['text'].find(q['quote'].strip()),
                    'end': r['text'].find(q['quote'].strip()) + len(q['quote'].strip()),
                }
                for q in quotes
            ]
        else:
            passages, was_short = select_passages(r.get('text', ''), r.get('pages'))
            if was_short:
                shortened.append({'id': r['_id'], 'title': r['title'], 'characters': len(r.get('text', ''))})
        for p in passages:
            quote = preserve_sentence_context(p['quote'], r.get('text', ''))
            history_items.append(
                {
                    'text': quote,
                    'attribution': 'document',
                    'record_kind': r.get('kind'),
                    'record_date': r.get('date'),
                    'citations': [
                        _cite(
                            r['_id'],
                            r['title'],
                            quote,
                            page=p.get('page'),
                            start=p.get('start'),
                            end=p.get('end'),
                        )
                    ],
                }
            )
        if r.get('method') in ('tesseract_ocr', 'mixed_pdf'):
            flags.append(
                {
                    'id': f'ocr-{r["_id"]}',
                    'kind': 'extraction',
                    'severity': 'low',
                    'title': f'“{r["title"]}” was read from a scan',
                    'detail': 'Text was recognised automatically. Check key details against the original file.',
                    'citations': [_cite(r['_id'], r['title'], r['title'])],
                }
            )
        for warning in r.get('warnings') or []:
            flags.append(
                {
                    'id': f'warn-{r["_id"]}-{len(flags)}',
                    'kind': 'extraction',
                    'severity': 'medium',
                    'title': f'Part of “{r["title"]}” could not be read',
                    'detail': warning,
                    'citations': [_cite(r['_id'], r['title'], r['title'])],
                }
            )
    sections.append({'key': 'records', 'label': 'From the records', 'items': history_items})

    flags = _allergy_flags(allergies, chosen) + flags
    if not allergies and not any(f['id'] == 'conflict-allergies' for f in flags):
        flags.append(
            {
                'id': 'missing-allergies',
                'kind': 'missing',
                'severity': 'medium',
                'title': 'No allergy information',
                'detail': 'No allergies are listed and no record states the allergy status. Ask before prescribing.',
                'citations': [],
            }
        )
    order = {'high': 0, 'medium': 1, 'low': 2}
    flags.sort(key=lambda f: order[f['severity']])

    return {
        'schema_version': SCHEMA_VERSION,
        'source_revision': revision,
        'sections': sections,
        'flags': flags,
        'sources': sources,
        'coverage': {
            'records_available': len(records),
            'records_included': len(chosen),
            'excluded': excluded,
            'shortened': shortened,
        },
        'engine': engine or {'mode': 'extractive', 'model': None, 'latency_ms': 0},
    }
