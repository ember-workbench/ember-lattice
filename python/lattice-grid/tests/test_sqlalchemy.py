"""Behavior of the SQLAlchemy layer that the conformance suite does not cover."""

from datetime import datetime
from decimal import Decimal
from typing import Any, cast

import pytest
import sqlalchemy as sa

from lattice_grid._sql.exprs import json_value
from lattice_grid.sqlalchemy import RowsQuery, js_json
from tests.conformance import suite

COLUMNS: list[dict[str, Any]] = suite()["datasets"]["people"]["columns"]
BASE: dict[str, Any] = {
    "v": 1,
    "range": {"start": 0, "end": 100},
    "sort": [],
    "filter": None,
    "group": {"by": [], "keys": []},
    "aggregate": [],
}


def req(**kw: Any) -> dict[str, Any]:
    return {**BASE, **kw}


def ids(res: dict[str, Any]) -> list[int]:
    return [r["id"] for r in res["rows"]]


def test_js_json_writes_numbers_as_javascript_does() -> None:
    values = [1.0, 1e-7, 0.00001234, 1e21, 1e20, 1.5, -0.0, 5e-324, 1e300, -2.5e-8, 0.1 + 0.2]
    assert js_json([*values, "é", True, None, 3]) == (
        "[1,1e-7,0.00001234,1e+21,100000000000000000000,1.5,0,5e-324,1e+300,-2.5e-8,"
        '0.30000000000000004,"é",true,null,3]'
    )


def test_a_cursor_walk_backward_gives_the_same_pages(engine: sa.Engine, people: sa.Table) -> None:
    q = RowsQuery(people, columns=COLUMNS)
    sort = [{"column": "salary", "dir": "desc", "nulls": "first"}, {"column": "dept", "dir": "asc"}]
    with engine.connect() as c:
        res = q(req(range={"limit": 3}, sort=sort), c)
        pages = [ids(res)]
        while "next" in res["cursor"]:
            res = q(req(range={"after": res["cursor"]["next"], "limit": 3}, sort=sort), c)
            pages.append(ids(res))
        back = [ids(res)]
        while "prev" in res["cursor"]:
            res = q(req(range={"before": res["cursor"]["prev"], "limit": 3}, sort=sort), c)
            back.append(ids(res))
    assert list(reversed(back)) == pages
    assert "prev" not in res["cursor"] and "next" in res["cursor"]


def test_a_select_and_the_key_argument(engine: sa.Engine, people: sa.Table) -> None:
    sel = sa.select(people.c.id, people.c.name).where(people.c.dept == "eng")
    cols: list[dict[str, Any]] = [
        {"name": "id", "type": "number", "sort": True},
        {"name": "name", "type": "string"},
    ]
    q = RowsQuery(sel, columns=cols, key="id")
    with engine.connect() as c:
        res = q(req(range={"limit": 2}), c)
    assert ids(res) == [1, 2] and "next" in res["cursor"]


def test_the_allow_list_must_fit_the_source(people: sa.Table) -> None:
    bad_lists: list[list[dict[str, Any]]] = [
        [{"name": "nope", "type": "string"}],
        [{"name": "id; drop", "type": "number"}],
        [{"name": "id", "type": "money"}],
        [
            {"name": "id", "type": "number", "key": True},
            {"name": "name", "type": "string", "key": True},
        ],
    ]
    for bad in bad_lists:
        with pytest.raises(ValueError):
            RowsQuery(people, columns=bad)


def test_date_time_bounds_on_a_date_column(engine: sa.Engine, people: sa.Table) -> None:
    ops = ["eq", "ne", "lt", "lte", "gt", "gte", "in", "notIn", "between", "inRange"]
    cols = [{**c, "filter": ops} if c["name"] == "hired" else c for c in COLUMNS]
    q = RowsQuery(people, columns=cols)

    def hits(op: str, value: Any) -> list[int]:
        with engine.connect() as c:
            return ids(q(req(filter={"column": "hired", "op": op, "value": value}), c))

    noon = "2021-11-30T12:00:00Z"
    assert 5 not in hits("gte", noon) and 5 not in hits("gt", noon)
    assert 5 in hits("lt", noon) and 5 in hits("lte", noon)
    assert hits("eq", noon) == [] and hits("in", [noon]) == []
    assert len(hits("ne", noon)) == 11 and len(hits("notIn", [noon])) == 11
    assert hits("between", ["2021-11-29T12:00Z", noon]) == [5]
    assert hits("inRange", ["2021-11-30", "2021-11-30T00:00:00.001Z"]) == [5]
    assert hits("eq", "2021-11-30T01:00+01:00") == [5]
    assert hits("eq", "2021-11-29T24:00") == [5] and 5 not in hits("lt", "2021-11-29T24:00:00")


