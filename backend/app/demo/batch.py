"""Collects documents and sequence numbers in memory, so the demo is a handful of bulk writes."""

from __future__ import annotations

from pymongo import UpdateOne

from ..core import db
from .people import CLINIC_ID


class Batch:
    def __init__(self):
        self.documents: dict[str, list[dict]] = {}
        self.sequence: dict[str, int] = {}
        self.care_team: set[tuple[str, str]] = set()

    def add(self, collection: str, row: dict) -> dict:
        row = {'_id': db.new_id(), **row}
        self.documents.setdefault(collection, []).append(row)
        return row

    def number(self, name: str) -> int:
        self.sequence[name] = self.sequence.get(name, 0) + 1
        return self.sequence[name]

    def write(self) -> None:
        database = db.db()
        for name, rows in self.documents.items():
            database[name].insert_many(rows)
        if self.care_team:
            database.care_team.insert_many(
                [
                    {
                        '_id': db.new_id(),
                        'clinician_id': doctor,
                        'patient_id': patient,
                        'organization_id': CLINIC_ID,
                        'created_at': db.now(),
                    }
                    for doctor, patient in sorted(self.care_team)
                ]
            )
        if self.sequence:
            database.counters.bulk_write(
                [
                    UpdateOne({'_id': name}, {'$max': {'value': value}}, upsert=True)
                    for name, value in self.sequence.items()
                ]
            )
