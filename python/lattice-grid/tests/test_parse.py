"""A port of packages/protocol/tests/parse.test.ts."""

import dataclasses
import json
from typing import Any

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from lattice_grid import (
    LIMITS,
    And,
    CursorRange,
    Leaf,
    Not,
    OffsetRange,
    Or,
    ParseResult,
    ProtocolIssue,
    Tree,
    parse_rows_request,
)

ALLOW: list[dict[str, Any]] = [
    {"name": "id", "type": "number", "key": True, "filter": ["eq", "in"], "sort": True},
    {
        "name": "name",
        "type": "string",
        "filter": ["eq", "contains", "blank", "in"],
        "sort": True,
        "search": True,
    },
    {
        "name": "dept",
        "type": "string",
        "filter": ["eq"],
        "sort": True,
        "group": True,
        "aggregate": ["count", "first"],
    },
    {
        "name": "salary",
        "type": "number",
        "filter": ["gt", "between"],
        "sort": True,
        "aggregate": ["sum", "avg", "max"],
    },
    {"name": "hired", "type": "date", "filter": ["inRange", "lt"], "sort": True},
    {"name": "secret", "type": "string"},
]

BASE: dict[str, Any] = {
    "v": 1,
    "range": {"start": 0, "end": 10},
    "sort": [],
    "filter": None,
    "group": {"by": [], "keys": []},
    "aggregate": [],
}


def req(**kw: Any) -> dict[str, Any]:
    return {**BASE, **kw}


def errors(data: Any, allow: list[dict[str, Any]] = ALLOW) -> list[ProtocolIssue]:
    r = parse_rows_request(data, allow)
    assert not r.ok, "expected errors, got ok"
    return list(r.errors)


def codes(data: Any) -> list[str]:
    return [e.code for e in errors(data)]


def ok(data: Any, allow: list[dict[str, Any]] = ALLOW) -> ParseResult:
    r = parse_rows_request(data, allow)
    assert r.ok, r.errors
    return r


# Valid input


def test_accepts_the_minimal_request() -> None:
    v = ok(BASE).value
    assert v is not None
    assert v.range == OffsetRange(0, 10)
    assert v.sort == () and v.filter is None and v.aggregate == ()
    assert v.group.by == () and v.group.keys == ()
    assert v.search is None and v.pivot is None and v.columns is None and v.count is None


def test_accepts_a_full_request() -> None:
    data = req(
        range={"after": "abc", "limit": 50},
        sort=[{"column": "salary", "dir": "desc", "nulls": "first"}],
        filter={
            "op": "and",
            "nodes": [
                {"column": "name", "op": "contains", "value": "a"},
                {"op": "not", "node": {"column": "name", "op": "blank"}},
                {"column": "salary", "op": "between", "value": [1, 2]},
                {"column": "hired", "op": "inRange", "value": ["2020-01-01", "2021-01-01"]},
                {"op": "or", "nodes": [{"column": "id", "op": "in", "value": [1, 2, 3]}]},
            ],
        },
        search="ann",
        group={"by": ["dept"], "keys": []},
        aggregate=[{"column": "salary", "fn": "sum", "as": "total_salary"}],
        pivot={"by": ["dept"], "values": [{"column": "salary", "fn": "max"}]},
        columns=["name", "salary"],
        count=True,
    )
    v = ok(data).value
    assert v is not None
    assert v.range == CursorRange(limit=50, after="abc")
    assert v.filter == And(
        (
            Leaf("name", "contains", "a"),
            Not(Leaf("name", "blank")),
            Leaf("salary", "between", (1, 2)),
            Leaf("hired", "inRange", ("2020-01-01", "2021-01-01")),
            Or((Leaf("id", "in", (1, 2, 3)),)),
        )
    )
    assert v.search == "ann" and v.count is True and v.columns == ("name", "salary")
    assert v.aggregate[0].key == "total_salary"
    assert v.pivot is not None and v.pivot.values[0].key == "max(salary)"


def test_accepts_null_group_keys() -> None:
    ok(req(group={"by": ["dept"], "keys": [None]}))