def test_date_time_column(engine: sa.Engine) -> None:
    meta = sa.MetaData()
    t = sa.Table(
        "events", meta, sa.Column("id", sa.Integer, primary_key=True), sa.Column("at", sa.DateTime)
    )
    with engine.begin() as c:
        meta.drop_all(c)
        meta.create_all(c)
        c.execute(
            t.insert(),
            [{"id": 1, "at": datetime(2020, 1, 1, 12)}, {"id": 2, "at": datetime(2020, 1, 2)}],
        )
    cols: list[dict[str, Any]] = [
        {"name": "id", "type": "number", "key": True},
        {"name": "at", "type": "date", "filter": ["gt"], "sort": True},
    ]
    q = RowsQuery(t, columns=cols)
    with engine.connect() as c:
        res = q(req(filter={"column": "at", "op": "gt", "value": "2020-01-01T13:00+02:00"}), c)
    assert res["rows"] == [
        {"id": 1, "at": "2020-01-01T12:00:00"},
        {"id": 2, "at": "2020-01-02T00:00:00"},
    ]


def test_first_last_and_min_max_on_booleans(engine: sa.Engine) -> None:
    meta = sa.MetaData()
    t = sa.Table(
        "flags",
        meta,
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("g", sa.String(8)),
        sa.Column("on", sa.Boolean),
    )
    with engine.begin() as c:
        meta.drop_all(c)
        meta.create_all(c)
        c.execute(
            t.insert(),
            [
                {"id": 1, "g": "a", "on": True},
                {"id": 2, "g": "a", "on": False},
                {"id": 3, "g": "b", "on": None},
            ],
        )
    cols: list[dict[str, Any]] = [
        {"name": "id", "type": "number", "key": True},
        {"name": "g", "type": "string", "group": True},
        {"name": "on", "type": "boolean", "aggregate": ["first", "last", "min", "max"]},
    ]
    aggs = [{"column": "on", "fn": f} for f in ("first", "last", "min", "max")]
    q = RowsQuery(t, columns=cols)
    with engine.connect() as c:
        res = q(
            req(
                group={"by": ["g"], "keys": []},
                aggregate=aggs,
                pivot={"by": ["g"], "values": aggs[:2]},
            ),
            c,
        )
    a = res["rows"][0]
    assert (a["first(on)"], a["last(on)"], a["min(on)"], a["max(on)"]) == (True, False, False, True)
    assert a['["a","first(on)"]'] is True and a['["b","first(on)"]'] is None
    assert res["total"] == {"first(on)": True, "last(on)": None, "min(on)": False, "max(on)": True}


def walk(q: RowsQuery, conn: sa.Connection, sort: list[dict[str, Any]]) -> list[int]:
    seen: list[int] = []
    res = q(req(range={"limit": 1}, sort=sort), conn)
    seen += ids(res)
    while "next" in res["cursor"]:
        res = q(req(range={"after": res["cursor"]["next"], "limit": 1}, sort=sort), conn)
        seen += ids(res)
    return seen


def test_cursors_keep_microseconds_and_big_integers(engine: sa.Engine) -> None:
    meta = sa.MetaData()
    t = sa.Table(
        "stamps",
        meta,
        sa.Column("id", sa.BigInteger, primary_key=True),
        sa.Column("at", sa.DateTime),
    )
    base = 2**60
    with engine.begin() as c:
        meta.drop_all(c)
        meta.create_all(c)
        c.execute(
            t.insert(),
            [{"id": base + i, "at": datetime(2020, 1, 1, 0, 0, 0, i)} for i in (1, 2, 3)],
        )
    cols: list[dict[str, Any]] = [
        {"name": "id", "type": "number", "key": True, "sort": True},
        {"name": "at", "type": "date", "sort": True},
    ]
    q = RowsQuery(t, columns=cols)
    with engine.connect() as c:
        assert walk(q, c, [{"column": "at", "dir": "desc"}]) == [base + 3, base + 2, base + 1]
        assert walk(q, c, []) == [base + 1, base + 2, base + 3]


