"""Background jobs on a Redis Stream with a consumer group.

Jobs are acknowledged only after their handler finishes, so a worker that dies mid-job leaves
the entry pending; another worker reclaims it after IDLE_MS. Handlers must be idempotent.
"""

from __future__ import annotations

import json
import logging
import os
import socket
import threading
from collections.abc import Callable

from redis.exceptions import ResponseError

from ..core import cache
from ..core.config import get_settings

log = logging.getLogger('healthbridge.jobs')

STREAM = cache.key('jobs')
GROUP = 'workers'
IDLE_MS = 120_000
MAX_ATTEMPTS = 3

HANDLERS: dict[str, Callable[[dict], None]] = {}


def handler(kind: str):
    def register(fn):
        HANDLERS[kind] = fn
        return fn

    return register


def enqueue(kind: str, payload: dict) -> str | None:
    if get_settings().jobs_inline:
        run(kind, payload)
        return None
    return cache.r().xadd(
        STREAM, {'kind': kind, 'payload': json.dumps(payload)}, maxlen=20_000, approximate=True
    )


def depth() -> int:
    try:
        info = cache.r().xinfo_groups(STREAM)
        return sum(int(g.get('pending', 0)) + int(g.get('lag', 0) or 0) for g in info)
    except ResponseError:
        return 0


def run(kind: str, payload: dict) -> None:
    fn = HANDLERS.get(kind)
    if not fn:
        log.error('unknown job kind', extra={'kind': kind})
        return
    fn(payload)


def ensure_group() -> None:
    try:
        cache.r().xgroup_create(STREAM, GROUP, id='0', mkstream=True)
    except ResponseError as exc:
        if 'BUSYGROUP' not in str(exc):
            raise


class Worker:
    def __init__(self, name: str | None = None):
        self.name = name or f'{socket.gethostname()}-{os.getpid()}'
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        ensure_group()
        self._thread = threading.Thread(target=self.loop, name='hb-worker', daemon=True)
        self._thread.start()
        log.info('worker started', extra={'consumer': self.name})

    def stop(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=8)

    def handle(self, entry_id: str, fields: dict) -> None:
        kind = fields.get('kind', '')
        try:
            payload = json.loads(fields.get('payload') or '{}')
            run(kind, payload)
        except Exception:
            log.exception('job failed', extra={'kind': kind, 'entry': entry_id})
            pending = cache.r().xpending_range(STREAM, GROUP, min=entry_id, max=entry_id, count=1)
            deliveries = pending[0]['times_delivered'] if pending else MAX_ATTEMPTS
            if deliveries < MAX_ATTEMPTS:
                return  # stays pending; reclaimed after IDLE_MS
            failed = HANDLERS.get(kind + ':failed')
            if failed:
                try:
                    failed(json.loads(fields.get('payload') or '{}'))
                except Exception:
                    log.exception('failure handler crashed')
        cache.r().xack(STREAM, GROUP, entry_id)

    def loop(self) -> None:
        client = cache.r()
        while not self._stop.is_set():
            try:
                _, claimed, _ = client.xautoclaim(
                    STREAM, GROUP, self.name, min_idle_time=IDLE_MS, start_id='0-0', count=5
                )
                for entry_id, fields in claimed:
                    if fields:
                        self.handle(entry_id, fields)
                batches = client.xreadgroup(GROUP, self.name, {STREAM: '>'}, count=5, block=2000)
                for _, entries in batches or []:
                    for entry_id, fields in entries:
                        self.handle(entry_id, fields)
            except Exception:
                log.exception('worker loop error')
                self._stop.wait(2)


def main() -> None:
    """Run a standalone worker: python -m app.services.jobs"""
    from ..core import logging as hb_logging
    from ..core.db import ensure_indexes
    from . import uploads  # noqa: F401  registers handlers

    hb_logging.configure()
    ensure_indexes()
    worker = Worker()
    worker.start()
    try:
        threading.Event().wait()
    except KeyboardInterrupt:
        worker.stop()


if __name__ == '__main__':
    main()
