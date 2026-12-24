"""The Lattice protocol over SQLAlchemy 2 Core.

`RowsQuery(table_or_select, columns=allow_list)(request, connection)` gives a `RowsResponse` as a
JSON-ready dict. The semantics follow the reference evaluator (`packages/protocol/src/evaluate.ts`).

Every column name, op and aggregate function comes from the allow-list. Every value from the
client (filter values, group keys, search text, cursor values) is a bound parameter. Every SQL
label is a name that this module makes (`c0`, `a1`, `p2`), never a client string.
"""

from __future__ import annotations

import json
import math
import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

import sqlalchemy as sa
from sqlalchemy.sql.elements import ColumnElement

from lattice_grid.protocol import (
    GROUP_COUNT_KEY,
    LIMITS,
    RESERVED_NAMES,
    TREE_PATH_SEPARATOR,
    Aggregate,
    And,
    CursorRange,
    FilterNode,
    Leaf,
    Not,
    OffsetRange,
    Or,
    ProtocolIssue,
    ProtocolValidationError,
    RowsRequest,
    json_number,
    parse_date,
    parse_rows_request,
)

__all__ = ["RowsQuery", "js_json"]

_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
_TYPES = ("string", "number", "boolean", "date")
_BINARY_COLLATION = {"postgresql": "C", "sqlite": "BINARY", "mysql": "utf8mb4_bin"}
_BINARY_COLLATION["mariadb"] = _BINARY_COLLATION["mysql"]

Expr = ColumnElement[Any]


class RowsQuery:
    """Answer Lattice requests from one table or one SELECT.

    `columns` is the allow-list: a list of `ColumnSchema` dicts, the same shape as in TypeScript.
    `key` names the unique row id column. It overrides any `key: True` in `columns`.
    """

    def __init__(
        self,
        source: sa.FromClause | sa.Select[Any],
        *,
        columns: Sequence[Mapping[str, Any]],
        key: str | None = None,
    ) -> None:
        cols = [dict(c) for c in columns]
        if key is not None:
            for c in cols:
                c["key"] = c.get("name") == key
        self.source = source.subquery("src") if isinstance(source, sa.Select) else source
        names = set()
        for c in cols:
            name = c.get("name")
            if not isinstance(name, str) or not _NAME.fullmatch(name) or name in RESERVED_NAMES:
                raise ValueError(f"column name {name!r} is not an identifier")
            if name in names:
                raise ValueError(f"column {name!r} is in the allow-list two times")
            if c.get("type") not in _TYPES:
                raise ValueError(f"column {name!r} has an unknown type")
            if name not in self.source.c:
                raise ValueError(f"column {name!r} is not in the source")
            names.add(name)
        keys = [c["name"] for c in cols if c.get("key") is True]
        if len(keys) > 1:
            raise ValueError("only one column can be the key")
        if key is not None and not keys:
            raise ValueError(f"key column {key!r} is not in the allow-list")
        self.columns: tuple[Mapping[str, Any], ...] = tuple(cols)
        self.key: str | None = keys[0] if keys else None
        tree = [c for c in cols if c.get("parent") is True or c.get("path") is True]
        key_type = next((c["type"] for c in cols if c["name"] == self.key), None)
        if len(tree) > 1 or any(
            (c.get("parent") is True and c["type"] != key_type)
            or (c.get("path") is True and c["type"] != "string")
            for c in tree
        ):
            raise ValueError(
                "tree data needs one parent column of the key type, or one string path column"
            )
        self.tree_column: Mapping[str, Any] | None = tree[0] if tree else None

    def __call__(self, request: object, connection: sa.Connection) -> dict[str, Any]:
        """Parse and run a request. Raises `ProtocolValidationError` when it is not valid."""
        parsed = parse_rows_request(request, self.columns)
        if parsed.value is None:
            raise ProtocolValidationError(parsed.errors)
        return _Run(self, parsed.value, connection).response()

    def respond(self, data: object, connection: sa.Connection) -> dict[str, Any]:
        """The HTTP body: the response, or `{"errors": [...]}` for an HTTP 400."""
        try:
            return self(data, connection)
        except ProtocolValidationError as e:
            return {"errors": [i.to_dict() for i in e.errors]}


