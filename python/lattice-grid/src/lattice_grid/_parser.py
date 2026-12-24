"""The parser of a rows request: a port of parse.ts. It is the trust boundary of every server."""

from __future__ import annotations

import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import replace
from typing import Any, Literal

from lattice_grid._filter import FilterParser
from lattice_grid._reader import BAD_STRING, MISSING, Reader, as_scalar, one_of
from lattice_grid._types import (
    AGGREGATE_FNS,
    GROUP_COUNT_KEY,
    LIMITS,
    TREE_PATH_SEPARATOR,
    Aggregate,
    CursorRange,
    FilterNode,
    Group,
    GroupKey,
    OffsetRange,
    ParseResult,
    Pivot,
    RowsRequest,
    Scalar,
    SortItem,
    Tree,
)
from lattice_grid._values import bad_string, json_number, safe_int, utf16_len

RESERVED_NAMES = frozenset({"__proto__", "constructor", "prototype"})
_IDENTIFIER = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
_REQUEST_KEYS = (
    "v",
    "range",
    "sort",
    "filter",
    "search",
    "group",
    "aggregate",
    "pivot",
    "columns",
    "count",
    "tree",
)


def aggregate_fits_type(fn: str, type_: str) -> bool:
    return type_ == "number" if fn in ("sum", "avg") else True


def _allows(col: Mapping[str, Any], fn: str) -> bool:
    return fn in (col.get("aggregate") or ()) and aggregate_fits_type(fn, str(col["type"]))


def _is_output_name(s: str) -> bool:
    return utf16_len(s) <= 64 and bool(_IDENTIFIER.fullmatch(s)) and s not in RESERVED_NAMES


def parse_rows_request(data: object, columns: Sequence[Mapping[str, Any]]) -> ParseResult:
    """Validate a request against the server allow-list. It never raises.

    On success it returns a fresh frozen `RowsRequest` that holds only known keys.
    """
    r = Reader(columns)
    value = _Parser(r, any(c.get("key") is True for c in columns)).request(data)
    if r.issues or value is None:
        return ParseResult(None, tuple(r.issues))
    return ParseResult(value)


