"""Five patients, each at a different point between booking and follow-up."""

from __future__ import annotations

import math
from collections import Counter
from datetime import datetime

from ..core import db
from ..core.people import person
from ..services import brief_builder, briefs
from ..services.extraction import metadata
from .batch import Batch
from .documents import documents
from .people import ASHA, FARHAN, KABIR, LAKSHMI, MEERA, NEHA, signed
from .timeline import Timeline

PATIENT, CLINICIAN = 'patient_reported', 'clinician_verified'


class Chart:
    """Adds documents to one patient's chart, written the way the app itself writes them."""

    def __init__(self, batch: Batch, t: Timeline, patient_id: str):
        self.batch, self.t, self.id = batch, t, patient_id
        self.me, self.doctor = signed(patient_id), signed(MEERA)
        self.count: Counter[str] = Counter()

    def _add(self, collection: str, kind: str, row: dict) -> dict:
        self.count[kind] += 1
        return self.batch.add(
            collection, {'_id': f'{self.id}-{kind}-{self.count[kind]}', 'patient_id': self.id, **row}
        )

    def _source(self, source: str) -> dict:
        return {'source': source, 'verified_by': self.doctor if source == CLINICIAN else None}

    def record(self, title: str, text: str, added: datetime) -> None:
        found = metadata(text)
        self._add(
            'records',
            'rec',
            {
                'title': title,
                'kind': found['kind'],
                'date': found['date'],
                'provider': found['provider'],
                'text': text,
                'file_id': None,
                'filename': f'{title.lower().replace(" ", "-")}.txt',
                'media_type': 'text/plain',
                'size': len(text.encode()),
                'sha256': f'demo-{self.id}-{title}',
                'method': 'direct_text',
                'ocr_lang': None,
                'pages': [{'page_number': 1, 'method': 'direct_text', 'length': len(text)}],
                'warnings': [],
                'version': 1,
                'status': 'active',
                'uploaded_by': self.me,
                'created_at': added,
                'updated_at': added,
            },
        )

    def intake(
        self,
        language: str,
        written: datetime,
        *,
        reason: str,
        duration: str,
        questions: str = '',
        updated: datetime | None = None,
    ) -> None:
        self._add(
            'intakes',
            'intake',
            {
                'language': language,
                'reason': reason,
                'duration': duration,
                'questions': questions,
                'created_at': written,
                'updated_at': updated or written,
                'updated_by': self.me,
            },
        )

    def medicine(
        self,
        name: str,
        dose: str,
        schedule: list[int],
        added: datetime,
        *,
        started: str | None,
        timing: str = 'after_food',
        notes: str = '',
        source: str = PATIENT,
    ) -> None:
        self._add(
            'medications',
            'med',
            {
                'name': name,
                'dose': dose,
                'schedule': schedule,
                'timing': timing,
                'as_needed': not any(schedule),
                'started_on': started,
                'notes': notes,
                'status': 'active',
                **self._source(source),
                'created_by': self.me,
                'created_at': added,
                'updated_at': added,
            },
        )

    def allergy(
        self, substance: str, reaction: str, severity: str, added: datetime, source: str = PATIENT
    ) -> None:
        self._add(
            'allergies',
            'allergy',
            {
                'substance': substance,
                'reaction': reaction,
                'severity': severity,
                **self._source(source),
                'created_by': self.me,
                'created_at': added,
            },
        )

    def readings(
        self,
        kind: str,
        unit: str,
        days: int,
        every: int,
        *,
        around: float = 0,
        pressure: tuple[int, int] | None = None,
        swing: float,
        decimals: int | None = None,
    ) -> None:
        """A plausible wave around a usual value, one reading every few days."""
        for back in range(days, 0, -every):
            taken = self.t.ago(days=back, hours=(back * 7) % 5)
            drift = math.sin(back * 1.7) * swing + math.cos(back * 0.6) * swing / 2
            self._add(
                'vitals',
                kind,
                {
                    'type': kind,
                    'unit': unit,
                    'value': None if pressure else round(around + drift, decimals),
                    'systolic': round(pressure[0] + drift) if pressure else None,
                    'diastolic': round(pressure[1] + drift / 2) if pressure else None,
                    'context': '',
                    'note': '',
                    'measured_at': taken,
                    'recorded_by': self.me,
                    'created_at': taken,
                },
            )

    def instruction(
        self,
        published: datetime,
        *,
        original: str,
        plain: str,
        answer: tuple[str, datetime],
        language: str = 'en',
        translated: str = '',
        brief_id: str | None = None,
        without_brief: str | None = None,
    ) -> str:
        return self._add(
            'instructions',
            'instr',
            {
                'version': 1,
                'status': 'published',
                'language': language,
                'original': original,
                'plain': plain,
                'translated': translated,
                'author': self.doctor,
                'created_at': published,
                'published_at': published,
                'brief_id': brief_id,
                'source_revision': 0,
                'override_reason': without_brief,
                'acknowledgement': {'status': answer[0], 'at': answer[1], 'question': None},
                'withdrawn': None,
            },
        )['_id']

    def task(
        self,
        title: str,
        added: datetime,
        *,
        detail: str = '',
        due: str | None = None,
        done: datetime | None = None,
        instruction_id: str | None = None,
    ) -> None:
        self._add(
            'care_tasks',
            'task',
            {
                'title': title,
                'detail': detail,
                'due_date': due,
                'status': 'done' if done else 'open',
                'instruction_id': instruction_id,
                'created_by': self.doctor,
                'created_at': added,
                'completed_at': done,
                **({'completed_by': self.me} if done else {}),
            },
        )

    def conversation(
        self,
        subject: str,
        messages: list[tuple[dict, str, datetime]],
        *,
        resolved: tuple[str, datetime] | None = None,
        brief_id: str | None = None,
        instruction_id: str | None = None,
    ) -> None:
        """The last person to write has read it; a resolved conversation was read by both."""
        writer, text, latest = messages[-1]
        readers = [self.id, MEERA] if resolved else [writer['id']]
        conversation = self._add(
            'conversations',
            'convo',
            {
                'subject': subject,
                'status': 'resolved' if resolved else 'open',
                'brief_id': brief_id,
                'instruction_id': instruction_id,
                'created_by': messages[0][0],
                'created_at': messages[0][2],
                'last_message_at': latest,
                'last_message': {'text': text, 'author': writer},
                'reads': dict.fromkeys(readers, latest),
                'resolution': {
                    'by': person(self.doctor),
                    'note': resolved[0],
                    'at': resolved[1],
                }
                if resolved
                else None,
            },
        )
        for author, words, sent in messages:
            self._add(
                'messages',
                'message',
                {
                    'conversation_id': conversation['_id'],
                    'author': author,
                    'text': words,
                    'created_at': sent,
                },
            )

    def note(self, action: str, detail: str, at: datetime, actor: dict | None = None) -> None:
        self._add(
            'audit',
            'audit',
            {'actor': actor or self.me, 'action': action, 'detail': detail, 'ref': None, 'created_at': at},
        )