def js_json(value: object) -> str:
    """Compact JSON with JavaScript number text, the same as `JSON.stringify`."""
    if isinstance(value, list):
        return "[" + ",".join(js_json(v) for v in value) + "]"
    if isinstance(value, float):
        return _js_float(value)
    return json.dumps(value, ensure_ascii=False)


def _js_float(x: float) -> str:
    """`Number.prototype.toString()` for a finite float."""
    if x == 0:
        return "0"
    if x.is_integer() and abs(x) < 1e21:
        return str(int(x))
    _, digits_t, exp = Decimal(repr(abs(x))).normalize().as_tuple()
    assert isinstance(exp, int)
    digits = "".join(map(str, digits_t))
    k, n = len(digits), len(digits) + exp
    s = "-" if x < 0 else ""
    if k <= n <= 21:
        return s + digits + "0" * (n - k)
    if 0 < n <= 21:
        return s + digits[:n] + "." + digits[n:]
    if -6 < n <= 0:
        return s + "0." + "0" * -n + digits
    e = n - 1
    mantissa = digits[0] + ("." + digits[1:] if k > 1 else "")
    return f"{s}{mantissa}e{'+' if e > 0 else '-'}{abs(e)}"


@dataclass(frozen=True)
class _Key:
    """One sort key of the output order."""

    column: str
    dir: str
    nulls: str


