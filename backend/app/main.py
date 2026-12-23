"""HealthBridge API."""

from __future__ import annotations

import logging
import time
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from . import demo
from .api.routes import (
    account,
    auth,
    billing,
    briefs,
    care,
    catalogue,
    clinic,
    consultations,
    conversations,
    directory,
    health,
    invitations,
    lab,
    notifications,
    patients,
    queue,
    records,
    schedule,
    sign_in_email,
    site,
    staff,
    system,
    two_step,
)
from .api.routes import demo as demo_routes
from .core import db, errors
from .core import logging as hb_logging
from .core.config import get_settings
from .core.cookies import share_with_website
from .core.limits import BodyLimit
from .services import jobs, uploads

log = logging.getLogger('healthbridge')
API = '/api/v1'
ROUTES = (
    system,
    site,
    demo_routes,
    auth,
    account,
    sign_in_email,
    two_step,
    invitations,
    patients,
    health,
    records,
    briefs,
    conversations,
    care,
    schedule,
    directory,
    queue,
    consultations,
    lab,
    billing,
    catalogue,
    clinic,
    staff,
    notifications,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    hb_logging.configure(json_logs=settings.is_production)
    if settings.problems():
        raise RuntimeError('HealthBridge cannot start safely: ' + ' '.join(settings.problems()))
    if settings.is_production and settings.mail_mode == 'off':
        log.warning(
            'no mail service is set up: open sign-up, new-device codes and password reset by email are off'
        )
    if settings.is_production and not settings.contact_email:
        log.warning(
            'CONTACT_EMAIL is not set: the contact page and the privacy policy have no address to show'
        )
    db.ensure_indexes()
    if demo.ensure():
        log.info('demo clinic built for today')
    worker = None
    if settings.run_worker and not settings.jobs_inline:
        worker = jobs.Worker()
        worker.start()
        uploads.recover_stale()
    log.info(
        'api ready', extra={'environment': settings.environment, 'transactions': db.supports_transactions()}
    )
    yield
    if worker:
        worker.stop()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title='HealthBridge API',
        version='2.0.0',
        lifespan=lifespan,
        redoc_url=None,
        docs_url=None if settings.is_production else f'{API}/docs',
        openapi_url=None if settings.is_production else f'{API}/openapi.json',
    )
    errors.install(app)
    origins = settings.origins

    app.add_middleware(BodyLimit, upload_limit=settings.upload_max_bytes)
    app.add_middleware(GZipMiddleware, minimum_size=1024)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
        allow_headers=['Content-Type', 'X-Request-ID'],
    )

    @app.middleware('http')
    async def guard(request: Request, call_next):
        rid = hb_logging.new_request_id(request.headers.get('x-request-id'))
        hb_logging.request_id.set(rid)
        origin = request.headers.get('origin', '').rstrip('/')
        elsewhere = bool(origin) and urlsplit(origin).netloc != request.headers.get('host')
        # Browsers always send one of these on a write from another site.
        not_allowed = (elsewhere and origin not in origins) or (
            not origin and request.headers.get('sec-fetch-site') == 'cross-site'
        )
        if not_allowed and request.method not in ('GET', 'HEAD', 'OPTIONS'):
            return JSONResponse(
                {'detail': 'This request came from a site that is not allowed.', 'code': 'bad_origin'},
                status_code=403,
            )
        started = time.perf_counter()
        response: Response = await call_next(request)
        elapsed = (time.perf_counter() - started) * 1000
        if elsewhere and origin in origins and settings.cookie_secure:
            share_with_website(response)
        response.headers['X-Request-ID'] = rid
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['X-Frame-Options'] = 'SAMEORIGIN'
        response.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
        response.headers['Cross-Origin-Opener-Policy'] = 'same-origin'
        response.headers['Cross-Origin-Resource-Policy'] = 'same-origin'
        response.headers['Permissions-Policy'] = 'camera=(), microphone=(), geolocation=()'
        if request.url.path.startswith('/api/'):
            response.headers.setdefault('Cache-Control', 'no-store')
            if not request.url.path.endswith('/events'):
                # The route, not the address: some addresses carry a secret, such as an invitation link.
                route = getattr(request.scope.get('route'), 'path', '(no route)')
                log.info(
                    'request',
                    extra={
                        'method': request.method,
                        'path': route,
                        'status': response.status_code,
                        'ms': round(elapsed, 1),
                    },
                )
        if request.url.path.startswith('/api/') and not request.url.path.endswith(('/file', '/docs')):
            response.headers['Content-Security-Policy'] = "default-src 'none'; frame-ancestors 'none'"
        elif settings.static_dir:
            response.headers['Content-Security-Policy'] = (
                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
                "font-src 'self'; connect-src 'self'; frame-src 'self' blob:; object-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'"
            )
        if settings.cookie_secure:
            response.headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains'
        return response

    for module in ROUTES:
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
