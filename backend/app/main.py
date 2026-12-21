"""HealthBridge API."""
from __future__ import annotations

import logging
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from .api.routes import auth, briefs, care, conversations, health, invitations, notifications, patients, records, schedule, system
from .core import db, errors
from .core import logging as hb_logging
from .core.config import get_settings
from .services import jobs, seed, uploads

log = logging.getLogger('healthbridge')
API = '/api/v1'


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    hb_logging.configure(json_logs=settings.is_production)
    db.ensure_indexes()
    if settings.demo_enabled:
        if seed.seed():
            log.info('demo workspace created')
        seed.refresh_schedule()
    worker = None
    if settings.run_worker and not settings.jobs_inline:
        worker = jobs.Worker()
        worker.start()
        uploads.recover_stale()
    log.info('api ready', extra={'environment': settings.environment, 'transactions': db.supports_transactions()})
    yield
    if worker:
        worker.stop()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title='HealthBridge API', version='2.0.0', lifespan=lifespan, docs_url=f'{API}/docs', openapi_url=f'{API}/openapi.json', redoc_url=None)
    errors.install(app)
    origins = settings.origins

    app.add_middleware(GZipMiddleware, minimum_size=1024)
    app.add_middleware(CORSMiddleware, allow_origins=origins, allow_credentials=True,
                       allow_methods=['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], allow_headers=['Content-Type', 'X-Request-ID'])

    @app.middleware('http')
    async def guard(request: Request, call_next):
        rid = hb_logging.new_request_id(request.headers.get('x-request-id'))
        hb_logging.request_id.set(rid)
        if request.method not in ('GET', 'HEAD', 'OPTIONS'):
            origin = request.headers.get('origin')
            if origin and origin.rstrip('/') not in origins and origin.rstrip('/') != str(request.base_url).rstrip('/'):
                return JSONResponse({'detail': 'This request came from a site that is not allowed.', 'code': 'bad_origin'}, status_code=403)
        started = time.perf_counter()
        response: Response = await call_next(request)
        elapsed = (time.perf_counter() - started) * 1000
        response.headers['X-Request-ID'] = rid
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['X-Frame-Options'] = 'SAMEORIGIN'
        response.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
        response.headers['Permissions-Policy'] = 'camera=(), microphone=(), geolocation=()'
        if request.url.path.startswith('/api/'):
            response.headers.setdefault('Cache-Control', 'no-store')
            if not request.url.path.endswith('/events'):
                log.info('request', extra={'method': request.method, 'path': request.url.path, 'status': response.status_code, 'ms': round(elapsed, 1)})
        if settings.static_dir:
            response.headers['Content-Security-Policy'] = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
                                                           "font-src 'self'; connect-src 'self'; frame-src 'self'; object-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'")
        if settings.cookie_secure:
            response.headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains'
        return response

    for module in (system, auth, invitations, patients, health, records, briefs, conversations, care, schedule, notifications):
        app.include_router(module.router, prefix=API)

    if settings.static_dir:
        mount_frontend(app, Path(settings.static_dir))
    return app


def mount_frontend(app: FastAPI, root: Path) -> None:
    """Serve the built single-page app; unknown paths fall back to index.html for client routing."""
    index = root / 'index.html'
    if (root / 'assets').is_dir():
        app.mount('/assets', StaticFiles(directory=root / 'assets'), name='assets')

    @app.get('/{path:path}', include_in_schema=False)
    async def spa(path: str):
        if path.startswith('api/'):
            return JSONResponse({'detail': 'Not found.', 'code': 'not_found'}, status_code=404)
        candidate = (root / path).resolve()
        if path and candidate.is_file() and root.resolve() in candidate.parents:
            return FileResponse(candidate)
        return FileResponse(index, headers={'Cache-Control': 'no-cache'})


app = create_app()
