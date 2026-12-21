"""Rebuild the demo clinic by hand:  python -m app.demo"""

from ..core import clock, db
from ..core import logging as hb_logging
from ..core.config import get_settings
from .workspace import build, clear

hb_logging.configure(json_logs=False)
if get_settings().demo_enabled:
    db.ensure_indexes()
    clear()
    build(clock.today().isoformat())
    print('The demo clinic has been rebuilt.')
else:
    print('The demo clinic is switched off (DEMO_ENABLED=false).')