def test_accepts_integral_floats_as_integers() -> None:
    v = ok(req(range={"start": 0.0, "end": 5.0})).value
    assert v is not None and v.range == OffsetRange(0, 5)
    assert isinstance(v.range, OffsetRange) and isinstance(v.range.end, int)


# Allow-list errors


def test_rejects_an_unknown_column_everywhere() -> None:
    assert codes(req(sort=[{"column": "nope", "dir": "asc"}])) == ["unknown_column"]
    assert codes(req(filter={"column": "nope", "op": "eq", "value": 1})) == ["unknown_column"]
    assert codes(req(columns=["nope"])) == ["unknown_column"]
    assert codes(req(group={"by": ["nope"], "keys": []})) == ["unknown_column"]


def test_rejects_prototype_names_as_columns() -> None:
    for column in ["__proto__", "constructor", "toString", "hasOwnProperty", "__class__"]:
        assert codes(req(filter={"column": column, "op": "eq", "value": 1})) == ["unknown_column"]


def test_rejects_an_op_that_the_column_does_not_allow() -> None:
    assert codes(req(filter={"column": "secret", "op": "eq", "value": "x"})) == ["op_not_allowed"]
    assert codes(req(filter={"column": "dept", "op": "contains", "value": "x"})) == [
        "op_not_allowed"
    ]


def test_rejects_an_op_that_does_not_fit_the_column_type() -> None:
    bad = [{"name": "n", "type": "number", "filter": ["contains", "inRange"]}]
    e1 = errors(req(filter={"column": "n", "op": "contains", "value": "x"}), bad)
    e2 = errors(req(filter={"column": "n", "op": "inRange", "value": [1, 2]}), bad)
    assert e1[0].code == "op_not_allowed" and e2[0].code == "op_not_allowed"


def test_rejects_a_value_of_the_wrong_type() -> None:
    assert codes(req(filter={"column": "salary", "op": "gt", "value": "10"})) == ["invalid"]
    assert codes(req(filter={"column": "hired", "op": "lt", "value": "yesterday"})) == ["invalid"]
    assert codes(req(filter={"column": "name", "op": "blank", "value": 1})) == ["unknown_key"]
    assert codes(req(filter={"column": "name", "op": "eq", "value": None})) == ["invalid"]


def test_a_boolean_is_not_a_number() -> None:
    assert codes(req(filter={"column": "salary", "op": "gt", "value": True})) == ["invalid"]
    assert codes(req(range={"start": False, "end": True})) == ["bad_range"]
    assert codes(req(v=True)) == ["invalid"]


def test_rejects_non_finite_numbers() -> None:
    for n in [float("nan"), float("inf"), float("-inf")]:
        assert codes(req(filter={"column": "salary", "op": "gt", "value": n})) == ["invalid"]


def test_huge_integers_become_floats_as_in_json() -> None:
    v = ok(req(filter={"column": "salary", "op": "gt", "value": 10**30})).value
    assert v is not None and isinstance(v.filter, Leaf) and v.filter.value == 1e30
    assert codes(req(filter={"column": "salary", "op": "gt", "value": 10**400})) == ["invalid"]


def test_dates_follow_the_calendar() -> None:
    def date_ok(s: str) -> bool:
        return parse_rows_request(req(filter={"column": "hired", "op": "lt", "value": s}), ALLOW).ok

    for s in [
        "2020-02-29",
        "2000-02-29",
        "2019-04-30",
        "2019-01-01T24:00",
        "2019-01-01T24:00:00",
        "2019-01-01T24:00:00.000",
        "2019-01-01T12:00+23:59",
        "2019-01-01T12:00:00.123456789Z",
        "2019-01-01T12:00-00:00",
    ]:
        assert date_ok(s), s
    for s in [
        "2019-02-30",
        "2019-04-31",
        "2020-02-30",
        "1900-02-29",
        "2021-02-29",
        "2019-01-01T24:00:00.001",
        "2019-01-01T24:01",
        "2019-13-01",
        "2019-00-10",
        "2019-01-00",
        "2019-01-32",
        "2019-01-01T24:00:01",
        "2019-01-01T23:60",
        "2019-01-01T12:00:60",
        "2019-01-01T12:00+24:00",
        "2019-01-01T12:00+12:60",
        "2019-01-01\n",
        "\uff12\uff10\uff11\uff19-01-01",
        "2019-01-01T12:00:00.1234567891Z",
    ]:
        assert not date_ok(s), s


