"""Field types shared by the request models."""

from __future__ import annotations

import re
from typing import Annotated

from pydantic import AfterValidator, Field

_EMAIL = re.compile(r'^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$')


def clean_email(value: str) -> str:
    value = value.strip().lower()
    if not _EMAIL.match(value):
        raise ValueError('Enter a valid email address.')
    return value


Email = Annotated[str, Field(max_length=200), AfterValidator(clean_email)]
