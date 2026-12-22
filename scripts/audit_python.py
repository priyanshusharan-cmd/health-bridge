"""Checks the API's libraries for known vulnerabilities.

    python scripts/audit_python.py

Fails on every finding except those listed here with a reason. An exception ends by itself: once a fixed version is
released, the finding fails again until the library is updated.
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

LOCK = Path(__file__).resolve().parents[1] / 'backend' / 'requirements.lock.txt'

NOT_AFFECTED = {
    'CVE-2026-137940': 'Pillow, dividing the pixels of a crafted TIFF with ImageMath. HealthBridge opens only PNG and '
    'JPEG, and does not use ImageMath. See test_a_crafted_tiff_is_never_opened.',
}


def findings() -> list[dict]:
    """One entry per vulnerability, with the library it is in."""
    command = ['pip-audit', '-r', str(LOCK), '--no-deps', '--disable-pip', '--format', 'json']
    result = subprocess.run(command, capture_output=True, text=True, check=False)
    if not result.stdout.strip():
        sys.exit(f'pip-audit did not finish:\n{result.stderr}')
    libraries = json.loads(result.stdout)['dependencies']
    return [
        {'library': f'{x["name"]} {x["version"]}', **found} for x in libraries for found in x.get('vulns', [])
    ]


def main() -> int:
    failed = False
    for found in findings():
        reason = NOT_AFFECTED.get(found['id'])
        fixed = ', '.join(found['fix_versions'])
        if reason and not fixed:
            print(f'Not affected: {found["id"]} in {found["library"]}. {reason}')
            continue
        failed = True
        print(f'Vulnerable: {found["id"]} in {found["library"]}. Fixed in: {fixed or "no version yet"}')
    print('Update the libraries above.' if failed else 'No known vulnerability affects HealthBridge.')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