def test_rejects_an_aggregate_fn_that_the_column_does_not_allow() -> None:
    assert codes(req(aggregate=[{"column": "salary", "fn": "min"}])) == ["aggregate_not_allowed"]
    assert codes(req(aggregate=[{"column": "secret", "fn": "count"}])) == ["aggregate_not_allowed"]
    assert codes(req(aggregate=[{"column": "salary", "fn": "eval"}])) == ["invalid"]


def test_rejects_a_sort_or_group_on_a_column_that_does_not_allow_it() -> None:
    assert codes(req(sort=[{"column": "secret", "dir": "asc"}])) == ["not_sortable"]
    assert codes(req(group={"by": ["name"], "keys": []})) == ["not_groupable"]
    assert codes(req(pivot={"by": ["name"], "values": []})) == ["not_groupable"]


def test_rejects_more_keys_than_group_columns_and_keys_of_the_wrong_type() -> None:
    assert codes(req(group={"by": ["dept"], "keys": ["a", "b"]})) == ["too_many_keys"]
    assert codes(req(group={"by": ["dept"], "keys": [7]})) == ["invalid"]


def test_rejects_bad_ranges() -> None:
    assert codes(req(range={"start": 5, "end": 2})) == ["bad_range"]
    assert codes(req(range={"start": -1, "end": 2})) == ["bad_range"]
    assert codes(req(range={"start": 0.5, "end": 2})) == ["bad_range"]
    assert codes(req(range={"start": 0, "end": LIMITS.max_page + 1})) == ["bad_range"]
    assert codes(req(range={"limit": 0})) == ["bad_range"]
    assert codes(req(range={"after": "a", "before": "b", "limit": 5})) == ["bad_range"]
    assert codes(req(range={"start": 0, "end": 1, "limit": 3})) == ["unknown_key"]
    assert codes(req(range={"start": 2**53, "end": 2**53})) == ["bad_range"]


def test_needs_a_key_column_for_cursor_paging() -> None:
    e = errors(req(range={"limit": 5}), [{"name": "a", "type": "string"}])
    assert e[0].code == "bad_range"


def test_rejects_unsafe_or_duplicate_output_keys() -> None:
    for as_ in ["__proto__", "constructor", "prototype", "$count", "a b", "", "a\n", "é"]:
        assert codes(req(aggregate=[{"column": "salary", "fn": "sum", "as": as_}])) == ["invalid"]
    dup = [
        {"column": "salary", "fn": "sum", "as": "x"},
        {"column": "salary", "fn": "avg", "as": "x"},
    ]
    assert codes(req(aggregate=dup)) == ["invalid"]


def test_reports_every_error_with_a_path() -> None:
    e = errors(req(sort=[{"column": "nope", "dir": "up"}]))
    assert sorted(x.path for x in e) == ["sort[0].column", "sort[0].dir"]
    assert e[0].message == 'unknown column "nope"'


# Hostile input


def test_rejects_non_objects_and_the_wrong_version() -> None:
    for data in [None, 1, "x", [], object(), (), {1: 2}]:
        assert not parse_rows_request(data, ALLOW).ok
    assert codes(req(v=2)) == ["invalid"]


def test_rejects_proto_constructor_and_other_unknown_keys_on_every_object() -> None:
    assert codes({**BASE, **json.loads('{"__proto__": {"polluted": true}}')}) == ["unknown_key"]
    assert codes(req(constructor={"prototype": {"x": 1}})) == ["unknown_key"]
    leaf = json.loads('{"column":"name","op":"eq","value":"a","__proto__":{"polluted":true}}')
    assert codes(req(filter=leaf)) == ["unknown_key"]
    e = errors(req(sql="DROP TABLE people"))
    assert (e[0].path, e[0].message) == ("sql", 'unknown key "sql"')


