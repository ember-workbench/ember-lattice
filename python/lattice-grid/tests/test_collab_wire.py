"""The collab wire parser: a port of packages/server/tests/collab/wire.test.ts."""

import json
from typing import Any

import pytest

from lattice_grid.collab import COLLAB_LIMITS, parse_client_message


def submit(ops: Any, **extra: Any) -> dict[str, Any]:
    return {
        "v": 1,
        "type": "submit",
        "docId": "d1",
        "clientId": "a",
        "opId": "a-1",
        "baseSeq": 0,
        "ops": ops,
        **extra,
    }


SET_CELL = {"type": "setCell", "sheet": "s1", "row": "r1", "col": "c1", "value": 2}
RANGE = {"sheet": "s1", "start": {"row": "r1", "col": "c1"}, "end": {"row": "r2", "col": "c2"}}


def test_accepts_join_submit_and_presence_and_gives_a_fresh_copy() -> None:
    join = {"v": 1, "type": "join", "docId": "d1", "clientId": "a", "sinceSeq": None, "name": "Ann"}
    assert parse_client_message(join).to_dict() == {"ok": True, "message": join}
    data = submit([SET_CELL, {"type": "insertRows", "sheet": "s1", "ids": ["n1"], "before": None}])
    out = parse_client_message(data)
    assert out.message == data
    assert out.message is not data
    presence = {
        "v": 1,
        "type": "presence",
        "docId": "d1",
        "cursor": {"sheet": "s1", "row": "r1", "col": "c1"},
        "selection": RANGE,
        "editing": None,
    }
    assert parse_client_message(presence).message == presence


def test_accepts_each_op_type() -> None:
    ops = [
        {
            "type": "setCell",
            "sheet": "s1",
            "row": "r1",
            "col": "c1",
            "formula": "=SUM({{c1,r2:c1,r3}})",
        },
        {"type": "setCell", "sheet": "s1", "row": "r1", "col": "c1", "value": {"error": "#DIV/0!"}},
        {"type": "setCell", "sheet": "s1", "row": "r1", "col": "c1"},
        {"type": "setCell", "sheet": "s1", "row": "r1", "col": "c1", "value": None},
        {"type": "setCell", "sheet": "s1", "row": "r1", "col": "c1", "value": True},
        {"type": "deleteRows", "sheet": "s1", "ids": ["r1"]},
        {"type": "insertCols", "sheet": "s1", "ids": ["k1"], "before": "c1"},
        {"type": "deleteCols", "sheet": "s1", "ids": ["c2"]},
        {"type": "setFormat", "range": RANGE, "format": "0.00"},
        {"type": "setStyle", "range": RANGE, "style": {"bold": True, "border": {"top": "1px"}}},
        {"type": "merge", "range": RANGE},
        {"type": "unmerge", "range": RANGE},
        {"type": "setName", "name": "Total", "ref": "{{s1!c1,r1}}"},
        {"type": "addSheet", "id": "s2", "name": "Data", "rows": ["q1"], "cols": ["k1"]},
        {"type": "renameSheet", "id": "s2", "name": "Data 2"},
        {"type": "removeSheet", "id": "s2"},
    ]
    assert parse_client_message(submit(ops)).message == submit(ops)


def test_a_true_value_stays_a_bool_and_an_integral_float_seq_is_an_int() -> None:
    out = parse_client_message(submit([{**SET_CELL, "value": True}], baseSeq=3.0)).message
    assert out is not None
    assert out["ops"][0]["value"] is True
    assert out["baseSeq"] == 3
    assert type(out["baseSeq"]) is int


