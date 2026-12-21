"""A standalone background worker:  python -m app.worker"""

import threading

from .core import db
from .core import logging as hb_logging
from .services import jobs
from .services import uploads as _uploads  # noqa: F401  registers the document jobs


def main() -> None:
    hb_logging.configure()
    db.ensure_indexes()
    worker = jobs.Worker()
    worker.start()
    try:
        threading.Event().wait()
    except KeyboardInterrupt:
        worker.stop()


if __name__ == '__main__':
    main()