def fill(batch: Batch, t: Timeline) -> None:
    for patient_id, papers in documents(t).items():
        chart = Chart(batch, t, patient_id)
        chart.note('Joined care team', 'Added to Greenleaf Clinic.', t.ago(days=60), chart.doctor)
        for i, (title, text) in enumerate(papers):
            chart.record(title, text, t.ago(days=9 - i))
        {ASHA: _asha, KABIR: _kabir, LAKSHMI: _lakshmi, FARHAN: _farhan, NEHA: _neha}[patient_id](chart)


def _asha(chart: Chart) -> None:
    t = chart.t
    chart.intake(
        'en',
        t.ago(days=2),
        updated=t.ago(hours=3),
        duration='About a month',
        reason='I have been feeling much more tired than usual for about a month, and I get breathless climbing the stairs at work. I would like to understand my recent blood report.',
        questions='Could you explain what my blood report means?\nShould I keep taking the iron tablets I bought myself?',
    )
    chart.medicine(
        'Ferrous sulphate',
        '100 mg',
        [1, 0, 0],
        t.ago(days=2),
        started=t.iso(44),
        notes='Bought over the counter',
    )
    chart.medicine(
        'Cholecalciferol',
        '60,000 IU',
        [1, 0, 0],
        t.ago(days=2),
        started=t.iso(82),
        notes='Once a week, on Sundays',
    )
    chart.allergy('Penicillin', 'Itchy rash as a child', 'moderate', t.ago(days=2))
    chart.readings('blood_pressure', 'mmHg', 30, 2, pressure=(114, 74), swing=5)
    chart.readings('heart_rate', 'bpm', 30, 2, around=92, swing=6)
    chart.readings('weight', 'kg', 60, 6, around=57.8, swing=0.4, decimals=1)
    chart.task(
        'Bring your earlier reports to the visit',
        t.ago(days=1),
        detail='Including the discharge summary from City General Hospital.',
        due=t.iso(-1),
    )
    chart.task('Complete blood count at City Diagnostics', t.at(14, 10), due=t.iso(10), done=t.at(10, 11))
    chart.instruction(
        t.at(14, 10, 30),
        original='Complete blood count at City Diagnostics before the follow-up. Continue current diet. Return sooner if breathlessness worsens or you feel faint.',
        plain='Get the blood test done at City Diagnostics before your next visit. Come back sooner if you get more breathless or feel faint.',
        answer=('understood', t.at(14, 18)),
        without_brief='Written during the visit.',
    )
    chart.conversation(
        'Iron tablets before the visit',
        [
            (chart.me, 'Should I keep taking the iron tablets until I see you?', t.ago(hours=26)),
            (
                chart.doctor,
                'Yes, carry on as you are for now. Please bring the strip or bottle to the visit so I can see the exact tablet and dose.',
                t.ago(hours=21),
            ),
            (chart.me, 'Thank you, I will bring the bottle along.', t.ago(hours=20)),
        ],
        resolved=('Answered; will review at the visit.', t.ago(hours=19)),
    )
    chart.note('Visit details saved', 'Tiredness and breathlessness for about a month', t.ago(days=2))
    chart.note('Medication added', 'Ferrous sulphate 100 mg', t.ago(days=2))
    chart.note('Allergy added', 'Penicillin', t.ago(days=2))


