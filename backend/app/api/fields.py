"""Input types shared by the request models, so each rule is written once."""

from __future__ import annotations

import re
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, BeforeValidator, Field, model_validator

from ..core import clock
from ..core.security import password_problem

EARLIEST_BIRTH_YEAR = 1900
CLOCK_DRIFT = timedelta(minutes=5)  # a phone's clock may run a little ahead of the server's
_EMAIL = re.compile(r'^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$')


def _email(value: str) -> str:
    value = value.strip().lower()
    if not _EMAIL.match(value):
        raise ValueError('Enter a valid email address.')
    return value


def _strong(value: str) -> str:
    if problem := password_problem(value):
        raise ValueError(problem)
    return value


def _birth_date(value: date) -> date:
    if value > clock.today() or value.year < EARLIEST_BIRTH_YEAR:
        raise ValueError('Enter a real date of birth.')
    return value


def _phone(value: str) -> str:
    if not 6 <= len(re.sub(r'\D', '', value)) <= 15:
        raise ValueError('Enter a phone number with 6 to 15 digits.')
    return value.strip()


def _one_line(value: Any) -> Any:
    """Runs before the length is checked, so spaces alone do not count as a name."""
    return ' '.join(value.split()) if isinstance(value, str) else value


Email = Annotated[str, Field(max_length=200), AfterValidator(_email)]
OptionalEmail = Annotated[
    str, Field(max_length=200), AfterValidator(lambda value: _email(value) if value.strip() else '')
]
Password = Annotated[str, Field(min_length=1, max_length=200)]
NewPassword = Annotated[Password, AfterValidator(_strong)]
Phone = Annotated[str, Field(min_length=6, max_length=24), AfterValidator(_phone)]
BirthDate = Annotated[date, AfterValidator(_birth_date)]
OneLine = Annotated[str, BeforeValidator(_one_line)]
Sex = Literal['female', 'male', 'other', 'unspecified']
StaffRole = Literal['clinician', 'nurse', 'reception', 'lab', 'admin']


class ReasonIn(BaseModel):
    reason: str = Field(min_length=3, max_length=300)


# ---------- Readings ----------

VitalType = Literal['blood_pressure', 'heart_rate', 'weight', 'glucose', 'temperature', 'spo2']
VITALS: dict[str, tuple[str, tuple[float, float] | None]] = {  # unit, and the range a person can have
    'blood_pressure': ('mmHg', None),
    'heart_rate': ('bpm', (20, 250)),
    'weight': ('kg', (1, 400)),
    'glucose': ('mg/dL', (20, 700)),
    'temperature': ('°C', (30, 45)),
    'spo2': ('%', (50, 100)),
}
VITAL_NAMES = {  # as a person would say it, for error messages about several readings at once
    'heart_rate': 'Pulse',
    'weight': 'Weight',
    'glucose': 'Blood sugar',
    'temperature': 'Temperature',
    'spo2': 'Oxygen',
}


class VitalIn(BaseModel):
    type: VitalType
    value: float | None = None
    systolic: int | None = None
    diastolic: int | None = None
    context: Literal['fasting', 'after_meal', 'random', 'resting', 'after_activity', ''] = ''
    measured_at: datetime | None = None
    note: str = Field(default='', max_length=200)

    @model_validator(mode='after')
    def plausible(self):
        if self.type == 'blood_pressure':
            self._check_pressure()
        else:
            unit, (low, high) = VITALS[self.type]
            if self.value is None or not low <= self.value <= high:
                raise ValueError(f'{VITAL_NAMES[self.type]} must be between {low:g} and {high:g} {unit}.')
        if self.measured_at:
            if self.measured_at.tzinfo is None:
                self.measured_at = self.measured_at.replace(tzinfo=UTC)
            if self.measured_at > datetime.now(UTC) + CLOCK_DRIFT:
                raise ValueError('The reading time is in the future.')
        return self

    def _check_pressure(self) -> None:
        if self.systolic is None or self.diastolic is None:
            raise ValueError('Enter both numbers, like 120/80.')
        in_range = 50 <= self.systolic <= 260 and 30 <= self.diastolic <= 160
        if not in_range or self.diastolic >= self.systolic:
            raise ValueError(
                'The blood pressure values are outside the expected range. Check the reading and try again.'
            )

    def measured(self) -> dict:
        """The reading as it is stored: blood pressure as two numbers, everything else as one."""
        pressure = self.type == 'blood_pressure'
        return {
            'type': self.type,
            'unit': VITALS[self.type][0],
            'value': None if pressure else self.value,
            'systolic': self.systolic if pressure else None,
            'diastolic': self.diastolic if pressure else None,
        }
