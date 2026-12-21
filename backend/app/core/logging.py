"""JSON logs with a request id that is also returned to the client as X-Request-ID."""

import json
import logging
import sys
import time
import uuid
from contextvars import ContextVar

request_id: ContextVar[str] = ContextVar('request_id', default='-')

_STANDARD = set(vars(logging.makeLogRecord({})).keys()) | {'message', 'asctime'}


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        entry = {
            'ts': time.strftime('%Y-%m-%dT%H:%M:%S', time.gmtime(record.created))
            + f'.{int(record.msecs):03d}Z',
            'level': record.levelname.lower(),
            'logger': record.name,
            'msg': record.getMessage(),
            'request_id': request_id.get(),
        }
        for k, v in vars(record).items():
            if k not in _STANDARD and not k.startswith('_'):
                entry[k] = v
        if record.exc_info:
            entry['exc'] = self.formatException(record.exc_info)
        return json.dumps(entry, default=str)


def configure(level: str = 'INFO', json_logs: bool = True) -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(
        JsonFormatter() if json_logs else logging.Formatter('%(levelname)s %(name)s: %(message)s')
    )
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(level)
    logging.getLogger('uvicorn.access').disabled = True
    logging.getLogger('pymongo').setLevel(logging.WARNING)


def new_request_id(incoming: str | None) -> str:
    if incoming and 8 <= len(incoming) <= 64 and incoming.replace('-', '').isalnum():
        return incoming
    return uuid.uuid4().hex[:16]
