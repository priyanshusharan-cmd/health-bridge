"""Checks that every link and picture in the documentation leads somewhere.

    python scripts/check_links.py

Covers files and headings in this repository. Addresses on the web are not opened.
"""

from __future__ import annotations

import re
import subprocess
import sys
from functools import cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LINK = re.compile(r'\]\(([^)\s]+)\)|(?:src|srcset|href)="([^"]+)"')
CODE = re.compile(r'```.*?```|`[^`\n]*`', re.S)


def documents() -> list[Path]:
    """Every document in the repository, except the archive, which is kept as it was."""
    listed = subprocess.run(
        ['git', 'ls-files', '*.md', ':!docs/archive'], cwd=ROOT, capture_output=True, text=True, check=True
    )
    return [ROOT / name for name in listed.stdout.splitlines()]


@cache
def anchors(file: Path) -> set[str]:
    """The names GitHub gives to headings, and the ones written by hand."""
    text = re.sub(r'```.*?```', '', file.read_text(), flags=re.S)
    headings = re.findall(r'^#+ (.+)$', text, re.M)
    slugs = {re.sub(r'[^\w\- ]', '', h.lower()).strip().replace(' ', '-') for h in headings}
    return slugs | set(re.findall(r'id="([^"]+)"', text))


def problem(source: Path, link: str) -> str | None:
    if re.match(r'[a-z]+:', link):
        return None
    path, _, anchor = link.partition('#')
    target = (source.parent / path).resolve() if path else source
    if not target.exists():
        return 'no such file'
    if anchor and target.suffix == '.md' and anchor not in anchors(target):
        return 'no such heading'
    return None


def main() -> int:
    broken = 0
    for file in documents():
        for match in LINK.finditer(CODE.sub('', file.read_text())):
            link = match[1] or match[2]
            if why := problem(file, link):
                broken += 1
                print(f'{file.relative_to(ROOT)}: {link} ({why})')
    print(f'{len(documents())} documents checked, {broken} broken links')
    return 1 if broken else 0


if __name__ == '__main__':
    sys.exit(main())
