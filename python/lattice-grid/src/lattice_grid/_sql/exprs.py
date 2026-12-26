"""The SQL expressions of one request: values, columns, the order and the filter."""

from __future__ import annotations

import math
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

import sqlalchemy as sa
from sqlalchemy.sql.elements import ColumnElement

from lattice_grid.protocol import And, FilterNode, Leaf, Not, Or, json_number, parse_date

_BINARY_COLLATION = {"postgresql": "C", "sqlite": "BINARY", "mysql": "utf8mb4_bin"}
_BINARY_COLLATION["mariadb"] = _BINARY_COLLATION["mysql"]

Expr = ColumnElement[Any]


@dataclass(frozen=True)
class Key:
    """One sort key of the output order."""

    column: str
    dir: str
    nulls: str


def json_value(type_: str, v: object) -> object:
    """A database value as a JSON value of the protocol type."""
    if type_ == "boolean":
        return None if v is None else bool(v)
    if isinstance(v, datetime | date):
        return v.isoformat()
    return _json_number(v) if isinstance(v, Decimal | float) else v


def _json_number(v: Decimal | float) -> int | float | None:
    if not math.isfinite(v):
        # JSON has no NaN and no Infinity. `JSON.stringify` writes null.
        return None
    if isinstance(v, Decimal):
        return int(v) if v == v.to_integral_value() else float(v)
    return v