def test_a_cursor_walk_with_a_projection_without_the_sort_column(
    engine: sa.Engine, people: sa.Table
) -> None:
    q = RowsQuery(people, columns=COLUMNS)
    sort = [{"column": "salary", "dir": "desc"}]
    with engine.connect() as c:
        res = q(req(range={"limit": 3}, sort=sort, columns=["name"]), c)
        seen = ids(res)
        while "next" in res["cursor"]:
            nxt = {"after": res["cursor"]["next"], "limit": 3}
            res = q(req(range=nxt, sort=sort, columns=["name"]), c)
            seen += ids(res)
    assert seen == [11, 1, 7, 2, 12, 4, 6, 9, 5, 8, 3, 10]


TREE: list[dict[str, Any]] = suite()["datasets"]["tree_parent"]["columns"]


@pytest.mark.parametrize(
    "cols",
    [
        [*TREE, {"name": "path", "type": "string", "path": True}],
        [TREE[0], {"name": "parent_id", "type": "string", "parent": True}],
        [TREE[0], {"name": "path", "type": "number", "path": True}],
    ],
    ids=["parent and path", "parent not of the key type", "path not a string"],
)
def test_tree_data_needs_one_parent_column_of_the_key_type_or_one_string_path_column(
    cols: list[dict[str, Any]],
) -> None:
    table = sa.Table(
        "t", sa.MetaData(), *(sa.Column(n) for n in ("id", "parent_id", "name", "size", "path"))
    )
    message = "tree data needs one parent column of the key type, or one string path column"
    with pytest.raises(ValueError, match=message):
        RowsQuery(table, columns=cols)


def test_tree_data_keeps_the_conditions_of_the_source(engine: sa.Engine) -> None:
    from tests.conformance import create_table

    with engine.begin() as conn:
        table = create_table(conn, "tree_scoped", suite()["datasets"]["tree_parent"])

    def rows(source: sa.Select[Any], keys: list[int]) -> list[dict[str, Any]]:
        with engine.connect() as c:
            res = RowsQuery(source, columns=TREE)(req(tree={"keys": keys}), c)
        out: list[dict[str, Any]] = res["rows"]
        return out

    roots = rows(sa.select(table).where(table.c.id != 4), [])
    assert next(r for r in roots if r["id"] == 2)["$count"] == 1
    assert rows(sa.select(table).where(table.c.id != 2), [2]) == []
    assert ids({"rows": rows(sa.select(table), [2])}) == [4, 5]


def test_the_path_child_count_runs_on_mysql() -> None:
    from types import SimpleNamespace

    from sqlalchemy.dialects import mysql

    from lattice_grid._sql.run import Run, Source
    from lattice_grid.protocol import parse_rows_request

    dataset = suite()["datasets"]["tree_path"]
    table = sa.Table("t", sa.MetaData(), *(sa.Column(c["name"]) for c in dataset["columns"]))
    q = RowsQuery(table, columns=dataset["columns"])
    parsed = parse_rows_request(req(tree={"keys": [2]}), q.columns).value
    assert parsed is not None
    conn = cast(sa.Connection, SimpleNamespace(dialect=mysql.dialect()))
    run = Run(Source(q.source, q.columns, q.key, q.tree_column), parsed, conn)
    assert run.tree is not None
    sql = str(run.tree.count(run.scope.rows([], [])).compile(dialect=mysql.dialect()))
    assert "concat(" in sql and "AS CHAR)" in sql


def test_a_float_that_json_cannot_hold_is_null() -> None:
    e = sa.create_engine("sqlite://")
    meta = sa.MetaData()
    t = sa.Table(
        "readings",
        meta,
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("v", sa.Float),
    )
    cols: list[dict[str, Any]] = [
        {"name": "id", "type": "number", "key": True},
        {"name": "v", "type": "number", "sort": True, "aggregate": ["max"]},
    ]
    with e.begin() as c:
        meta.create_all(c)
        c.execute(t.insert(), [{"id": 1, "v": 1.5}, {"id": 2, "v": float("inf")}])
        aggregate = [{"column": "v", "fn": "max", "as": "top"}]
        res = RowsQuery(t, columns=cols)(req(aggregate=aggregate), c)
    assert res["rows"] == [{"id": 1, "v": 1.5}, {"id": 2, "v": None}]
    assert res["total"] == {"top": None}


@pytest.mark.parametrize("v", ["NaN", "Infinity", "-Infinity"])
def test_a_numeric_that_json_cannot_hold_is_null(v: str) -> None:
    assert json_value("number", Decimal(v)) is None
    assert json_value("number", Decimal("2.50")) == 2.5
