"""The doc server when the store, the engine or a link fails."""

import asyncio
from typing import Any

import pytest

from lattice_grid.collab import DocServer, Json, LogEntry, MemoryStore, Snapshot
from lattice_grid.collab.ironcalc import IronCalcEngine
from lattice_grid.collab.refs import RefContext, SheetAxes, shrink_deleted
from tests.test_collab_server import Client, Setup, computed, doc, put, run


class FaultyStore(MemoryStore):
    """A store whose next call of one method fails."""

    fail: str | None = None

    def _check(self, name: str) -> None:
        if self.fail == name:
            self.fail = None
            raise ConnectionError("the store is down")

    async def append(self, doc_id: str, entry: LogEntry) -> None:
        self._check("append")
        await super().append(doc_id, entry)
        self._check("after append")

    async def save_snapshot(self, doc_id: str, snapshot: Snapshot) -> None:
        self._check("save_snapshot")
        await super().save_snapshot(doc_id, snapshot)

    async def snapshot(self, doc_id: str, at_or_before: int | None = None) -> Snapshot | None:
        await asyncio.sleep(0)
        self._check("snapshot")
        return await super().snapshot(doc_id, at_or_before)


async def faulty(snapshot_every: int = 100) -> tuple[Setup, FaultyStore]:
    store = FaultyStore()
    server = DocServer(store=store, engine=IronCalcEngine, snapshot_every=snapshot_every)
    await server.create("d1", doc())
    await server.create("d2", doc())
    return Setup(store, server), store


class SlowStore(MemoryStore):
    """A store that saves an entry only when the test opens the gate."""

    def __init__(self) -> None:
        super().__init__()
        self.gate = asyncio.Event()
        self.waits = asyncio.Event()

    async def append(self, doc_id: str, entry: LogEntry) -> None:
        self.waits.set()
        await self.gate.wait()
        await super().append(doc_id, entry)


async def slow() -> tuple[Setup, SlowStore]:
    store = SlowStore()
    server = DocServer(store=store, engine=IronCalcEngine)
    await server.create("d1", doc())
    return Setup(store, server), store


def types(client: Client) -> list[str]:
    return [m["type"] for m in client.inbox]


def test_a_submit_that_the_store_does_not_take_leaves_no_trace() -> None:
    async def go() -> None:
        s, store = await faulty()
        a = await s.client("a")
        store.fail = "append"
        await a.submit([put("r1", "c1", 10)], op_id="one")
        assert a.inbox[-1] | {"v": 1} == {
            "v": 1,
            "type": "reject",
            "docId": "d1",
            "opId": "one",
            "reason": "server_error",
        }
        # The link of the store is down one time more: the server goes back to the log later.
        store.fail = "snapshot"
        await a.submit([put("r1", "c1", 10)], op_id="one")
        assert a.inbox[-1]["reason"] == "server_error"
        await a.submit([put("r2", "c1", 4)], op_id="two")
        assert (a.inbox[-1]["type"], a.inbox[-1]["seq"]) == ("ops", 1)
        now = await s.server.snapshot("d1")
        assert computed(now["doc"], "r1", "c1") == 2
        assert computed(now["doc"], "r4", "c1") == 6
        await a.submit([put("r1", "c1", 10)], op_id="one")
        assert (a.inbox[-1]["type"], a.inbox[-1]["seq"]) == ("ops", 2)
        assert [e["seq"] for e in await s.server.history("d1")] == [1, 2]

    run(go)


def test_an_entry_that_the_store_saved_before_it_failed_stays() -> None:
    async def go() -> None:
        s, store = await faulty()
        a, b = await s.client("a"), await s.client("b")
        store.fail = "after append"
        await a.submit([put("r1", "c1", 10)], op_id="one")
        await b.submit([put("r2", "c1", 4)], op_id="two")
        assert [(m["seq"], m["opId"]) for m in b.inbox if m["type"] == "ops"] == [
            (1, "one"),
            (2, "two"),
        ]
        assert [e["seq"] for e in await s.server.history("d1")] == [1, 2]
        await a.submit([put("r1", "c1", 10)], op_id="one")
        assert (a.inbox[-1]["type"], a.inbox[-1]["seq"]) == ("ack", 1)

    run(go)


def test_a_delete_moves_the_ends_of_a_range_from_the_bottom_to_the_top() -> None:
    ctx = RefContext([SheetAxes("s1", "Sheet1", ["r1", "r2", "r3", "r4"], ["c1", "c2", "c3"])])
    shrunk = shrink_deleted("=SUM({{c3,r4:c1,r1}})", "s1", ctx, "s1", ["r4", "r1"], ["c3"])
    assert shrunk == "=SUM({{c2,r3:c1,r2}})"


def test_a_snapshot_that_does_not_save_does_not_reject_the_submit() -> None:
    async def go() -> None:
        s, store = await faulty(snapshot_every=1)
        a = await s.client("a")
        store.fail = "save_snapshot"
        await a.submit([put("r1", "c1", 10)])
        assert types(a) == ["ops"]

    run(go)


