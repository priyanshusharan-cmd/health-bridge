"""One error shape for every failure: {"detail": message, "code": slug, "fields": {name: message}}."""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pymongo.errors import DuplicateKeyError, PyMongoError
from redis.exceptions import RedisError
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger('healthbridge.errors')


class AppError(Exception):
    def __init__(self, status: int, message: str, code: str = 'error', fields: dict | None = None):
        super().__init__(message)
        self.status, self.message, self.code, self.fields = status, message, code, fields


def not_found(what: str = 'That item') -> AppError:
    return AppError(404, f'{what} was not found.', 'not_found')


def forbidden(message: str = 'You do not have access to this.') -> AppError:
    return AppError(403, message, 'forbidden')


def conflict(message: str, code: str = 'conflict') -> AppError:
    return AppError(409, message, code)


def invalid(message: str, fields: dict | None = None) -> AppError:
    return AppError(422, message, 'invalid', fields)


def _body(message: str, code: str, fields: dict | None = None) -> dict:
    body = {'detail': message, 'code': code}
    if fields:
        body['fields'] = fields
    return body


def _field_message(error: dict) -> str:
    msg = error.get('msg', 'Invalid value.')
    if msg.startswith('Value error, '):
        msg = msg[len('Value error, ') :]
    kind = error.get('type', '')
    ctx = error.get('ctx') or {}
    if kind == 'string_too_short':
        return (
            'This is required.'
            if ctx.get('min_length', 1) <= 1
            else f'Use at least {ctx["min_length"]} characters.'
        )
    if kind == 'string_too_long':
        return f'Keep this under {ctx.get("max_length")} characters.'
    if kind == 'missing':
        return 'This is required.'
    return msg[0].upper() + msg[1:] if msg else 'Invalid value.'


def install(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def app_error(_: Request, exc: AppError):
        return JSONResponse(_body(exc.message, exc.code, exc.fields), status_code=exc.status)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_: Request, exc: StarletteHTTPException):
        message = exc.detail if isinstance(exc.detail, str) else 'Request failed.'
        code = {
            401: 'unauthenticated',
            403: 'forbidden',
            404: 'not_found',
            405: 'method_not_allowed',
            429: 'rate_limited',
        }.get(exc.status_code, 'error')
        return JSONResponse(
            _body(message, code), status_code=exc.status_code, headers=getattr(exc, 'headers', None)
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError):
        fields: dict[str, str] = {}
        for error in exc.errors():
            loc = [str(part) for part in error.get('loc', []) if part not in ('body', 'query', 'path')]
            fields['.'.join(loc) or 'request'] = _field_message(error)
        first = next(iter(fields.values()), 'Check the highlighted fields.')
        message = first if len(fields) == 1 else 'Check the highlighted fields.'
        return JSONResponse(_body(message, 'invalid', fields), status_code=422)

    @app.exception_handler(OverflowError)
    async def out_of_range(_: Request, exc: OverflowError):
        """A number too big to store, or a date outside the calendar."""
        return JSONResponse(_body('That number or date is out of range.', 'invalid'), status_code=422)

    @app.exception_handler(DuplicateKeyError)
    async def duplicate(_: Request, exc: DuplicateKeyError):
        return JSONResponse(_body('That already exists.', 'duplicate'), status_code=409)

    @app.exception_handler(PyMongoError)
    async def database_error(_: Request, exc: PyMongoError):
        transient = getattr(exc, 'has_error_label', lambda _: False)('TransientTransactionError')
        log.exception('database error')
        if transient:
            return JSONResponse(
                _body('Another change was saved at the same time. Try again.', 'write_conflict'),
                status_code=409,
            )
        return JSONResponse(
            _body('The database is not responding. Try again in a moment.', 'database_unavailable'),
            status_code=503,
        )

    @app.exception_handler(RedisError)
    async def cache_error(_: Request, exc: RedisError):
        log.exception('redis error')
        return JSONResponse(
            _body('A background service is not responding. Try again in a moment.', 'cache_unavailable'),
            status_code=503,
        )