def _kabir(chart: Chart) -> None:
    t = chart.t
    chart.intake(
        'hi',
        t.ago(days=1),
        duration='Discharged three weeks ago',
        reason='Follow-up after my hospital stay for chest discomfort. I was started on a new cholesterol tablet and want to check my sugar and cholesterol tests.',
        questions='Do I need to continue the new tablet for life?\nWhen can I go back to my morning walks?',
    )
    chart.medicine('Metformin', '500 mg', [1, 0, 1], t.ago(days=1), started=t.iso(1360))
    chart.medicine(
        'Atorvastatin',
        '10 mg',
        [0, 0, 1],
        t.ago(days=1),
        started=t.iso(20),
        timing='any',
        notes='Started in hospital',
    )
    chart.readings('glucose', 'mg/dL', 21, 1, around=128, swing=14)
    chart.readings('blood_pressure', 'mmHg', 21, 3, pressure=(132, 84), swing=6)


def _lakshmi(chart: Chart) -> None:
    t = chart.t
    chart.intake(
        'ta',
        t.ago(days=6),
        duration='Three months, worse in the last month',
        reason='Pain in my right knee, especially on stairs and after sitting on the floor.',
        questions='Are there exercises I can do at home?',
    )
    chart.allergy('Sulfa drugs', 'Swelling of lips', 'severe', t.ago(days=6), CLINICIAN)
    chart.medicine(
        'Paracetamol',
        '650 mg',
        [0, 0, 0],
        t.ago(days=6),
        started=None,
        notes='For knee pain, at most three a day',
        source=CLINICIAN,
    )
    instruction = chart.instruction(
        t.ago(days=4),
        language='ta',
        original='Quadriceps strengthening: straight-leg raises 10 × 3 daily, static quads 10 × 3 daily. Avoid squatting and sitting cross-legged on the floor. Paracetamol 650 mg up to three times a day after food for pain. Review in 4 weeks.',
        plain='Do the two leg exercises from the sheet three times a day. Try not to squat or sit on the floor for now. You can take paracetamol for pain, up to three tablets a day after food. Come back in four weeks.',
        translated='தாளில் உள்ள இரண்டு கால் பயிற்சிகளையும் நாளுக்கு மூன்று முறை செய்யுங்கள். இப்போதைக்கு குந்தி உட்காரவோ தரையில் அமரவோ வேண்டாம். வலிக்கு உணவுக்குப் பிறகு நாளுக்கு மூன்று மாத்திரைகள் வரை பாராசிட்டமால் எடுக்கலாம். நான்கு வாரங்களில் மீண்டும் வாருங்கள்.',
        answer=('understood', t.ago(days=3)),
        brief_id=brief_id(LAKSHMI),
    )
    chart.task(
        'Leg exercises, three times a day',
        t.ago(days=4),
        detail='Straight-leg raises and static quads, 10 each.',
        instruction_id=instruction,
    )


