"""Sign-in cookies when the website is served from another address than the API."""

from __future__ import annotations

import re

from starlette.responses import Response

SAME_SITE = re.compile(rb'samesite=(?:lax|strict)', re.I)


def share_with_website(response: Response) -> None:
    """Let the browser keep these cookies for a request that came from the website's own address.

    `Partitioned` ties each cookie to the site it was set from: a page elsewhere that calls the API gets none.
    """
    response.raw_headers[:] = [
        (name, SAME_SITE.sub(b'SameSite=None', value) + b'; Partitioned' if name == b'set-cookie' else value)
        for name, value in response.raw_headers
    ]
