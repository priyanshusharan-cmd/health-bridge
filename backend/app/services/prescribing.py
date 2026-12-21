"""Compares a prescription with the patient's allergies.

Names only, with a few well-known name families. It is a prompt to look again, not a drug-interaction
service.
"""

from __future__ import annotations

import re

from ..core import db

ALLERGY_FAMILIES = [
    {
        'penicillin',
        'amoxicillin',
        'amoxycillin',
        'ampicillin',
        'piperacillin',
        'cloxacillin',
        'flucloxacillin',
        'augmentin',
        'co-amoxiclav',
    },
    {
        'sulfa',
        'sulpha',
        'sulfonamide',
        'sulfamethoxazole',
        'cotrimoxazole',
        'co-trimoxazole',
        'sulfasalazine',
        'sulfadiazine',
    },
    {'aspirin', 'nsaid', 'nsaids', 'ibuprofen', 'diclofenac', 'naproxen', 'aceclofenac', 'ketorolac'},
]

GENERIC = {
    'acid',
    'drug',
    'drugs',
    'tablet',
    'tab',
    'capsule',
    'cap',
    'syrup',
    'sodium',
    'medicine',
    'medicines',
    'allergy',
    'and',
}


def _words(text: str) -> set[str]:
    return set(re.findall(r'[a-z][a-z-]{2,}', text.lower())) - GENERIC


def allergy_matches(patient_id: str, prescription: list[dict]) -> list[dict]:
    """Prescribed names that match a listed allergy, directly or through a well-known name family."""
    out = []
    for allergy in db.db().allergies.find({'patient_id': patient_id}):
        listed = _words(allergy['substance'])
        related = listed | {w for family in ALLERGY_FAMILIES if family & listed for w in family}
        for item in prescription:
            if _words(item['name']) & related:
                out.append(
                    {
                        'medicine': item['name'],
                        'allergy': allergy['substance'],
                        'reaction': allergy.get('reaction', ''),
                        'severity': allergy.get('severity', 'unknown'),
                    }
                )
    return out