class _Parser:
    def __init__(self, reader: Reader, has_key: bool) -> None:
        self.r = reader
        self.has_key = has_key

    def request(self, data: object) -> RowsRequest | None:
        o = self.r.obj(data, "", _REQUEST_KEYS)
        if o is None:
            return None
        self.version(o.get("v", MISSING))
        range_ = self.range(o.get("range", MISSING))
        sort = self.sort(o.get("sort", MISSING))
        filter_ = self.filter(o.get("filter", MISSING))
        group = self.group(o.get("group", MISSING))
        taken = group.by if group else ()
        aggregate = self.aggregates(o.get("aggregate", MISSING), "aggregate", taken)
        optional = self.optional(o, bool(taken) or bool(aggregate))
        # A part that is None has an issue, so the request goes no further.
        if range_ is None or sort is None or group is None or aggregate is None:
            return None
        return RowsRequest(range_, sort, filter_, group, aggregate, **optional)

    def optional(self, o: dict[Any, Any], grouped: bool) -> dict[str, Any]:
        """The optional parts that the request has. A part with an issue is None."""
        out: dict[str, Any] = {}

        def read(key: str, parse: Callable[[object], object]) -> None:
            if key in o:
                out[key] = parse(o[key])

        read("search", lambda x: self.r.string(x, "search", LIMITS.max_search))
        read("pivot", self.pivot)
        read("columns", self.projection)
        read("count", self.count)
        read("tree", lambda x: self.tree(x, grouped or out.get("pivot") is not None))
        return out

    def version(self, v: object) -> None:
        if isinstance(v, bool) or not isinstance(v, int | float) or v != 1:
            self.r.err("v", "invalid", "must be 1")

    def filter(self, data: object) -> FilterNode | None:
        """None for no filter, and for a filter that has an issue."""
        return None if data is None else FilterParser(self.r).node(data, "filter", 1)

    def projection(self, data: object) -> tuple[str, ...] | None:
        items = self.r.array(data, "columns", LIMITS.max_list)
        if items is None:
            return None
        found = [self.r.column(c, f"columns[{i}]") for i, c in enumerate(items)]
        return tuple(str(c["name"]) for c in found if c is not None)

    def count(self, data: object) -> bool | None:
        if isinstance(data, bool):
            return data
        self.r.err("count", "invalid", "must be a boolean")
        return None

    def range(self, data: object) -> OffsetRange | CursorRange | None:
        if isinstance(data, dict) and ("start" in data or "end" in data):
            return self.offset_range(data)
        return self.cursor_range(data)

    def offset_range(self, data: dict[Any, Any]) -> OffsetRange | None:
        self.r.obj(data, "range", ["start", "end"])
        start, end = safe_int(data.get("start")), safe_int(data.get("end"))
        if start is None or end is None or not 0 <= start <= end:
            self.r.err("range", "bad_range", "needs integers with 0 <= start <= end")
            return None
        if end - start > LIMITS.max_page:
            self.r.err("range", "bad_range", f"at most {LIMITS.max_page} rows")
            return None
        return OffsetRange(start, end)

    def cursor_range(self, data: object) -> CursorRange | None:
        o = self.r.obj(data, "range", ["after", "before", "limit"])
        if o is None:
            return None
        limit = self.limit(o.get("limit"))
        sides = [k for k in ("after", "before") if k in o]
        if limit is None or not self.can_page(sides):
            return None
        if not sides:
            return CursorRange(limit)
        cursor = self.r.string(o[sides[0]], f"range.{sides[0]}", LIMITS.max_cursor)
        return None if cursor is None else CursorRange(limit, **{sides[0]: cursor})

    def limit(self, data: object) -> int | None:
        limit = safe_int(data)
        if limit is not None and 1 <= limit <= LIMITS.max_page:
            return limit
        message = f"needs an integer from 1 to {LIMITS.max_page}"
        self.r.err("range.limit", "bad_range", message)
        return None

    def can_page(self, sides: list[str]) -> bool:
        if len(sides) == 2:
            self.r.err("range", "bad_range", "use after or before, not both")
        elif not self.has_key:
            self.r.err("range", "bad_range", "cursor paging needs a key column")
        return len(sides) < 2 and self.has_key

    def sort(self, data: object) -> tuple[SortItem, ...] | None:
        items = self.r.array(data, "sort", LIMITS.max_sort)
        if items is None:
            return None
        out = [self.sort_item(item, f"sort[{i}]") for i, item in enumerate(items)]
        return tuple(s for s in out if s is not None)

    def sort_item(self, data: object, path: str) -> SortItem | None:
        o = self.r.obj(data, path, ["column", "dir", "nulls"])
        if o is None:
            return None
        col = self.r.column(o.get("column", MISSING), f"{path}.column")
        if col is not None and col.get("sort") is not True:
            self.r.err(f"{path}.column", "not_sortable", f'cannot sort by "{col["name"]}"')
        dir_: Literal["asc", "desc"] | None = self.word(
            o.get("dir"), ("asc", "desc"), f"{path}.dir"
        )
        nulls: Literal["first", "last"] | None = None
        if "nulls" in o:
            nulls = self.word(o["nulls"], ("first", "last"), f"{path}.nulls")
        return None if col is None or dir_ is None else SortItem(str(col["name"]), dir_, nulls)

    def word(self, data: object, words: tuple[str, str], path: str) -> Any:
        """One of two words."""
        found = one_of(data, words)
        if found is None:
            self.r.err(path, "invalid", f'must be "{words[0]}" or "{words[1]}"')
        return found

    def group(self, data: object) -> Group | None:
        o = self.r.obj(data, "group", ["by", "keys"])
        if o is None:
            return None
        by = self.group_columns(o.get("by", MISSING), "group.by")
        keys = self.r.array(o.get("keys", MISSING), "group.keys", LIMITS.max_group_by)
        if by is None or keys is None:
            return None
        values = self.group_keys(keys, by)
        return None if values is None else Group(by, values)

    def group_keys(self, keys: list[Any], by: tuple[str, ...]) -> tuple[GroupKey, ...] | None:
        if len(keys) > len(by):
            self.r.err("group.keys", "too_many_keys", "keys.length must be at most by.length")
            return None
        values = [self.group_key(k, by[i], f"group.keys[{i}]") for i, k in enumerate(keys)]
        return None if any(v is MISSING for v in values) else tuple(values)

    def group_key(self, data: object, column: str, path: str) -> Any:
        """A `GroupKey` (None is null), or `MISSING`."""
        if data is None:
            return None
        v = self.r.scalar(data, str(self.r.columns[column]["type"]), path)
        return as_scalar(v) if v is not MISSING else MISSING

    def group_columns(self, data: object, path: str) -> tuple[str, ...] | None:
        items = self.r.array(data, path, LIMITS.max_group_by)
        if items is None:
            return None
        names = [self.group_column(item, f"{path}[{i}]") for i, item in enumerate(items)]
        out = tuple(n for n in names if n is not None)
        return out if len(out) == len(items) else None

    def group_column(self, data: object, path: str) -> str | None:
        col = self.r.column(data, path)
        if col is None:
            return None
        if col.get("group") is not True:
            self.r.err(path, "not_groupable", f'cannot group by "{col["name"]}"')
            return None
        return str(col["name"])

    def aggregates(
        self, data: object, path: str, taken: Sequence[str]
    ) -> tuple[Aggregate, ...] | None:
        items = self.r.array(data, path, LIMITS.max_list)
        if items is None:
            return None
        out: list[Aggregate] = []
        used = {*taken, GROUP_COUNT_KEY}
        for i, item in enumerate(items):
            a = self.aggregate(item, f"{path}[{i}]")
            if a is None:
                continue
            if a.key in used:
                self.r.err(f"{path}[{i}].as", "invalid", f'duplicate output key "{a.key}"')
                continue
            used.add(a.key)
            out.append(a)
        return tuple(out) if len(out) == len(items) else None

    def aggregate(self, data: object, path: str) -> Aggregate | None:
        o = self.r.obj(data, path, ["column", "fn", "as"])
        if o is None:
            return None
        col = self.r.column(o.get("column", MISSING), f"{path}.column")
        fn = one_of(o.get("fn"), AGGREGATE_FNS)
        if fn is None:
            self.r.err(f"{path}.fn", "invalid", "unknown aggregate fn")
            return None
        if col is None:
            return None
        a = Aggregate(str(col["name"]), fn)
        if not _allows(col, fn):
            message = f'"{fn}" is not allowed on "{a.column}"'
            self.r.err(f"{path}.fn", "aggregate_not_allowed", message)
            return None
        return self.named(a, o["as"], f"{path}.as") if "as" in o else a

    def named(self, a: Aggregate, data: object, path: str) -> Aggregate | None:
        name = self.output_name(data, path)
        return None if name is None else replace(a, as_=name)

    def output_name(self, data: object, path: str) -> str | None:
        if isinstance(data, str) and bad_string(data):
            self.r.err(path, "bad_string", BAD_STRING)
            return None
        if not isinstance(data, str) or not _is_output_name(data):
            self.r.err(path, "invalid", "must be an identifier of at most 64 characters")
            return None
        return data

    def tree(self, data: object, flat: bool) -> Tree | None:
        """Tree data: the path of row keys to the parent row. Not with group, pivot or aggregate."""
        o = self.r.obj(data, "tree", ["keys"])
        if o is None:
            return None
        found = self.tree_columns()
        if found is None:
            return None
        if flat:
            self.r.err("tree", "invalid", "tree data cannot have group, pivot or aggregate")
            return None
        keys = self.tree_keys(o.get("keys", MISSING), *found)
        return None if keys is None else Tree(keys)

    def tree_keys(self, data: object, type_: str, is_path: bool) -> tuple[Scalar, ...] | None:
        items = self.tree_items(data)
        if items is None:
            return None
        keys = [self.tree_key(k, type_, is_path, f"tree.keys[{i}]") for i, k in enumerate(items)]
        out = tuple(k for k in keys if k is not None)
        return out if len(out) == len(items) else None

    def tree_columns(self) -> tuple[str, bool] | None:
        """The type of the key column, and True for a path column."""
        cols = self.r.columns.values()
        key = next((c for c in cols if c.get("key") is True), None)
        tree_col = next((c for c in cols if c.get("parent") is True or c.get("path") is True), None)
        if key is None or tree_col is None:
            message = "tree data needs a key column and a parent or path column"
            self.r.err("tree", "invalid", message)
            return None
        return str(key["type"]), tree_col.get("path") is True

    def tree_items(self, data: object) -> list[Any] | None:
        if isinstance(data, list) and len(data) > LIMITS.max_tree_depth:
            message = f"tree depth is at most {LIMITS.max_tree_depth}"
            self.r.err("tree.keys", "too_deep", message)
            return None
        return self.r.array(data, "tree.keys", LIMITS.max_tree_depth)

    def tree_key(self, data: object, type_: str, is_path: bool, path: str) -> Scalar | None:
        v = self.r.scalar(data, type_, path)
        if v is MISSING:
            return None
        # A number key is an integer, so each port writes it in a path in the same way.
        if json_number(v) is not None:
            n = safe_int(v)
            if n is None:
                self.r.err(path, "invalid", "must be an integer")
            return n
        if is_path and isinstance(v, str) and TREE_PATH_SEPARATOR in v:
            self.r.err(path, "invalid", f'must not contain "{TREE_PATH_SEPARATOR}"')
            return None
        return as_scalar(v)

    def pivot(self, data: object) -> Pivot | None:
        o = self.r.obj(data, "pivot", ["by", "values"])
        if o is None:
            return None
        by = self.group_columns(o.get("by", MISSING), "pivot.by")
        values = self.aggregates(o.get("values", MISSING), "pivot.values", ())
        return Pivot(by, values) if by is not None and values is not None else None
