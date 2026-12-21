"""The optional evidence model may only point at text that is really in the records."""

import asyncio
import json

import httpx
import pytest

from app.core.config import get_settings
from app.services import evidence

SOURCES = [{'id': 'r1', 'title': 'Note', 'text': 'Patient has no known allergies. BP 120/80 today.'}]


def ask(monkeypatch, *replies):
    """Run the model step against canned provider replies; returns its result and what was sent."""
    sent, answers = [], list(replies)

    def handler(request: httpx.Request) -> httpx.Response:
        sent.append(json.loads(request.content))
        return answers.pop(0)

    real = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    with monkeypatch.context() as patch:
        patch.setattr(get_settings(), 'ai_backend', 'openai-compatible')
        patch.setattr(evidence.httpx, 'AsyncClient', lambda **_: real)
        return asyncio.run(evidence.organize(SOURCES)), sent


def reply(*quotes, source='r1'):
    content = json.dumps({'evidence': [{'source_id': source, 'quote': q} for q in quotes]})
    return httpx.Response(200, json={'choices': [{'message': {'content': content}}]})


def test_exact_quotes_are_kept_and_a_dropped_no_is_put_back(monkeypatch):
    (quotes, _), _ = ask(monkeypatch, reply('BP 120/80 today.', 'known allergies.'))
    assert quotes[0] == {'source_id': 'r1', 'quote': 'BP 120/80 today.'}
    assert quotes[1]['quote'].startswith('Patient has no known allergies')


def test_an_invented_quote_is_asked_for_again_then_refused(monkeypatch):
    (quotes, _), sent = ask(monkeypatch, reply('Allergic to penicillin.'), reply('BP 120/80 today.'))
    assert [q['quote'] for q in quotes] == ['BP 120/80 today.']
    assert sent[1]['messages'][-1]['content'] == evidence.RETRY
    with pytest.raises(ValueError, match='Unable to verify'):
        ask(monkeypatch, reply('Invented.'), reply('BP 120/80 today.', source='another-patient'))


@pytest.mark.parametrize(
    'bad',
    [
        httpx.Response(500),
        httpx.Response(200, text='not json'),
        httpx.Response(200, json=[]),
        httpx.Response(200, json={'choices': []}),
        httpx.Response(200, json={'choices': [{'message': {'content': None}}]}),
        reply(),
        reply('  .  '),
        reply('BP 120/80 today.', 'BP 120/80 today.'),
    ],
)
def test_a_broken_provider_never_produces_evidence(monkeypatch, bad):
    with pytest.raises(ValueError, match='Unable to verify'):
        ask(monkeypatch, bad, bad)
