"""Refuse request bodies that are larger than any screen in the app sends."""

from __future__ import annotations

from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

JSON_LIMIT = 512 * 1024


class BodyLimit:
    """Checks the declared length, then counts what really arrives, since a caller can lie or send chunks."""

    def __init__(self, app: ASGIApp, upload_limit: int):
        self.app = app
        self.upload_limit = upload_limit + 64 * 1024  # room for the multipart wrapper

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope['type'] != 'http':
            await self.app(scope, receive, send)
            return
        headers = dict(scope['headers'])
        is_upload = headers.get(b'content-type', b'').startswith(b'multipart/form-data')
        limit = self.upload_limit if is_upload and scope['path'].endswith('/records') else JSON_LIMIT
        declared = headers.get(b'content-length', b'')
        seen = int(declared) if declared.isdigit() and int(declared) > limit else 0

        async def counted() -> Message:
            nonlocal seen
            if seen > limit:
                raise HTTPException(413, 'That is too large to send.')
            message = await receive()
            if message['type'] == 'http.request':
                seen += len(message.get('body', b''))
                if seen > limit:
                    raise HTTPException(413, 'That is too large to send.')
            return message

        await self.app(scope, counted, send)
