"""One request against one connection."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

import sqlalchemy as sa

from lattice_grid._sql.exprs import Expr, Exprs, Key
from lattice_grid._sql.json_text import js_json
from lattice_grid._sql.page import Listing, Pager
from lattice_grid._sql.scope import Part, Scope, TreeLevel
from lattice_grid.protocol import (
    GROUP_COUNT_KEY,
    LIMITS,
    Aggregate,
    OffsetRange,
    Pivot,
    ProtocolIssue,
    ProtocolValidationError,
    RowsRequest,
)


@dataclass(frozen=True)
class Source:
    """What a `RowsQuery` holds."""

    table: sa.FromClause
    columns: Sequence[Mapping[str, Any]]
    key: str | None
    tree_column: Mapping[str, Any] | None


@dataclass
class PivotCells:
    """The pivot columns of a response, and one aggregate for each."""

    columns: list[dict[str, Any]] = field(default_factory=list)
    cells: list[tuple[str, Aggregate, Expr]] = field(default_factory=list)


@dataclass(frozen=True)
class Parts:
    """The aggregates of a request, each with the columns of its partition."""

    totals: list[Part]
    aggs: list[Part]
    pivot: list[Part]


def _parts(req: RowsRequest, group: tuple[str, ...]) -> Parts:
    """`group` has the column of the group level, or nothing for leaf rows."""
    return Parts(
        totals=[(a, ()) for a in req.aggregate],
        aggs=[(a, group) for a in req.aggregate],
        pivot=[(a, group + req.pivot.by) for a in req.pivot.values] if req.pivot else [],
    )


class Run:
    def __init__(self, source: Source, req: RowsRequest, conn: sa.Connection) -> None:
        self.source, self.req, self.conn = source, req, conn
        self.x = Exprs(source.table, source.columns, conn.dialect.name)
        sort = [Key(s.column, s.dir, s.nulls or "last") for s in req.sort]
        self.leaf_keys = sort + ([Key(source.key, "asc", "last")] if source.key else [])
        self.scope = Scope(self.x, req, source.columns, self.leaf_keys)
        self.pager = Pager(self.x, conn, req.count is True)
        self.tree: TreeLevel | None = None
        if req.tree is not None:
            assert source.tree_column is not None and source.key is not None  # The parser did it.
            self.tree = TreeLevel(self.scope, source.tree_column, source.key)

    def response(self) -> dict[str, Any]:
        req = self.req
        level = req.group.by[len(req.group.keys) :][:1]
        parts = _parts(req, level)
        conditions = self.tree.conditions() if self.tree else []
        sq = self.scope.rows([*parts.totals, *parts.aggs, *parts.pivot], conditions)

        pivot = self.pivot(sq, req.pivot, parts.pivot) if req.pivot else None
        body = self.body(sq, level, parts, pivot)
        out = {"rows": body.pop("rows"), **body}
        if pivot:
            out["pivotColumns"] = pivot.columns
        if parts.totals:
            out["total"] = self.total(sq, parts.totals)
        return out

    def body(
        self, sq: sa.Subquery, level: tuple[str, ...], parts: Parts, pivot: PivotCells | None
    ) -> dict[str, Any]:
        """Group rows for a group level, else one pivot row, else leaf rows."""
        if level:
            return self.groups(sq, level[0], parts.aggs, pivot or PivotCells())
        return self.pivot_row(sq, parts.aggs, pivot) if pivot else self.leaves(sq)

    def total(self, sq: sa.Subquery, totals: list[Part]) -> dict[str, Any]:
        cols = [self.scope.aggregate(p, sq).label(f"a{i}") for i, p in enumerate(totals)]
        row = self.conn.execute(sa.select(*cols).select_from(sq)).one()
        return {a.key: self.scope.out(a, row[i]) for i, (a, _) in enumerate(totals)}

    def pivot(self, sq: sa.Subquery, pivot: Pivot, values: list[Part]) -> PivotCells:
        out = PivotCells()
        for combo in self.pivot_keys(sq, pivot.by):
            keys = [self.x.out(c, v) for c, v in zip(pivot.by, combo, strict=True)]
            cond = sa.and_(
                *(
                    sq.c[c].is_(None) if v is None else sq.c[c] == v
                    for c, v in zip(pivot.by, combo, strict=True)
                )
            )
            for part in values:
                a = part[0]
                name = js_json([*keys, a.key])
                out.columns.append({"field": name, "keys": keys, "value": a.key})
                out.cells.append((name, a, self.scope.aggregate(part, sq, cond)))
        return out

    def pivot_keys(self, sq: sa.Subquery, names: tuple[str, ...]) -> Sequence[sa.Row[Any]]:
        by = [sq.c[c] for c in names]
        # Count the distinct pivot values first: they come from the data, not from the request.
        width = self.conn.execute(
            sa.select(sa.func.count()).select_from(sa.select(*by).group_by(*by).subquery("pv"))
        ).scalar_one()
        if width > LIMITS.max_pivot_values:
            message = f"{width} distinct pivot values; at most {LIMITS.max_pivot_values}"
            raise ProtocolValidationError([ProtocolIssue("pivot", "pivot_too_wide", message)])
        order = self.x.order([Key(c, "asc", "last") for c in names], sq)
        return self.conn.execute(sa.select(*by).group_by(*by).order_by(*order)).all()

    def groups(
        self, sq: sa.Subquery, col: str, aggs: list[Part], pivot: PivotCells
    ) -> dict[str, Any]:
        sort = (k for k in self.leaf_keys if k.column == col)
        sel = (
            sa.select(
                sq.c[col].label("k"),
                *(self.scope.aggregate(p, sq).label(f"a{i}") for i, p in enumerate(aggs)),
                sa.func.count().label("n"),
                *(e.label(f"p{i}") for i, (_, _, e) in enumerate(pivot.cells)),
            )
            .select_from(sq)
            .group_by(sq.c[col])
        )

        def row(r: sa.Row[Any]) -> dict[str, Any]:
            return {col: self.x.out(col, r[0]), **self.summary(r[1:], aggs, pivot)}

        def count() -> int:
            return self.count_of(sa.select(sq.c[col]).group_by(sq.c[col]).subquery("g"))

        listing = Listing(
            sel, sq, [next(sort, Key(col, "asc", "last"))], lambda r: [r[0]], row, count
        )
        return self.pager.page(listing, self.req.range)

    def summary(self, values: Sequence[Any], aggs: list[Part], pivot: PivotCells) -> dict[str, Any]:
        """The aggregates, the count and the pivot values of one row, in the order of the SELECT."""
        n = len(aggs)
        out = {a.key: self.scope.out(a, v) for (a, _), v in zip(aggs, values, strict=False)}
        out[GROUP_COUNT_KEY] = values[n]
        for (name, a, _), v in zip(pivot.cells, values[n + 1 :], strict=True):
            out[name] = self.scope.out(a, v)
        return out

    def count_of(self, sq: sa.Subquery) -> int:
        return int(self.conn.execute(sa.select(sa.func.count()).select_from(sq)).scalar_one())

    def pivot_row(self, sq: sa.Subquery, aggs: list[Part], pivot: PivotCells) -> dict[str, Any]:
        cols = [self.scope.aggregate(p, sq) for p in aggs]
        cells = (e for _, _, e in pivot.cells)
        r = self.conn.execute(sa.select(*cols, sa.func.count(), *cells).select_from(sq)).one()
        out, last = self.single_page(self.summary(r, aggs, pivot))
        if self.req.count is True or last:
            out["count"] = 1
        return out

    def single_page(self, row: dict[str, Any]) -> tuple[dict[str, Any], bool]:
        """The page of one row with an empty sort tuple: any cursor is at (or past) it. True when
        the page is the last one."""
        rng = self.req.range
        if isinstance(rng, OffsetRange):
            return {"rows": [row][rng.start : rng.end]}, rng.end >= 1
        if rng.after is None and rng.before is None:
            return {"rows": [row], "cursor": {}}, True
        self.pager.decode([], rng)
        return {"rows": [], "cursor": {}}, rng.before is None

    def leaves(self, sq: sa.Subquery) -> dict[str, Any]:
        names, keys = self.names(), self.leaf_keys
        tree = [self.tree.count(sq).label("n")] if self.tree else []
        sel = sa.select(
            *(sq.c[n].label(f"c{i}") for i, n in enumerate(names)),
            *(sq.c[k.column].label(f"s{i}") for i, k in enumerate(keys)),
            *tree,
        ).select_from(sq)

        def row(r: sa.Row[Any]) -> dict[str, Any]:
            out = {n: self.x.out(n, r[i]) for i, n in enumerate(names)}
            if self.tree:
                out[GROUP_COUNT_KEY] = int(r[-1])
            return out

        def tuple_(r: sa.Row[Any]) -> list[Any]:
            return list(r[len(names) : len(names) + len(keys)])

        listing = Listing(sel, sq, keys, tuple_, row, lambda: self.count_of(sq))
        return self.pager.page(listing, self.req.range)

    def names(self) -> list[str]:
        """The columns of a leaf row. The key column is always one of them."""
        if self.req.columns is None:
            return [str(c["name"]) for c in self.source.columns]
        key = [self.source.key] if self.source.key else []
        return list(dict.fromkeys([*key, *self.req.columns]))
