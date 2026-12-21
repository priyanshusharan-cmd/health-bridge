"""Reads one uploaded file in a process of its own.

Uploaded files are untrusted and the PDF, image and OCR libraries are large. A file built to crash them or
to eat memory takes down this short-lived process, not the API. It gets no secrets: the parent passes a
bare environment, the file on stdin and nothing else.
"""

from __future__ import annotations

import json
import resource
import sys

MEMORY = 1536 * 1024 * 1024
CPU_SECONDS = 150


def restrict() -> None:
    resource.setrlimit(resource.RLIMIT_CPU, (CPU_SECONDS, CPU_SECONDS))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_FSIZE, (64 * 1024 * 1024, 64 * 1024 * 1024))
    if sys.platform == 'linux':  # macOS does not enforce this one
        resource.setrlimit(resource.RLIMIT_AS, (MEMORY, MEMORY))


def main() -> None:
    restrict()
    head = json.loads(sys.stdin.buffer.readline())
    data = sys.stdin.buffer.read()
    from .extraction import read_document_detailed

    try:
        text, media, meta = read_document_detailed(data, head['filename'], head['lang'])
        out = {'text': text, 'media': media, 'meta': meta}
    except ValueError as exc:
        out = {'refused': str(exc)}
    sys.stdout.write(json.dumps(out))


if __name__ == '__main__':
    main()