BAD: list[tuple[str, Any, str]] = [
    ("not an object", "hello", "the message must be an object"),
    ("an unknown version", {**submit([SET_CELL]), "v": 2}, "v must be 1"),
    ("a bool version", {**submit([SET_CELL]), "v": True}, "v must be 1"),
    (
        "an unknown type",
        {"v": 1, "type": "hack", "docId": "d1"},
        "type is not a known message type",
    ),
    ("an unknown key", {**submit([SET_CELL]), "admin": True}, "submit.admin is not known"),
    (
        "a missing key",
        {"v": 1, "type": "join", "docId": "d", "clientId": "a"},
        "join.sinceSeq is missing",
    ),
    ("an unknown op key", submit([{**SET_CELL, "extra": 1}]), "ops[0].extra is not known"),
    (
        "an unknown op type",
        submit([{"type": "dropTable", "sheet": "s1"}]),
        "ops[0].type is not a known op",
    ),
    ("a bad ID", submit([{**SET_CELL, "row": "r 1"}]), "ops[0].row must match /^[\\w.-]+$/"),
    ("a non-ASCII ID", submit([{**SET_CELL, "row": "ré"}]), "ops[0].row must match /^[\\w.-]+$/"),
    (
        "an ID with a newline",
        submit([{**SET_CELL, "row": "r1\n"}]),
        "ops[0].row must match /^[\\w.-]+$/",
    ),
    (
        "too long an ID",
        submit([{**SET_CELL, "row": "r" * 65}]),
        "ops[0].row has more than 64 characters",
    ),
    (
        "a prototype key",
        json.loads(
            '{"v":1,"type":"join","docId":"d","clientId":"a","sinceSeq":null,"__proto__":{}}'
        ),
        "join.__proto__ is not known",
    ),
    (
        "a value that is not finite",
        submit([{**SET_CELL, "value": float("inf")}]),
        "ops[0].value must be finite",
    ),
    ("a NaN value", submit([{**SET_CELL, "value": float("nan")}]), "ops[0].value must be finite"),
    (
        "an unknown error value",
        submit([{**SET_CELL, "value": {"error": "=HACK()"}}]),
        "ops[0].value.error is not known",
    ),
    (
        "a formula without =",
        submit([{"type": "setCell", "sheet": "s1", "row": "r1", "col": "c1", "formula": "SUM(1)"}]),
        "ops[0].formula must start with =",
    ),
    (
        "a lone surrogate",
        submit([{**SET_CELL, "value": "a\ud800"}]),
        "ops[0].value has U+0000 or a lone surrogate",
    ),
    (
        "a NUL",
        submit([{**SET_CELL, "value": "a\x00"}]),
        "ops[0].value has U+0000 or a lone surrogate",
    ),
    (
        "a bad sheet name",
        submit([{"type": "renameSheet", "id": "s1", "name": "a/b"}]),
        "ops[0].name is not a valid sheet name",
    ),
    (
        "an empty sheet name",
        submit([{"type": "renameSheet", "id": "s1", "name": ""}]),
        "ops[0].name is not a valid sheet name",
    ),
    (
        "a bad name",
        submit([{"type": "setName", "name": "1x", "ref": None}]),
        "ops[0].name is not a valid name",
    ),
    ("a negative baseSeq", submit([SET_CELL], baseSeq=-1), "baseSeq must be an integer >= 0"),
    ("a bool baseSeq", submit([SET_CELL], baseSeq=True), "baseSeq must be an integer >= 0"),
    ("an unsafe baseSeq", submit([SET_CELL], baseSeq=2**53), "baseSeq must be an integer >= 0"),
    ("a fraction baseSeq", submit([SET_CELL], baseSeq=1.5), "baseSeq must be an integer >= 0"),
    ("ops that are not a list", submit({}), "ops must be a list"),
    (
        "too many ops",
        submit([SET_CELL] * (COLLAB_LIMITS["maxOps"] + 1)),
        "ops has more than 1000 items",
    ),
    (
        "too long a string",
        submit([{**SET_CELL, "value": "x" * (COLLAB_LIMITS["maxText"] + 1)}]),
        "ops[0].value has more than 32767 characters",
    ),
    (
        "too long a string in UTF-16 units",
        submit([{**SET_CELL, "value": "\U0001f600" * 16384}]),
        "ops[0].value has more than 32767 characters",
    ),
    (
        "too many IDs",
        submit(
            [
                {
                    "type": "deleteRows",
                    "sheet": "s1",
                    "ids": [f"r{i}" for i in range(COLLAB_LIMITS["maxIds"] + 1)],
                }
            ]
        ),
        "ops[0].ids must have 1 to 10000 IDs",
    ),
    (
        "no IDs",
        submit([{"type": "deleteRows", "sheet": "s1", "ids": []}]),
        "ops[0].ids must have 1 to 10000 IDs",
    ),
    (
        "a deep style",
        submit([{"type": "setStyle", "range": {}, "style": {"border": {"top": {}}}}]),
        "ops[0].style.border.top must be a string",
    ),
    (
        "a list as align",
        submit([{"type": "setStyle", "range": RANGE, "style": {"align": []}}]),
        "ops[0].style.align is not known",
    ),
    (
        "a bad presence cursor",
        {"v": 1, "type": "presence", "docId": "d", "cursor": 1, "selection": None, "editing": None},
        "cursor must be an object",
    ),
]


@pytest.mark.parametrize(("name", "data", "error"), BAD, ids=[b[0] for b in BAD])
def test_rejects_bad_input_with_the_node_message_and_never_raises(
    name: str, data: Any, error: str
) -> None:
    out = parse_client_message(data)
    assert not out.ok
    assert out.message is None
    assert out.error == error


def test_a_huge_freeze_count_gives_the_node_message() -> None:
    # JSON gives Python an unbounded int, where JavaScript reads Infinity.
    op = {"type": "freeze", "sheet": "s1", "rows": 10**400, "cols": 0}
    message = {"v": 1, "type": "submit", "docId": "d1", "clientId": "a", "opId": "a-1"}
    result = parse_client_message({**message, "baseSeq": 0, "ops": [op]})
    assert not result.ok
    assert result.error == "ops[0].rows must be an integer from 0 to 10000"


def test_a_huge_int_size_gives_the_node_message() -> None:
    # JSON gives Python an unbounded int, where JavaScript reads Infinity.
    op = {"type": "resizeCols", "sheet": "s1", "sizes": {"c1": 10**400}}
    message = {"v": 1, "type": "submit", "docId": "d1", "clientId": "a", "opId": "a-1"}
    result = parse_client_message({**message, "baseSeq": 0, "ops": [op]})
    assert not result.ok
    assert result.error == "ops[0].sizes.c1 must be a finite number or null"
