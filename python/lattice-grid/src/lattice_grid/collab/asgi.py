"""An ASGI WebSocket app for the doc server: a port of socket.ts.

It needs no framework. Mount it as a plain ASGI app, for example in Starlette:
``WebSocketRoute("/collab", CollabWebSocket(server))``. Authenticate the socket before it gets
here (for example in a middleware): the server trusts the client ID of the join.
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import Awaitable, Callable, MutableMapping
from typing import Any, NoReturn

from lattice_grid.collab.server import Connection, DocServer
from lattice_grid.collab.wire import Json

Scope = MutableMapping[str, Any]
Receive = Callable[[], Awaitable[MutableMapping[str, Any]]]
SendEvent = Callable[[MutableMapping[str, Any]], Awaitable[None]]


def _no_constant(name: str) -> NoReturn:
    # JSON.parse rejects NaN and Infinity; Python accepts them by default.
    raise ValueError(f"{name} is not JSON")


class CollabWebSocket:
    """Connects each WebSocket to the doc server. Each message is JSON text.

    A message longer than `max_bytes` characters (default 1 MB, as Node) or one that is not JSON
    gets a reject and is not parsed further.
    """

    def __init__(self, server: DocServer, max_bytes: int = 1_000_000) -> None:
        self.server = server
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: SendEvent) -> None:
        if scope["type"] != "websocket":
            raise ValueError("Lattice: CollabWebSocket serves only the websocket scope")
        if (await receive())["type"] != "websocket.connect":
            return
        await send({"type": "websocket.accept"})
        # The server sends from sync code; one writer keeps the order.
        out: asyncio.Queue[Json] = asyncio.Queue()

        async def write() -> None:
            while True:
                message = await out.get()
                await send({"type": "websocket.send", "text": json.dumps(message)})

        writer = asyncio.ensure_future(write())
        conn = self.server.connect(out.put_nowait)

        try:
            while (event := await receive())["type"] != "websocket.disconnect":
                if event["type"] == "websocket.receive":
                    self._receive(event, conn, out)
        finally:
            conn.close()
            writer.cancel()

    def _receive(
        self, event: MutableMapping[str, Any], conn: Connection, out: asyncio.Queue[Json]
    ) -> None:
        data, reason = self._parse(event)
        if reason is None:
            conn.receive(data)
        else:
            out.put_nowait({"v": 1, "type": "reject", "docId": "", "opId": None, "reason": reason})

    def _parse(self, event: MutableMapping[str, Any]) -> tuple[Any, str | None]:
        """The JSON of a message, or the reason to refuse it."""
        raw = event.get("text")
        try:
            if raw is None:
                raw = bytes(event.get("bytes") or b"").decode("utf-8")
            if len(raw) > self.max_bytes:
                return None, "too_large"
            return json.loads(raw, parse_constant=_no_constant), None
        except (ValueError, RecursionError):
            return None, "bad_message"
