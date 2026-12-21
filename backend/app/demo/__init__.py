"""A shared demo clinic with invented patients, rebuilt once a day.

    people.py     who works at the clinic and who its patients are
    documents.py  the patients' past reports and letters
    charts.py     what each patient's chart holds
    activity.py   finished visits, and the clinic as it stands right now
    workspace.py  building, opening and resetting it

Nobody signs in to it with a password: `POST /demo/session` opens one of its roles directly.
"""

from .people import CLINIC_ID
from .workspace import ensure, open_as, roles

__all__ = ['CLINIC_ID', 'ensure', 'open_as', 'roles']