class _Run:
    def __init__(self, q: RowsQuery, req: RowsRequest, conn: sa.Connection) -> None:
        self.q, self.req, self.conn = q, req, conn
        self.dialect = conn.dialect.name
        self.types = {str(c["name"]): str(c["type"]) for c in q.columns}
        self.windows: dict[tuple[str, str, tuple[str, ...]], str] = {}
        sort = [_Key(s.column, s.dir, s.nulls or "last") for s in req.sort]
        self.leaf_keys = sort + ([_Key(q.key, "asc", "last")] if q.key else [])

    # Values

    def bind(self, column: str, value: object) -> tuple[object, bool]:
        """A client value as a bind value for the column, and False when no row value can equal
        it (a date-time that is not midnight, on a SQL DATE column)."""
        if self.types[column] != "date" or not isinstance(value, str):
            return value, True
        dt = parse_date(value)
        assert dt is not None  # The parser checked it.
        t = self.q.source.c[column].type
        if isinstance(t, sa.DateTime):
            return (dt if t.timezone else dt.replace(tzinfo=None)), True
        if isinstance(t, sa.Date):
            if dt.time() == datetime.min.time():
                return dt.date(), True
            # Not midnight: the bound is the next date. The comparisons below use it.
            return dt.date() + timedelta(days=1), False
        # shortcut: other column types bind the ISO string; use Date or DateTime for exact order.
        return value, True

    def out(self, type_: str, v: object) -> object:
        """A database value as a JSON value of the protocol type."""
        if v is None:
            return None
        if type_ == "boolean":
            return bool(v)
        if isinstance(v, Decimal):
            return int(v) if v == v.to_integral_value() else float(v)
        if isinstance(v, datetime | date):
            return v.isoformat()
        if isinstance(v, float) and not math.isfinite(v):
            # JSON has no NaN and no Infinity. `JSON.stringify` writes null.
            return None
        return v

    # Expressions

    def col(self, name: str, src: sa.FromClause) -> Expr:
        c: Expr = src.c[name]
        return c

    def ordered(self, name: str, src: sa.FromClause) -> Expr:
        """The column in binary collation when it is a string."""
        c = self.col(name, src)
        coll = _BINARY_COLLATION.get(self.dialect)
        return sa.collate(c, coll) if self.types[name] == "string" and coll else c

    def order(self, keys: Sequence[_Key], src: sa.FromClause, flip: bool = False) -> list[Any]:
        out: list[Any] = []
        for k in keys:
            e = self.ordered(k.column, src)
            asc = (k.dir == "asc") != flip
            nulls_first = (k.nulls == "first") != flip
            if self.dialect in ("mysql", "mariadb"):
                null = e.is_(None)
                out.append(null.desc() if nulls_first else null.asc())
                out.append(e.asc() if asc else e.desc())
            else:
                o = e.asc() if asc else e.desc()
                out.append(o.nulls_first() if nulls_first else o.nulls_last())
        return out

    def leaf(self, n: Leaf, src: sa.FromClause) -> Expr:
        c, name, op = self.col(n.column, src), n.column, n.op
        if op in ("blank", "notBlank"):
            if self.types[name] == "string":
                blank = sa.or_(c.is_(None), c == "")
                return blank if op == "blank" else sa.and_(c.is_not(None), c != "")
            return c.is_(None) if op == "blank" else c.is_not(None)
        if op in ("contains", "startsWith", "endsWith"):
            if op == "contains":
                return c.icontains(n.value, autoescape=True)
            if op == "startsWith":
                return c.istartswith(n.value, autoescape=True)
            return c.iendswith(n.value, autoescape=True)
        if op in ("in", "notIn"):
            assert isinstance(n.value, tuple)
            exact = [b for b, ok in (self.bind(name, v) for v in n.value) if ok]
            if op == "in":
                return c.in_(exact) if exact else sa.false()
            return c.not_in(exact) if exact else c.is_not(None)
        if op in ("between", "inRange"):
            assert isinstance(n.value, tuple)
            lo, hi = n.value
            upper = "lte" if op == "between" else "lt"
            return sa.and_(self.compare(name, "gte", lo, src), self.compare(name, upper, hi, src))
        return self.compare(name, op, n.value, src)

    def compare(self, name: str, op: str, value: object, src: sa.FromClause) -> Expr:
        v, exact = self.bind(name, value)
        e = self.ordered(name, src)
        if not exact:
            # `v` is the date after a non-midnight date-time `t`: d < t <=> d < v, d > t <=> d >= v.
            ops: dict[str, Callable[[], Expr]] = {
                "eq": sa.false,
                "ne": lambda: e.is_not(None),
                "lt": lambda: e < v,
                "lte": lambda: e < v,
                "gt": lambda: e >= v,
                "gte": lambda: e >= v,
            }
            return ops[op]()
        return {
            "eq": lambda: self.col(name, src) == v,
            "ne": lambda: self.col(name, src) != v,
            "lt": lambda: e < v,
            "lte": lambda: e <= v,
            "gt": lambda: e > v,
            "gte": lambda: e >= v,
        }[op]()

    def filter(self, n: FilterNode, src: sa.FromClause) -> Expr:
        if isinstance(n, And):
            return sa.and_(*(self.filter(x, src) for x in n.nodes))
        if isinstance(n, Or):
            return sa.or_(*(self.filter(x, src) for x in n.nodes))
        if isinstance(n, Not):
            return sa.not_(self.filter(n.node, src))
        return self.leaf(n, src)

    def where(self, src: sa.FromClause) -> list[Expr]:
        req, out = self.req, []
        if req.filter is not None:
            out.append(self.filter(req.filter, src))
        if req.search:
            names = [
                str(c["name"])
                for c in self.q.columns
                if c.get("search") is True and c["type"] == "string"
            ]
            hits = [self.col(n, src).icontains(req.search, autoescape=True) for n in names]
            out.append(sa.or_(*hits) if hits else sa.false())
        for name, k in zip(req.group.by, req.group.keys, strict=False):
            out.append(self.equal(name, k, src))
        return out

    def equal(self, name: str, value: object, src: sa.FromClause) -> Expr:
        """The `sameKey` of the evaluator: null equals null."""
        return (
            self.col(name, src).is_(None) if value is None else self.compare(name, "eq", value, src)
        )

    def scope(self, partitions: Sequence[tuple[Aggregate, tuple[str, ...]]] = ()) -> sa.Subquery:
        """The rows in the scope of the request, with a window column for each first/last."""
        src = self.q.source
        cols: list[Any] = [self.col(str(c["name"]), src) for c in self.q.columns]
        for a, part in partitions:
            ident = (a.fn, a.column, part)
            if a.fn not in ("first", "last") or ident in self.windows:
                continue
            label = f"w{len(self.windows)}"
            self.windows[ident] = label
            fn = sa.func.first_value if a.fn == "first" else sa.func.last_value
            cols.append(
                fn(self.col(a.column, src))
                .over(
                    partition_by=[self.col(p, src) for p in part] or None,
                    order_by=self.order(self.leaf_keys, src),
                    rows=(None, None),
                )
                .label(label)
            )
        level = self.tree_level(src) if self.req.tree is not None else []
        return sa.select(*cols).select_from(src).where(*self.where(src), *level).subquery("scope")

    # Tree data (ADR 0022). Each inner query reads an alias of the source, so it keeps the
    # conditions of a SELECT source and does not correlate to the outer row by mistake.

    def tree_level(self, src: sa.FromClause) -> list[Expr]:
        """The rows of the tree level. With a parent column, each key must also be a row of the
        source whose parent is the key before it: one flat EXISTS for each key. The filter does
        not apply to the ancestors."""
        tree, col, key = self.req.tree, self.q.tree_column, self.q.key
        assert tree is not None and col is not None and key is not None  # The parser checked it.
        keys, name = tree.keys, str(col["name"])
        if col.get("path") is True:
            return [self.equal(name, TREE_PATH_SEPARATOR.join(map(str, keys)), src)]
        chain: list[Expr] = []
        for i, k in enumerate(keys):
            inner = self.q.source.alias("lattice_chain")
            parent = keys[i - 1] if i else None
            cond = sa.and_(self.equal(key, k, inner), self.equal(name, parent, inner))
            chain.append(sa.exists(sa.select(1).select_from(inner).where(cond)))
        return [*chain, self.equal(name, keys[-1] if keys else None, src)]

    def tree_count(self, sq: sa.Subquery) -> Expr:
        """The number of direct children of the outer row that match the filter and the search."""
        tree, col, key = self.req.tree, self.q.tree_column, self.q.key
        assert tree is not None and col is not None and key is not None
        child = self.q.source.alias("lattice_child")
        name = str(col["name"])
        if col.get("path") is True:
            prefix = "".join(f"{k}{TREE_PATH_SEPARATOR}" for k in tree.keys)
            # `+` on strings is `||`, or `concat()` on MySQL.
            link = child.c[name] == sa.literal(prefix, sa.String) + sa.cast(sq.c[key], sa.String)
        else:
            link = child.c[name] == sq.c[key]
        sel = sa.select(sa.func.count()).select_from(child).where(link, *self.where(child))
        return sel.scalar_subquery()

    def aggregate(
        self, a: Aggregate, sq: sa.Subquery, part: tuple[str, ...], cond: Expr | None = None
    ) -> Expr:
        type_ = self.types[a.column]
        boolean = type_ == "boolean" and self.dialect == "postgresql"
        if a.fn in ("first", "last"):
            # One value in each partition: pick it. Postgres has no max(boolean).
            arg: Expr = sq.c[self.windows[(a.fn, a.column, part)]]
            fn: Any = sa.func.bool_or if boolean else sa.func.max
        elif a.fn in ("min", "max"):
            arg = self.ordered(a.column, sq)
            names = {"min": "bool_and", "max": "bool_or"} if boolean else {}
            fn = getattr(sa.func, names.get(a.fn, a.fn))
        else:
            arg, fn = sq.c[a.column], getattr(sa.func, a.fn)
        if cond is None:
            result: Expr = fn(arg)
        elif self.dialect == "postgresql":
            result = fn(arg).filter(cond)
        else:
            result = fn(sa.case((cond, arg)))
        return result

    def agg_type(self, a: Aggregate) -> str:
        return "number" if a.fn in ("count", "sum", "avg") else self.types[a.column]

    # The response

    def response(self) -> dict[str, Any]:
        req = self.req
        by, level = req.group.by, len(req.group.keys)
        group_col = by[level] if level < len(by) else None
        parts: list[tuple[Aggregate, tuple[str, ...]]] = [(a, ()) for a in req.aggregate]
        pivot_part: tuple[str, ...] = ()
        if group_col is not None:
            parts += [(a, (group_col,)) for a in req.aggregate]
        if req.pivot is not None:
            pivot_part = ((group_col,) if group_col else ()) + req.pivot.by
            parts += [(a, pivot_part) for a in req.pivot.values]
        sq = self.scope(parts) if any(a.fn in ("first", "last") for a, _ in parts) else self.scope()

        pivot_cells: list[tuple[str, Expr]] = []
        res: dict[str, Any] = {}
        if req.pivot is not None:
            pivot_columns, pivot_cells = self.pivot(sq, pivot_part)
            res["pivotColumns"] = pivot_columns

        if group_col is not None:
            body = self.groups(sq, group_col, pivot_cells)
        elif req.pivot is not None:
            body = self.pivot_row(sq, pivot_cells)
        else:
            body = self.leaves(sq)
        out = {"rows": body.pop("rows"), **body, **res}
        if req.aggregate:
            row = self.conn.execute(
                sa.select(
                    *(self.aggregate(a, sq, ()).label(f"a{i}") for i, a in enumerate(req.aggregate))
                ).select_from(sq)
            ).one()
            out["total"] = {
                a.key: self.out(self.agg_type(a), row[i]) for i, a in enumerate(req.aggregate)
            }
        return out

    def pivot(
        self, sq: sa.Subquery, part: tuple[str, ...]
    ) -> tuple[list[dict[str, Any]], list[tuple[str, Expr]]]:
        pivot = self.req.pivot
        assert pivot is not None
        by = [sq.c[c] for c in pivot.by]
        # Count the distinct pivot values first: they come from the data, not from the request.
        width = self.conn.execute(
            sa.select(sa.func.count()).select_from(sa.select(*by).group_by(*by).subquery("pv"))
        ).scalar_one()
        if width > LIMITS.max_pivot_values:
            message = f"{width} distinct pivot values; at most {LIMITS.max_pivot_values}"
            raise ProtocolValidationError([ProtocolIssue("pivot", "pivot_too_wide", message)])
        keys = [_Key(c, "asc", "last") for c in pivot.by]
        combos = self.conn.execute(
            sa.select(*(sq.c[c] for c in pivot.by))
            .group_by(*(sq.c[c] for c in pivot.by))
            .order_by(*self.order(keys, sq))
        ).all()
        columns, cells = [], []
        for combo in combos:
            out = [self.out(self.types[c], v) for c, v in zip(pivot.by, combo, strict=True)]
            cond = sa.and_(
                *(
                    sq.c[c].is_(None) if v is None else sq.c[c] == v
                    for c, v in zip(pivot.by, combo, strict=True)
                )
            )
            for a in pivot.values:
                field = js_json([*out, a.key])
                columns.append({"field": field, "keys": out, "value": a.key})
                cells.append((field, self.aggregate(a, sq, part, cond)))
        return columns, cells

    def groups(self, sq: sa.Subquery, col: str, cells: list[tuple[str, Expr]]) -> dict[str, Any]:
        req = self.req
        s = next((x for x in req.sort if x.column == col), None)
        keys = [_Key(col, s.dir if s else "asc", (s.nulls if s else None) or "last")]
        aggs = [self.aggregate(a, sq, (col,)).label(f"a{i}") for i, a in enumerate(req.aggregate)]
        sel = (
            sa.select(
                sq.c[col].label("k"),
                *aggs,
                sa.func.count().label("n"),
                *(e.label(f"p{i}") for i, (_, e) in enumerate(cells)),
            )
            .select_from(sq)
            .group_by(sq.c[col])
        )

        def row(r: sa.Row[Any]) -> dict[str, Any]:
            m = r._mapping
            d: dict[str, Any] = {col: self.out(self.types[col], m["k"])}
            for i, a in enumerate(req.aggregate):
                d[a.key] = self.out(self.agg_type(a), m[f"a{i}"])
            d[GROUP_COUNT_KEY] = m["n"]
            values = req.pivot.values if req.pivot else ()
            for i, (field, _) in enumerate(cells):
                d[field] = self.out(self.agg_type(values[i % len(values)]), m[f"p{i}"])
            return d

        def count() -> int:
            inner = sa.select(sq.c[col]).group_by(sq.c[col]).subquery("g")
            return int(
                self.conn.execute(sa.select(sa.func.count()).select_from(inner)).scalar_one()
            )

        return self.page(sel, sq, keys, lambda r: [r._mapping["k"]], row, count)

    def pivot_row(self, sq: sa.Subquery, cells: list[tuple[str, Expr]]) -> dict[str, Any]:
        req = self.req
        pivot = req.pivot
        assert pivot is not None
        aggs = [self.aggregate(a, sq, ()) for a in req.aggregate]
        r = self.conn.execute(
            sa.select(*aggs, sa.func.count(), *(e for _, e in cells)).select_from(sq)
        ).one()
        row: dict[str, Any] = {
            a.key: self.out(self.agg_type(a), r[i]) for i, a in enumerate(req.aggregate)
        }
        row[GROUP_COUNT_KEY] = r[len(aggs)]
        for i, (field, _) in enumerate(cells):
            a = pivot.values[i % len(pivot.values)]
            row[field] = self.out(self.agg_type(a), r[len(aggs) + 1 + i])
        # One row with an empty sort tuple: any cursor is at (or past) it.
        rng = req.range
        if isinstance(rng, OffsetRange):
            rows = [row][rng.start : rng.end]
            last = rng.end >= 1
            out: dict[str, Any] = {"rows": rows}
        else:
            if rng.after is not None or rng.before is not None:
                self.decode(rng.after if rng.after is not None else rng.before or "", [], rng)
            rows = [] if rng.after is not None or rng.before is not None else [row]
            last = rng.before is None
            out = {"rows": rows, "cursor": {}}
        if req.count is True or last:
            out["count"] = 1
        return out

    def leaves(self, sq: sa.Subquery) -> dict[str, Any]:
        req, q = self.req, self.q
        if req.columns is not None:
            names = list(dict.fromkeys([*([q.key] if q.key else []), *req.columns]))
        else:
            names = [str(c["name"]) for c in q.columns]
        tree = [self.tree_count(sq).label("n")] if req.tree is not None else []
        sel = sa.select(
            *(sq.c[n].label(f"c{i}") for i, n in enumerate(names)),
            *(sq.c[k.column].label(f"s{i}") for i, k in enumerate(self.leaf_keys)),
            *tree,
        ).select_from(sq)

        def row(r: sa.Row[Any]) -> dict[str, Any]:
            out = {n: self.out(self.types[n], r[i]) for i, n in enumerate(names)}
            if req.tree is not None:
                out[GROUP_COUNT_KEY] = int(r._mapping["n"])
            return out

        def tuple_(r: sa.Row[Any]) -> list[Any]:
            return [r[len(names) + i] for i in range(len(self.leaf_keys))]

        def count() -> int:
            return int(self.conn.execute(sa.select(sa.func.count()).select_from(sq)).scalar_one())

        return self.page(sel, sq, self.leaf_keys, tuple_, row, count)

    # Paging

    def page(
        self,
        sel: sa.Select[Any],
        sq: sa.Subquery,
        keys: list[_Key],
        tuple_: Callable[[sa.Row[Any]], list[Any]],
        row: Callable[[sa.Row[Any]], dict[str, Any]],
        count: Callable[[], int],
    ) -> dict[str, Any]:
        req, rng = self.req, self.req.range
        ordered = sel.order_by(*self.order(keys, sq))
        if isinstance(rng, OffsetRange):
            size = rng.end - rng.start
            got = self.conn.execute(ordered.offset(rng.start).limit(size + 1)).all()
            out: dict[str, Any] = {"rows": [row(r) for r in got[:size]]}
            last = len(got) <= size
            if req.count is True or last:
                exact = last and (got or rng.start == 0)
                out["count"] = rng.start + len(got) if exact else count()
            return out
        assert isinstance(rng, CursorRange)
        limit = rng.limit
        cursor: dict[str, str] = {}
        at: list[object] | None
        if rng.before is not None:
            at = self.decode(rng.before, keys, rng)
            got = self.conn.execute(
                sel.where(self.seek(keys, at, sq, "before"))
                .order_by(*self.order(keys, sq, flip=True))
                .limit(limit + 1)
            ).all()
            page = list(reversed(got[:limit]))
            has_prev = len(got) > limit
            has_next = self.exists(
                sel, sa.or_(self.seek(keys, at, sq, "after"), self.same(keys, at, sq))
            )
        else:
            at = None if rng.after is None else self.decode(rng.after, keys, rng)
            got = self.conn.execute(
                (ordered if at is None else ordered.where(self.seek(keys, at, sq, "after"))).limit(
                    limit + 1
                )
            ).all()
            page = list(got[:limit])
            has_next = len(got) > limit
            has_prev = at is not None and self.exists(
                sel, sa.or_(self.seek(keys, at, sq, "before"), self.same(keys, at, sq))
            )
        if page and has_next:
            cursor["next"] = self.encode(keys, tuple_(page[-1]))
        if page and has_prev:
            cursor["prev"] = self.encode(keys, tuple_(page[0]))
        out = {"rows": [row(r) for r in page], "cursor": cursor}
        if req.count is True or not has_next:
            out["count"] = len(page) if at is None and not has_next else count()
        return out

    def exists(self, sel: sa.Select[Any], cond: Expr) -> bool:
        return self.conn.execute(sel.where(cond).limit(1)).first() is not None

    def encode(self, keys: list[_Key], values: list[Any]) -> str:
        return js_json(
            [self.out(self.types[k.column], v) for k, v in zip(keys, values, strict=True)]
        )

    def decode(self, cursor: str, keys: list[_Key], rng: CursorRange) -> list[object]:
        """Check each cursor value against the type of its sort column, and make it a bind value."""
        path = "range.after" if rng.after is not None else "range.before"
        bad = ProtocolValidationError([ProtocolIssue(path, "bad_cursor", "bad cursor")])
        try:
            raw = json.loads(cursor)
        except (ValueError, RecursionError):
            raise bad from None
        if not isinstance(raw, list) or len(raw) != len(keys):
            raise bad
        out: list[object] = []
        for k, v in zip(keys, raw, strict=True):
            type_ = self.types[k.column]
            if v is None:
                out.append(None)
                continue
            fits = {
                "string": isinstance(v, str),
                "number": json_number(v) is not None,
                "boolean": isinstance(v, bool),
                "date": isinstance(v, str) and parse_date(v) is not None,
            }[type_]
            if not fits:
                raise bad
            b = self.cursor_value(k.column, v)
            if b is None:
                raise bad
            out.append(b)
        return out

    def cursor_value(self, column: str, v: object) -> object:
        """A cursor value as a bind value, exactly as the server wrote it, or None when bad.

        Cursor values keep microseconds and 64-bit integers, which filter values (JavaScript
        numbers and milliseconds) do not.
        """
        if self.types[column] == "number":
            if isinstance(v, int) and not isinstance(v, bool) and -(2**63) <= v < 2**63:
                return v
            return json_number(v)
        if self.types[column] != "date":
            return v
        assert isinstance(v, str)
        t = self.q.source.c[column].type
        try:
            if isinstance(t, sa.DateTime):
                dt = datetime.fromisoformat(v)
                if dt.tzinfo is not None:
                    dt = dt.astimezone(UTC)
                    return dt if t.timezone else dt.replace(tzinfo=None)
                return dt.replace(tzinfo=UTC) if t.timezone else dt
            if isinstance(t, sa.Date):
                return date.fromisoformat(v)
        except ValueError:
            return None
        return v

    def same(self, keys: list[_Key], at: list[object], sq: sa.Subquery) -> Expr:
        return sa.and_(
            sa.true(),
            *(
                sq.c[k.column].is_(None) if v is None else self.ordered(k.column, sq) == v
                for k, v in zip(keys, at, strict=True)
            ),
        )

    def seek(self, keys: list[_Key], at: list[object], sq: sa.Subquery, way: str) -> Expr:
        """Rows strictly after (or before) the cursor tuple in the output order. It names
        null handling for each key, so no branch is unknown."""
        branches: list[Expr] = []
        for i, k in enumerate(keys):
            e, v = self.ordered(k.column, sq), at[i]
            nulls_last = k.nulls == "last"
            ahead = (k.dir == "asc") == (way == "after")  # True: `>` is the way to go.
            if v is None:
                # Non-null values are after a null when nulls are first.
                step: Expr = e.is_not(None) if nulls_last != (way == "after") else sa.false()
            else:
                cmp = e > v if ahead else e < v
                nulls_this_way = nulls_last == (way == "after")
                step = sa.or_(e.is_(None), cmp) if nulls_this_way else cmp
            prefix = self.same(keys[:i], at[:i], sq)
            branches.append(sa.and_(prefix, step))
        return sa.or_(sa.false(), *branches)