def _zoned(dt: datetime, column: sa.DateTime) -> datetime:
    """The instant as the column holds it. A datetime with no zone is UTC."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC) if column.timezone else dt
    dt = dt.astimezone(UTC)
    return dt if column.timezone else dt.replace(tzinfo=None)


#: The comparisons of a column with a value.
_COMPARE: Mapping[str, Callable[[Expr, object], Expr]] = {
    "eq": lambda e, v: e == v,
    "ne": lambda e, v: e != v,
    "lt": lambda e, v: e < v,
    "lte": lambda e, v: e <= v,
    "gt": lambda e, v: e > v,
    "gte": lambda e, v: e >= v,
}

#: The same for a DATE column and a date-time `t` that is not midnight. The value is the date
#: after `t`: d < t <=> d < v, d > t <=> d >= v.
_COMPARE_NEXT_DATE: Mapping[str, Callable[[Expr, object], Expr]] = {
    "eq": lambda e, v: sa.false(),
    "ne": lambda e, v: e.is_not(None),
    "lt": lambda e, v: e < v,
    "lte": lambda e, v: e < v,
    "gt": lambda e, v: e >= v,
    "gte": lambda e, v: e >= v,
}

_TEXT: Mapping[str, Callable[[Expr, Any], Expr]] = {
    "contains": lambda c, v: c.icontains(v, autoescape=True),
    "startsWith": lambda c, v: c.istartswith(v, autoescape=True),
    "endsWith": lambda c, v: c.iendswith(v, autoescape=True),
}


class Exprs:
    def __init__(self, source: sa.FromClause, columns: Sequence[Mapping[str, Any]], dialect: str):
        self.source, self.dialect = source, dialect
        self.types = {str(c["name"]): str(c["type"]) for c in columns}

    def out(self, column: str, v: object) -> object:
        return json_value(self.types[column], v)

    def bind(self, column: str, value: object) -> tuple[object, bool]:
        """A client value as a bind value for the column, and False when no row value can equal
        it (a date-time that is not midnight, on a SQL DATE column)."""
        if self.types[column] != "date" or not isinstance(value, str):
            return value, True
        dt = parse_date(value)
        assert dt is not None  # The parser checked it.
        t = self.source.c[column].type
        if isinstance(t, sa.DateTime):
            return (dt if t.timezone else dt.replace(tzinfo=None)), True
        if isinstance(t, sa.Date):
            if dt.time() == datetime.min.time():
                return dt.date(), True
            # Not midnight: the bound is the next date. The comparisons below use it.
            return dt.date() + timedelta(days=1), False
        # shortcut: other column types bind the ISO string; use Date or DateTime for exact order.
        return value, True

    def cursor_value(self, column: str, v: object) -> object:
        """A cursor value as a bind value, exactly as the server wrote it, or None when bad.

        Cursor values keep microseconds and 64-bit integers, which filter values (JavaScript
        numbers and milliseconds) do not.
        """
        type_ = self.types[column]
        if type_ == "number":
            if isinstance(v, int) and not isinstance(v, bool) and -(2**63) <= v < 2**63:
                return v
            return json_number(v)
        return self._cursor_date(column, v) if type_ == "date" else v

    def _cursor_date(self, column: str, v: object) -> object:
        assert isinstance(v, str)
        t = self.source.c[column].type
        try:
            if isinstance(t, sa.DateTime):
                return _zoned(datetime.fromisoformat(v), t)
            return date.fromisoformat(v) if isinstance(t, sa.Date) else v
        except ValueError:
            return None

    def col(self, name: str, src: sa.FromClause) -> Expr:
        c: Expr = src.c[name]
        return c

    def ordered(self, name: str, src: sa.FromClause) -> Expr:
        """The column in binary collation when it is a string."""
        c = self.col(name, src)
        coll = _BINARY_COLLATION.get(self.dialect)
        return sa.collate(c, coll) if self.types[name] == "string" and coll else c

    def order(self, keys: Sequence[Key], src: sa.FromClause, flip: bool = False) -> list[Any]:
        return [part for k in keys for part in self._order_key(k, src, flip)]

    def _order_key(self, k: Key, src: sa.FromClause, flip: bool) -> list[Any]:
        e = self.ordered(k.column, src)
        nulls_first = (k.nulls == "first") != flip
        o = e.asc() if (k.dir == "asc") != flip else e.desc()
        if self.dialect in ("mysql", "mariadb"):
            null = e.is_(None)
            return [null.desc() if nulls_first else null.asc(), o]
        return [o.nulls_first() if nulls_first else o.nulls_last()]

    def leaf(self, n: Leaf, src: sa.FromClause) -> Expr:
        c, op = self.col(n.column, src), n.op
        if op in ("blank", "notBlank"):
            return self._blank(n, c)
        if op in _TEXT:
            return _TEXT[op](c, n.value)
        if op in ("in", "notIn"):
            return self._in(n, c)
        if op in ("between", "inRange"):
            assert isinstance(n.value, tuple)
            lo, hi = n.value
            upper = "lte" if op == "between" else "lt"
            low = self.compare(n.column, "gte", lo, src)
            return sa.and_(low, self.compare(n.column, upper, hi, src))
        return self.compare(n.column, op, n.value, src)

    def _blank(self, n: Leaf, c: Expr) -> Expr:
        if n.op == "blank":
            null: Expr = c.is_(None)
            return sa.or_(null, c == "") if self.types[n.column] == "string" else null
        some: Expr = c.is_not(None)
        return sa.and_(some, c != "") if self.types[n.column] == "string" else some

    def _in(self, n: Leaf, c: Expr) -> Expr:
        assert isinstance(n.value, tuple)
        exact = [b for b, ok in (self.bind(n.column, v) for v in n.value) if ok]
        if n.op == "in":
            return c.in_(exact) if exact else sa.false()
        return c.not_in(exact) if exact else c.is_not(None)

    def compare(self, name: str, op: str, value: object, src: sa.FromClause) -> Expr:
        v, exact = self.bind(name, value)
        if not exact:
            return _COMPARE_NEXT_DATE[op](self.ordered(name, src), v)
        # `eq` and `ne` use the collation of the column: an index works.
        e = self.col(name, src) if op in ("eq", "ne") else self.ordered(name, src)
        return _COMPARE[op](e, v)

    def filter(self, n: FilterNode, src: sa.FromClause) -> Expr:
        if isinstance(n, And):
            return sa.and_(*(self.filter(x, src) for x in n.nodes))
        if isinstance(n, Or):
            return sa.or_(*(self.filter(x, src) for x in n.nodes))
        if isinstance(n, Not):
            return sa.not_(self.filter(n.node, src))
        return self.leaf(n, src)

    def equal(self, name: str, value: object, src: sa.FromClause) -> Expr:
        """The `sameKey` of the evaluator: null equals null."""
        return (
            self.col(name, src).is_(None) if value is None else self.compare(name, "eq", value, src)
        )
