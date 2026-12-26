"""The op log server for sheet docs: a port of packages/server/src/collab/server.ts.

The server holds the truth: it orders the submits, applies each op that still fits the current
state, recalcs with the engine and sends the applied ops and the changes to every client. It has
no transport; see `lattice_grid.collab.asgi` for a WebSocket.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, TypeVar

from lattice_grid.collab.engine import FormulaEngine
from lattice_grid.collab.model import DocModel
from lattice_grid.collab.store import CollabStore, LogEntry
from lattice_grid.collab.wire import Json, parse_client_message

# The ops of the model only: the engine does not get them.
_MODEL_OPS = frozenset({"setNote", "freeze", "resizeCols", "resizeRows"})

T = TypeVar("T")
_log = logging.getLogger(__name__)
Send = Callable[[Json], None]


@dataclass
class _Conn:
    out: Send
    doc: _OpenDoc | None = None
    client_id: str | None = None
    name: str | None = None
    closed: bool = False

    def send(self, message: Json) -> None:
        if self.closed:
            return
        try:
            self.out(message)
        except Exception:
            # The socket is gone. The other links must still get their messages.
            self.close()

    def reject(self, doc_id: str, op_id: str | None, reason: str) -> None:
        self.send({"v": 1, "type": "reject", "docId": doc_id, "opId": op_id, "reason": reason})

    def attach(self, doc: _OpenDoc, join: Json) -> None:
        """Puts the link on a doc. A link has one doc and one client ID at a time."""
        if self.doc is not doc or self.client_id != join["clientId"]:
            self.leave()
        self.doc = doc
        self.client_id = join["clientId"]
        self.name = join.get("name", join["clientId"])
        doc.conns[id(self)] = self

    def leave(self) -> None:
        """Takes the link off its doc, and tells the other clients."""
        doc, client_id = self.doc, self.client_id
        if doc is None or client_id is None:
            return
        doc.conns.pop(id(self), None)
        self.doc = None
        p = doc.presence.get(client_id)
        if p is not None and p.conn is self:
            del doc.presence[client_id]
        for c in list(doc.conns.values()):
            c.send({"v": 1, "type": "leave", "docId": doc.id, "clientId": client_id})

    def close(self) -> None:
        self.closed = True
        self.leave()


@dataclass
class _Presence:
    name: str
    state: Json
    conn: _Conn


@dataclass
class _OpenDoc:
    id: str
    seq: int
    model: DocModel
    engine: FormulaEngine
    # "clientId opId" to seq, so a resent submit is applied once.
    done: dict[str, int]
    # An ordered set.
    conns: dict[int, _Conn] = field(default_factory=dict)
    presence: dict[str, _Presence] = field(default_factory=dict)
    queue: asyncio.Future[Any] | None = None
    # The model or the engine is not the state of the log: go back to the log before more work.
    stale: bool = False


def _key(client_id: str, op_id: str) -> str:
    return f"{client_id} {op_id}"


async def _after(prev: asyncio.Future[Any] | None, fn: Callable[[], Awaitable[T]]) -> T:
    if prev is not None:
        await asyncio.wait([prev])
    return await fn()


class Connection:
    """One client link. The transport calls `receive` for each message and `close` at the end."""

    def __init__(self, server: DocServer, send: Send) -> None:
        self._server = server
        self._conn = _Conn(send)
        self._chain: asyncio.Future[None] | None = None

    def receive(self, data: object) -> asyncio.Future[None]:
        """Takes one parsed JSON message. It never raises.

        The messages of one link run in order, also when the transport does not wait: call it
        in order, and await the result when you want to know that the server acted.
        """
        task = asyncio.ensure_future(
            _after(self._chain, lambda: self._server._handle(self._conn, data))
        )
        self._chain = task
        return task

    def close(self) -> None:
        self._conn.close()


class DocServer:
    """The op log server (plan 8.4).

    `engine` makes a new engine for each open doc, for example `IronCalcEngine`.
    `snapshot_every` saves a snapshot after each N sequenced submits.
    """

    def __init__(
        self,
        store: CollabStore,
        engine: Callable[[], FormulaEngine],
        snapshot_every: int = 100,
    ) -> None:
        self._store = store
        self._engine = engine
        self._snapshot_every = snapshot_every
        self._docs: dict[str, asyncio.Future[_OpenDoc | None]] = {}

    async def create(self, doc_id: str, doc: Json) -> None:
        """Makes a new doc at seq 0."""
        model = DocModel(doc)
        await self._store.save_snapshot(
            doc_id, {"seq": 0, "doc": model.to_doc(), "axes": model.axes()}
        )

    def connect(self, send: Send) -> Connection:
        return Connection(self, send)

    async def snapshot(self, doc_id: str) -> Json:
        """The current doc, with the computed values: ``{seq, doc}``."""
        doc = await self._get(doc_id)
        if doc is None:
            raise LookupError(f'Lattice: no doc "{doc_id}"')

        async def read() -> Json:
            return {"seq": doc.seq, "doc": doc.model.to_doc()}

        return await self._serial(doc, read)

    async def history(self, doc_id: str) -> list[LogEntry]:
        """The op log: the version history."""
        return await self._store.entries(doc_id, 0)

    async def doc_at(self, doc_id: str, seq: int) -> Json:
        """The doc as it was after `seq`, from the nearest snapshot and the log."""
        built = await self._rebuild(doc_id, seq)
        if built is None:
            raise LookupError(f'Lattice: no doc "{doc_id}" at seq {seq}')
        return built[0].to_doc()

    async def _rebuild(
        self, doc_id: str, up_to: int | None = None
    ) -> tuple[DocModel, int, list[LogEntry]] | None:
        """The model at the end of the log, its seq, and the entries after the last snapshot."""
        snap = await self._store.snapshot(doc_id, up_to)
        if snap is None:
            return None
        model = DocModel(snap["doc"], snap["axes"])
        entries = await self._store.entries(doc_id, snap["seq"], up_to)
        for entry in entries:
            read: dict[str, Any] = {}
            for op in entry["ops"]:
                model.apply(op, read)
            model.take(entry["changes"])
        return model, int(entries[-1]["seq"] if entries else snap["seq"]), entries

    async def _open(self, doc_id: str) -> _OpenDoc | None:
        built = await self._rebuild(doc_id)
        if built is None:
            return None
        model, seq, _ = built
        engine = self._engine()
        model.take(engine.load(model.sheet_doc()))
        # All entries, so a resend after a restart is applied once also when a snapshot holds it.
        done = {
            _key(e["clientId"], e["opId"]): e["seq"] for e in await self._store.entries(doc_id, 0)
        }
        return _OpenDoc(doc_id, seq, model, engine, done)

    def _get(self, doc_id: str) -> asyncio.Future[_OpenDoc | None]:
        found = self._docs.get(doc_id)
        if found is None:
            found = self._docs[doc_id] = asyncio.ensure_future(self._open(doc_id))

            def forget(f: asyncio.Future[_OpenDoc | None]) -> None:
                # A doc that does not exist yet can be made later.
                if f.cancelled() or f.exception() is not None or f.result() is None:
                    self._docs.pop(doc_id, None)

            found.add_done_callback(forget)
        # A caller that is cancelled must not stop the open for the others.
        return asyncio.shield(found)

    async def _serial(self, doc: _OpenDoc, fn: Callable[[], Awaitable[T]]) -> T:
        """Runs `fn` after the earlier work on the doc, one at a time."""

        async def work() -> T:
            if doc.stale:
                await self._restore(doc)
            return await fn()

        task = asyncio.ensure_future(_after(doc.queue, work))
        doc.queue = task
        # A caller that is cancelled must not stop the work: the next work waits for this task.
        return await asyncio.shield(task)

    async def _restore(self, doc: _OpenDoc) -> None:
        """Goes back to the state of the log."""
        doc.stale = True
        built = await self._rebuild(doc.id)
        if built is None:
            raise LookupError(f'Lattice: no doc "{doc.id}"')
        model, _, entries = built
        model.take(doc.engine.load(model.sheet_doc()))
        doc.model = model
        doc.stale = False
        # A store can save an entry and then fail (the link to the database broke): it counts.
        for entry in entries:
            if entry["seq"] > doc.seq:
                self._publish(doc, entry)

    def _publish(self, doc: _OpenDoc, entry: LogEntry) -> None:
        """The log has the entry: the doc has it too, and each client gets it."""
        doc.seq = entry["seq"]
        doc.done[_key(entry["clientId"], entry["opId"])] = doc.seq
        for c in list(doc.conns.values()):
            c.send({"v": 1, "type": "ops", "docId": doc.id, **entry})

    async def _join(self, conn: _Conn, doc: _OpenDoc, m: Json) -> None:
        if conn.closed:
            return
        conn.attach(doc, m)
        missed = await self._missed(doc, m["sinceSeq"])
        if missed is None:
            now = {"seq": doc.seq, "doc": doc.model.to_doc()}
            conn.send({"v": 1, "type": "snapshot", "docId": doc.id, **now})
        for e in missed or ():
            conn.send({"v": 1, "type": "ops", "docId": doc.id, **e})
        for client_id, p in list(doc.presence.items()):
            if client_id != m["clientId"]:
                conn.send(_presence_message(doc, client_id, p))

    async def _missed(self, doc: _OpenDoc, since: int | None) -> list[LogEntry] | None:
        """The entries after `since`, or None when the client must load a snapshot."""
        if since is None:
            return None
        missed = [] if since > doc.seq else await self._store.entries(doc.id, since)
        # A store can drop old entries: then the client loads a snapshot.
        return missed if len(missed) == doc.seq - since else None

    async def _submit(self, conn: _Conn, doc: _OpenDoc, m: Json) -> None:
        op_id = m["opId"]
        seen = doc.done.get(_key(m["clientId"], op_id))
        if seen is not None:
            conn.send({"v": 1, "type": "ack", "docId": doc.id, "opId": op_id, "seq": seen})
            return
        ops = _apply_fitting(doc.model, m["ops"])
        if not ops:
            conn.reject(doc.id, op_id, "conflict")
            return
        changes = _recalc(doc.engine, ops)
        if changes is None:
            # The engine refused an op. Go back to the state of the log, and reject the submit.
            await self._restore(doc)
            conn.reject(doc.id, op_id, "invalid")
            return
        doc.model.take(changes)
        entry: LogEntry = {
            "seq": doc.seq + 1,
            "clientId": m["clientId"],
            "opId": op_id,
            "ops": ops,
            "changes": changes,
        }
        await self._append(doc, entry)
        if doc.seq % self._snapshot_every == 0:
            await self._save_snapshot(doc)

    async def _append(self, doc: _OpenDoc, entry: LogEntry) -> None:
        try:
            await self._store.append(doc.id, entry)
        except BaseException:
            # The log is the truth: without the entry, the submit did not occur.
            doc.stale = True
            raise
        self._publish(doc, entry)

    async def _save_snapshot(self, doc: _OpenDoc) -> None:
        snapshot = {"seq": doc.seq, "doc": doc.model.to_doc(), "axes": doc.model.axes()}
        try:
            await self._store.save_snapshot(doc.id, snapshot)
        except Exception:
            # The clients have the ops, and the log has them too. A later snapshot can save.
            _log.exception('Lattice: the snapshot %d of "%s" did not save', doc.seq, doc.id)

    def _presence(self, conn: _Conn, doc: _OpenDoc, m: Json) -> None:
        client_id = conn.client_id or ""
        state = {"cursor": m["cursor"], "selection": m["selection"], "editing": m["editing"]}
        p = doc.presence[client_id] = _Presence(conn.name or client_id, state, conn)
        for c in list(doc.conns.values()):
            if c.client_id != client_id:
                c.send(_presence_message(doc, client_id, p))

    async def _handle(self, conn: _Conn, data: object) -> None:
        m = parse_client_message(data).message
        if m is None:
            raw = data.get("docId") if type(data) is dict else None
            conn.reject(raw if isinstance(raw, str) else "", None, "bad_message")
            return
        op_id = m["opId"] if m["type"] == "submit" else None
        try:
            reason = await self._dispatch(conn, m)
        except Exception:
            reason = "server_error"
        if reason is not None:
            conn.reject(m["docId"], op_id, reason)

    async def _dispatch(self, conn: _Conn, m: Json) -> str | None:
        """Runs one message. Gives the reason when the server does not take it."""
        doc = await self._get(m["docId"])
        if doc is None:
            return "unknown_doc"
        if m["type"] == "join":
            await self._serial(doc, lambda: self._join(conn, doc, m))
        elif conn.doc is not doc:
            return "not_joined"
        elif m["type"] == "presence":
            self._presence(conn, doc, m)
        elif m["clientId"] != conn.client_id:
            return "not_joined"
        else:
            await self._serial(doc, lambda: self._submit(conn, doc, m))
        return None


def _presence_message(doc: _OpenDoc, client_id: str, p: _Presence) -> Json:
    head = {"v": 1, "type": "presence", "docId": doc.id, "clientId": client_id, "name": p.name}
    return head | p.state


def _apply_fitting(model: DocModel, submitted: list[Json]) -> list[Json]:
    """Applies the ops that fit the model now, and gives them."""
    ops: list[Json] = []
    read: dict[str, Any] = {}
    for op in submitted:
        fit = model.normalize(op)
        if fit is not None:
            model.apply(fit, read)
            ops.append(fit)
    return ops


def _recalc(engine: FormulaEngine, ops: list[Json]) -> list[Json] | None:
    """The changes of the engine, or None when the engine refused an op."""
    # Notes, panes and sizes are model ops only: the engine does not know them.
    engine_ops = [o for o in ops if o["type"] not in _MODEL_OPS]
    try:
        return engine.apply(engine_ops) if engine_ops else []
    except Exception:
        return None