def test_a_send_that_raises_closes_only_its_link() -> None:
    async def go() -> None:
        s, _ = await faulty()
        a = await s.client("a")

        def broken(message: Json) -> None:
            if message["type"] == "ops":
                raise RuntimeError("the socket is gone")

        b = s.server.connect(broken)
        await b.receive({"v": 1, "type": "join", "docId": "d1", "clientId": "b", "sinceSeq": None})
        c = await s.client("c")
        await a.submit([put("r1", "c1", 10)])
        assert "ops" in types(a) and "ops" in types(c)
        assert "reject" not in types(a)
        assert {"v": 1, "type": "leave", "docId": "d1", "clientId": "b"} in c.inbox

    run(go)


def test_a_link_is_on_one_doc_and_leaves_the_first_one() -> None:
    async def go() -> None:
        s, _ = await faulty()
        a, b = await s.client("a"), await s.client("b")
        await b.conn.receive(
            {"v": 1, "type": "join", "docId": "d2", "clientId": "b", "sinceSeq": None}
        )
        before = len(b.inbox)
        await a.submit([put("r1", "c1", 10)])
        assert len(b.inbox) == before
        assert a.inbox[0] == {"v": 1, "type": "leave", "docId": "d1", "clientId": "b"}

    run(go)


def test_a_join_that_ends_after_the_close_does_not_add_the_link() -> None:
    async def go() -> None:
        s, _ = await faulty()
        inbox: list[Any] = []
        conn = s.server.connect(inbox.append)
        joined = conn.receive(
            {"v": 1, "type": "join", "docId": "d1", "clientId": "gone", "sinceSeq": None}
        )
        conn.close()
        await joined
        a = await s.client("a")
        await a.submit([put("r1", "c1", 10)])
        assert inbox == []

    run(go)


def test_a_reader_that_gives_up_does_not_stop_the_open_for_the_others() -> None:
    async def go() -> None:
        s, _ = await faulty()
        reader = asyncio.ensure_future(s.server.snapshot("d1"))
        await asyncio.sleep(0)
        joined = asyncio.ensure_future(s.client("a", None))
        await asyncio.sleep(0)
        reader.cancel()
        a = await asyncio.wait_for(joined, 5)
        assert types(a) == ["snapshot"]

    run(go)


def test_a_reader_that_gives_up_in_the_queue_does_not_let_the_next_submit_go_first() -> None:
    async def go() -> None:
        s, store = await slow()
        a, b = await s.client("a"), await s.client("b")
        one = asyncio.ensure_future(a.submit([put("r1", "c1", 10)], op_id="one"))
        await store.waits.wait()
        with pytest.raises(TimeoutError):
            await asyncio.wait_for(s.server.snapshot("d1"), 0.05)
        two = asyncio.ensure_future(b.submit([put("r2", "c1", 4)], op_id="two"))
        await asyncio.wait({two}, timeout=0.05)
        store.gate.set()
        await asyncio.gather(one, two)
        want = [(1, "one"), (2, "two")]
        assert [(e["seq"], e["opId"]) for e in await s.server.history("d1")] == want
        for client in (a, b):
            assert [(m["seq"], m["opId"]) for m in client.inbox if m["type"] == "ops"] == want

    run(go)


def test_a_submit_whose_caller_gives_up_is_saved_and_sent() -> None:
    async def go() -> None:
        s, store = await slow()
        a, b = await s.client("a"), await s.client("b")
        with pytest.raises(TimeoutError):
            await asyncio.wait_for(a.submit([put("r1", "c1", 10)], op_id="one"), 0.05)
        store.gate.set()
        await b.submit([put("r2", "c1", 4)], op_id="two")
        want = [(1, "one"), (2, "two")]
        assert [(e["seq"], e["opId"]) for e in await s.server.history("d1")] == want
        for client in (a, b):
            assert [(m["seq"], m["opId"]) for m in client.inbox if m["type"] == "ops"] == want

    run(go)


def test_a_doc_opens_after_the_delete_of_the_row_or_the_sheet_of_a_name() -> None:
    async def go() -> None:
        s, store = await faulty()
        a = await s.client("a")
        sheet = {"type": "addSheet", "id": "s2", "name": "Data", "rows": ["q1"], "cols": ["k1"]}
        await a.submit(
            [
                sheet,
                {"type": "setName", "name": "Rate", "ref": " {{s1!$c1,$r1}}"},
                {"type": "setName", "name": "Total", "ref": "{{s2!$k1,$q1}}"},
                {"type": "setName", "name": "Kept", "ref": "{{s1!$c1,$r2}}"},
                {
                    "type": "setCell",
                    "sheet": "s1",
                    "row": "r3",
                    "col": "c2",
                    "formula": "=Kept*2",
                },
            ]
        )
        await a.submit(
            [
                {"type": "deleteRows", "sheet": "s1", "ids": ["r1"]},
                {"type": "removeSheet", "id": "s2"},
            ]
        )
        assert types(a) == ["ops", "ops"]
        again = DocServer(store=store, engine=IronCalcEngine)
        now = await again.snapshot("d1")
        assert computed(now["doc"], "r3", "c2") == 6
        assert [n["name"] for n in now["doc"]["names"]] == ["Rate", "Total", "Kept"]
        # The user can remove the lost name, and set it again.
        s.server = again
        b = await s.client("b", None)
        await b.submit([{"type": "setName", "name": "Rate", "ref": None}])
        await b.submit([{"type": "setName", "name": "Total", "ref": "{{s1!$c1,$r2}}"}])
        assert types(b) == ["snapshot", "ops", "ops"]

    run(go)