def test_limits_filter_depth() -> None:
    node: Any = {"column": "name", "op": "eq", "value": "a"}
    for _ in range(LIMITS.max_filter_depth):
        node = {"op": "not", "node": node}
    assert codes(req(filter=node)) == ["too_deep"]
    # A very deep tree must fail fast, not overflow the stack.
    for _ in range(100_000):
        node = {"op": "not", "node": node}
    assert codes(req(filter=node)) == ["too_deep"]


def test_accepts_a_filter_at_the_depth_limit() -> None:
    node: Any = {"column": "name", "op": "eq", "value": "a"}
    for _ in range(LIMITS.max_filter_depth - 1):
        node = {"op": "not", "node": node}
    ok(req(filter=node))


def test_limits_the_values_in_one_filter() -> None:
    half = list(range(LIMITS.max_filter_values // 2 + 1))
    two = {
        "op": "or",
        "nodes": [
            {"column": "id", "op": "in", "value": half},
            {"column": "id", "op": "in", "value": half},
        ],
    }
    assert codes(req(filter=two)) == ["too_long"]


def test_limits_list_length_and_total_node_count() -> None:
    big = list(range(LIMITS.max_list + 1))
    assert codes(req(filter={"column": "id", "op": "in", "value": big})) == ["too_long"]
    leaves = [{"column": "name", "op": "eq", "value": "a"}] * LIMITS.max_list
    assert codes(req(filter={"op": "or", "nodes": leaves})) == ["too_long"]
    sort = [{"column": "id", "dir": "asc"}] * (LIMITS.max_sort + 1)
    assert codes(req(sort=sort)) == ["too_long"]


def test_limits_string_length_in_utf16_code_units() -> None:
    long = "x" * (LIMITS.max_string + 1)
    assert codes(req(filter={"column": "name", "op": "eq", "value": long})) == ["too_long"]
    assert codes(req(search="x" * (LIMITS.max_search + 1))) == ["too_long"]
    assert codes(req(range={"after": "x" * (LIMITS.max_cursor + 1), "limit": 1})) == ["too_long"]
    # One emoji is two UTF-16 code units, as in JavaScript.
    assert codes(req(search="\U0001f600" * (LIMITS.max_search // 2 + 1))) == ["too_long"]
    ok(req(search="\U0001f600" * (LIMITS.max_search // 2)))


def test_rejects_empty_and_or_in_lists() -> None:
    assert codes(req(filter={"op": "and", "nodes": []})) == ["invalid"]
    assert codes(req(filter={"column": "id", "op": "in", "value": []})) == ["invalid"]


def test_caps_the_number_of_errors() -> None:
    unknown = {f"x{i}": 1 for i in range(LIMITS.max_errors + 10)}
    assert codes(req(**unknown)) == ["unknown_key"] * LIMITS.max_errors


def test_the_result_is_frozen() -> None:
    v = ok(BASE).value
    assert v is not None
    with pytest.raises(dataclasses.FrozenInstanceError):
        name = "search"
        setattr(v, name, "x")


JSON = st.recursive(
    st.none() | st.booleans() | st.floats() | st.integers() | st.text(max_size=20),
    lambda children: (
        st.lists(children, max_size=4)
        | st.dictionaries(
            st.sampled_from(
                [
                    "v",
                    "op",
                    "column",
                    "value",
                    "nodes",
                    "node",
                    "range",
                    "start",
                    "end",
                    "limit",
                    "after",
                    "by",
                    "keys",
                    "fn",
                    "as",
                    "__proto__",
                    "x",
                ]
            )
            | st.text(max_size=5),
            children,
            max_size=5,
        )
    ),
    max_leaves=30,
)


@settings(max_examples=500)
@given(JSON)
def test_never_raises_on_any_input(data: Any) -> None:
    parse_rows_request(data, ALLOW)


@settings(max_examples=500)
@given(JSON)
def test_never_raises_on_any_filter(data: Any) -> None:
    parse_rows_request(req(filter=data), ALLOW)


def test_rejects_nul_in_every_string() -> None:
    nul = "a\u0000b"
    cases = [
        req(filter={"column": "name", "op": "eq", "value": nul}),
        req(filter={"column": "name", "op": "in", "value": ["a", nul]}),
        req(search=nul),
        req(range={"after": nul, "limit": 2}),
        req(sort=[{"column": nul, "dir": "asc"}]),
        req(group={"by": ["dept"], "keys": [nul]}),
        req(aggregate=[{"column": "salary", "fn": "sum", "as": nul}]),
    ]
    for data in cases:
        e = errors(data)
        assert [(x.code, x.message) for x in e] == [("bad_string", BAD)]


def test_rejects_year_0000_as_written() -> None:
    for s in ["0000-01-01", "0000-12-31T23:00-05:00"]:
        assert codes(req(filter={"column": "hired", "op": "lt", "value": s})) == ["invalid"]
    ok(req(filter={"column": "hired", "op": "lt", "value": "0001-01-01"}))
    ok(req(filter={"column": "hired", "op": "lt", "value": "9999-12-31"}))
    # The written year counts, not the year after the zone offset.
    ok(req(filter={"column": "hired", "op": "lt", "value": "0001-01-01T00:00+01:00"}))
    ok(req(filter={"column": "hired", "op": "lt", "value": "9999-12-31T23:00-05:00"}))


BAD = "must not contain U+0000 or a lone surrogate"


def test_rejects_a_lone_surrogate_in_every_string() -> None:
    for lone in ["a\ud800b", "\udc00", "x\udbff"]:
        cases = [
            req(filter={"column": "name", "op": "eq", "value": lone}),
            req(filter={"column": "name", "op": "in", "value": ["a", lone]}),
            req(search=lone),
            req(range={"after": lone, "limit": 2}),
            req(range={"before": lone, "limit": 2}),
            req(group={"by": ["dept"], "keys": [lone]}),
            req(aggregate=[{"column": "salary", "fn": "sum", "as": lone}]),
            req(sort=[{"column": lone, "dir": "asc"}]),
        ]
        for data in cases:
            assert [(x.code, x.message) for x in errors(data)] == [("bad_string", BAD)]
    # A JSON escape of a lone surrogate decodes to a lone code point in Python.
    data = json.loads('{"column": "name", "op": "eq", "value": "a\\ud800"}')
    assert codes(req(filter=data)) == ["bad_string"]


def test_accepts_a_surrogate_pair() -> None:
    ok(req(search="\U0001f600"))
    ok(req(search=json.loads('"\\ud83d\\ude00"')))


# Tree data (ADR 0022)

TREE: list[dict[str, Any]] = [
    {"name": "id", "type": "number", "key": True},
    {"name": "path", "type": "string", "path": True},
]


def test_accepts_tree_keys_and_writes_integral_floats_as_integers() -> None:
    v = ok(req(tree={"keys": [2, 4.0]}), TREE).value
    assert v is not None and v.tree == Tree((2, 4))
    assert isinstance(v.tree.keys[1], int)


def test_rejects_a_path_separator_in_a_string_key_of_a_path_column() -> None:
    allow = [{"name": "id", "type": "string", "key": True}, TREE[1]]
    assert [e.message for e in errors(req(tree={"keys": ["a/b"]}), allow)] == [
        'must not contain "/"'
    ]
    parent = [allow[0], {"name": "up", "type": "string", "parent": True}]
    assert ok(req(tree={"keys": ["a/b"]}), parent).value is not None


def test_rejects_tree_keys_over_the_depth_limit() -> None:
    keys = list(range(LIMITS.max_tree_depth + 1))
    assert [e.code for e in errors(req(tree={"keys": keys}), TREE)] == ["too_deep"]
    assert ok(req(tree={"keys": keys[:-1]}), TREE).value is not None
