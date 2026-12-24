"""Offset pages and cursor pages of one SELECT."""

from __future__ import annotations

import json
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

import sqlalchemy as sa

from lattice_grid._sql.exprs import Expr, Exprs, Key
from lattice_grid._sql.json_text import js_json
from lattice_grid.protocol import (
    CursorRange,
    OffsetRange,
    ProtocolIssue,
    ProtocolValidationError,
    json_number,
    parse_date,
)

_FITS: Mapping[str, Callable[[object], bool]] = {
    "string": lambda v: isinstance(v, str),
    "number": lambda v: json_number(v) is not None,
    "boolean": lambda v: isinstance(v, bool),
    "date": lambda v: isinstance(v, str) and parse_date(v) is not None,
}


@dataclass(frozen=True)
class Listing:
    """A SELECT on the scope, its order, and how to read a row."""

    select: sa.Select[Any]
    scope: sa.Subquery
    keys: Sequence[Key]
    #: The values of `keys` in a row.
    tuple_: Callable[[sa.Row[Any]], list[Any]]
    row: Callable[[sa.Row[Any]], dict[str, Any]]
    count: Callable[[], int]


class Pager:
    def __init__(self, exprs: Exprs, conn: sa.Connection, want_count: bool) -> None:
        self.x, self.conn, self.want_count = exprs, conn, want_count

    def page(self, listing: Listing, rng: OffsetRange | CursorRange) -> dict[str, Any]:
        if isinstance(rng, OffsetRange):
            return self._offset_page(listing, rng)
        return self._cursor_page(listing, rng)

    def _offset_page(self, li: Listing, rng: OffsetRange) -> dict[str, Any]:
        size = rng.end - rng.start
        ordered = li.select.order_by(*self.x.order(li.keys, li.scope))
        got = self.conn.execute(ordered.offset(rng.start).limit(size + 1)).all()
        out: dict[str, Any] = {"rows": [li.row(r) for r in got[:size]]}
        last = len(got) <= size
        if self.want_count or last:
            exact = last and (got or rng.start == 0)
            out["count"] = rng.start + len(got) if exact else li.count()
        return out

    def _cursor_page(self, li: Listing, rng: CursorRange) -> dict[str, Any]:
        if rng.after is None and rng.before is None:
            page, has_next = self._fetch(li, None, "after", rng.limit)
            has_prev = False
        else:
            at = self.decode(li.keys, rng)
            way = "after" if rng.before is None else "before"
            page, more = self._fetch(li, at, way, rng.limit)
            behind = self._exists(li, at, "before" if way == "after" else "after")
            has_next, has_prev = (more, behind) if way == "after" else (behind, more)
        cursor: dict[str, str] = {}
        if page and has_next:
            cursor["next"] = self._encode(li, page[-1])
        if page and has_prev:
            cursor["prev"] = self._encode(li, page[0])
        out: dict[str, Any] = {"rows": [li.row(r) for r in page], "cursor": cursor}
        if self.want_count or not has_next:
            is_all = rng.after is None and rng.before is None and not has_next
            out["count"] = len(page) if is_all else li.count()
        return out

    def _fetch(
        self, li: Listing, at: list[object] | None, way: str, limit: int
    ) -> tuple[list[sa.Row[Any]], bool]:
        """The page next to the cursor in the output order, and True when there are more rows."""
        sel = li.select if at is None else li.select.where(self._seek(li, at, way))
        flip = way == "before"
        order = self.x.order(li.keys, li.scope, flip)
        got = self.conn.execute(sel.order_by(*order).limit(limit + 1)).all()
        page = list(got[:limit])
        return (page[::-1] if flip else page), len(got) > limit

    def _exists(self, li: Listing, at: list[object], way: str) -> bool:
        """True when there is a row at the cursor or past it."""
        cond = sa.or_(self._seek(li, at, way), self._same(li, at))
        return self.conn.execute(li.select.where(cond).limit(1)).first() is not None

    def _encode(self, li: Listing, row: sa.Row[Any]) -> str:
        values = zip(li.keys, li.tuple_(row), strict=True)
        return js_json([self.x.out(k.column, v) for k, v in values])

    def decode(self, keys: Sequence[Key], rng: CursorRange) -> list[object]:
        """Check each cursor value against the type of its sort column, and make it a bind value."""
        path, cursor = (
            ("range.after", rng.after) if rng.after is not None else ("range.before", rng.before)
        )
        bad = ProtocolValidationError([ProtocolIssue(path, "bad_cursor", "bad cursor")])
        try:
            raw = json.loads(cursor or "")
        except (ValueError, RecursionError):
            raise bad from None
        if not isinstance(raw, list) or len(raw) != len(keys):
            raise bad
        out = [self._decode_value(k, v) for k, v in zip(keys, raw, strict=True)]
        if any(b is None and v is not None for b, v in zip(out, raw, strict=True)):
            raise bad
        return out

    def _decode_value(self, k: Key, v: object) -> object:
        """The bind value, or None for null and for a bad value."""
        if v is None or not _FITS[self.x.types[k.column]](v):
            return None
        return self.x.cursor_value(k.column, v)

    def _same(self, li: Listing, at: Sequence[object]) -> Expr:
        """The rows with the first values of the cursor tuple."""
        return sa.and_(
            sa.true(),
            *(
                li.scope.c[k.column].is_(None)
                if v is None
                else self.x.ordered(k.column, li.scope) == v
                for k, v in zip(li.keys, at, strict=False)
            ),
        )

    def _seek(self, li: Listing, at: list[object], way: str) -> Expr:
        """Rows strictly after (or before) the cursor tuple in the output order. It names
        null handling for each key, so no branch is unknown."""
        steps = (self._step(li, k, at[i], way) for i, k in enumerate(li.keys))
        branches = [sa.and_(self._same(li, at[:i]), step) for i, step in enumerate(steps)]
        return sa.or_(sa.false(), *branches)

    def _step(self, li: Listing, k: Key, v: object, way: str) -> Expr:
        """The rows past the value of one key."""
        e = self.x.ordered(k.column, li.scope)
        nulls_this_way = (k.nulls == "last") == (way == "after")
        if v is None:
            # Non-null values are after a null when nulls are first.
            return sa.false() if nulls_this_way else e.is_not(None)
        ahead = (k.dir == "asc") == (way == "after")  # True: `>` is the way to go.
        cmp: Expr = e > v if ahead else e < v
        return sa.or_(e.is_(None), cmp) if nulls_this_way else cmp