def _farhan(chart: Chart) -> None:
    t = chart.t
    chart.intake(
        'ur',
        t.ago(days=8),
        duration='On and off for a month',
        reason='Burning in my chest after meals and a sour taste at night.',
    )
    chart.allergy('Peanuts', 'Hives', 'moderate', t.ago(days=8), CLINICIAN)
    chart.medicine(
        'Pantoprazole',
        '40 mg',
        [1, 0, 0],
        t.ago(days=7),
        started=t.iso(7),
        timing='before_food',
        notes='14 days',
        source=CLINICIAN,
    )
    instruction = chart.instruction(
        t.ago(days=7),
        original='Pantoprazole 40 mg once daily before breakfast for 14 days. Avoid late, heavy meals and lying down within 2 hours of eating. Review in 2 weeks.',
        plain='Take one pantoprazole every morning before breakfast for two weeks. Eat dinner earlier and lighter, and wait two hours before lying down.',
        answer=('question', t.ago(minutes=45)),
        brief_id=brief_id(FARHAN),
    )
    chart.conversation(
        'Timing of tablets',
        [(chart.me, FARHAN_QUESTION, t.ago(minutes=42))],
        instruction_id=instruction,
    )


FARHAN_QUESTION = (
    'Can I take the pantoprazole after dinner instead of before breakfast? I keep forgetting in the morning.'
)


def _neha(chart: Chart) -> None:
    t = chart.t
    chart.intake(
        'mr',
        t.ago(days=3),
        duration='Six months',
        reason='Thyroid follow-up. I have gained some weight and feel cold more often.',
        questions='Do I need to start a tablet now?',
    )
    chart.readings('weight', 'kg', 90, 10, around=68.5, swing=0.6, decimals=1)
    chart.conversation(
        'Question about your visit',
        [
            (
                chart.doctor,
                'Before your visit: are you pregnant, or planning a pregnancy in the next year? It changes which treatment I would suggest.',
                t.ago(days=1),
            )
        ],
        brief_id=brief_id(NEHA),
    )


def brief_id(patient_id: str) -> str:
    return f'{patient_id}-brief'


def prepare_briefs(t: Timeline) -> None:
    """Runs after the charts are saved: a brief is built from what is on record."""
    doctor = signed(MEERA)
    _brief(ASHA, 'pending', t.ago(hours=2), signed(ASHA))
    _brief(
        LAKSHMI,
        'approved',
        t.ago(days=5),
        signed(LAKSHMI),
        (doctor, t.ago(days=4), 'Reviewed X-ray and history. Plan home exercises and review in 4 weeks.'),
    )
    _brief(
        FARHAN,
        'approved',
        t.ago(days=7, hours=2),
        doctor,
        (doctor, t.ago(days=7), 'Likely acid reflux. Short PPI course.'),
    )
    _brief(
        NEHA,
        'flagged',
        t.ago(days=2),
        signed(NEHA),
        (
            doctor,
            t.ago(days=1),
            'Need to know if she is pregnant or planning pregnancy before deciding on treatment.',
        ),
    )


def _brief(
    patient_id: str,
    status: str,
    created: datetime,
    author: dict,
    review: tuple[dict, datetime, str] | None = None,
) -> None:
    row = {
        '_id': brief_id(patient_id),
        'patient_id': patient_id,
        'version': 1,
        'status': status,
        **brief_builder.build(**briefs.gather(patient_id)),
        'created_by': author,
        'created_at': created,
        'reviews': [],
    }
    if review:
        reviewer, at, note = review
        row['reviews'] = [
            {'outcome': status, 'note': note, 'confirmed_flags': [], 'reviewer': reviewer, 'at': at}
        ]
        row |= {'reviewed_by': reviewer, 'reviewed_at': at}
    db.db().briefs.insert_one(row)
