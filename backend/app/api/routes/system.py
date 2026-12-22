"""Health, readiness and reference data."""

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from ...core import cache, db
from ...core.config import get_settings
from ...core.languages import LANGUAGES
from ...services import jobs

router = APIRouter(tags=['system'])


@router.get('/health', summary='Is the process running')
def health():
    return {'status': 'ok'}


@router.get('/ready', summary='Are MongoDB and Redis reachable')
def ready():
    settings = get_settings()
    checks: dict = {}
    healthy = True
    try:
        checks['mongodb'] = {
            'ok': True,
            'latency_ms': round(db.ping(), 1),
            'transactions': db.supports_transactions(),
        }
    except Exception as exc:
        healthy = False
        checks['mongodb'] = {'ok': False, 'error': type(exc).__name__}
    try:
        checks['redis'] = {'ok': True, 'latency_ms': round(cache.ping(), 1), 'queue_depth': jobs.depth()}
    except Exception as exc:
        healthy = False
        checks['redis'] = {'ok': False, 'error': type(exc).__name__}
    body = {
        'status': 'ready' if healthy else 'degraded',
        'checks': checks,
        'evidence_engine': settings.ai_backend
        if settings.ai_backend == 'extractive'
        else f'{settings.ai_backend}:{settings.ai_model}',
    }
    return JSONResponse(body, status_code=200 if healthy else 503)


@router.get('/languages', summary='Languages care instructions can be written in')
def languages():
    return LANGUAGES
