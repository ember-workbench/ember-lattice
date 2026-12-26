"""The rows in the scope of a request, and the aggregates over them."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

import sqlalchemy as sa

from lattice_grid._sql.exprs import Expr, Exprs, Key, json_value
from lattice_grid.protocol import TREE_PATH_SEPARATOR, Aggregate, RowsRequest

#: An aggregate and the columns of its partition.
Part = tuple[Aggregate, tuple[str, ...]]


class Scope:
    def __init__(
        self,
        exprs: Exprs,
        req: RowsRequest,
        columns: Sequence[Mapping[str, Any]],
        leaf_keys: Sequence[Key],
    ) -> None:
        self.x, self.req, self.columns, self.leaf_keys = exprs, req, columns, leaf_keys
        # The label of the window column of each first/last.
        self.windows: dict[tuple[str, str, tuple[str, ...]], str] = {}

    def where(self, src: sa.FromClause) -> list[Expr]:
        req, out = self.req, []
        if req.filter is not None:
            out.append(self.x.filter(req.filter, src))
        if req.search:
            out.append(self._search(req.search, src))
        for name, k in zip(req.group.by, req.group.keys, strict=False):
            out.append(self.x.equal(name, k, src))
        return out

    def _search(self, text: str, src: sa.FromClause) -> Expr:
        names = [
            str(c["name"])
            for c in self.columns
            if c.get("search") is True and c["type"] == "string"
        ]
        hits = [self.x.col(n, src).icontains(text, autoescape=True) for n in names]
        return sa.or_(*hits) if hits else sa.false()

    def rows(self, parts: Sequence[Part], level: Sequence[Expr]) -> sa.Subquery:
        """The rows in the scope, with a window column for each first/last. `level` has the
        conditions of the tree level."""
        src = self.x.source
        cols: list[Any] = [self.x.col(str(c["name"]), src) for c in self.columns]
        for a, part in parts:
            ident = (a.fn, a.column, part)
            if a.fn not in ("first", "last") or ident in self.windows:
                continue
            self.windows[ident] = f"w{len(self.windows)}"
            cols.append(self._window(a, part).label(self.windows[ident]))
        return sa.select(*cols).select_from(src).where(*self.where(src), *level).subquery("scope")

    def _window(self, a: Aggregate, part: tuple[str, ...]) -> Expr:
        src = self.x.source
        fn = sa.func.first_value if a.fn == "first" else sa.func.last_value
        window: Expr = fn(self.x.col(a.column, src)).over(
            partition_by=[self.x.col(p, src) for p in part] or None,
            order_by=self.x.order(self.leaf_keys, src),
            rows=(None, None),
        )
        return window

    def aggregate(self, part: Part, sq: sa.Subquery, cond: Expr | None = None) -> Expr:
        """An aggregate over the rows of its partition, or over the ones that pass `cond`."""
        a, _ = part
        fn = getattr(sa.func, self._function(a))
        arg = self._argument(part, sq)
        if cond is None:
            result: Expr = fn(arg)
        elif self.x.dialect == "postgresql":
            result = fn(arg).filter(cond)
        else:
            result = fn(sa.case((cond, arg)))
        return result

    def _argument(self, part: Part, sq: sa.Subquery) -> Expr:
        a, by = part
        if a.fn in ("first", "last"):
            window: Expr = sq.c[self.windows[(a.fn, a.column, by)]]
            return window
        return self.x.ordered(a.column, sq) if a.fn in ("min", "max") else self.x.col(a.column, sq)

    def _function(self, a: Aggregate) -> str:
        # One value of first/last in each partition: `max` picks it.
        name = "max" if a.fn in ("first", "last") else a.fn
        if self.x.types[a.column] == "boolean" and self.x.dialect == "postgresql":
            # Postgres has no max(boolean).
            return {"min": "bool_and", "max": "bool_or"}.get(name, name)
        return name

    def out(self, a: Aggregate, v: object) -> object:
        """The value of an aggregate as a JSON value."""
        return (
            self.x.out(a.column, v)
            if a.fn not in ("count", "sum", "avg")
            else json_value("number", v)
        )


class TreeLevel:
    """Tree data (ADR 0022). Each inner query reads an alias of the source, so it keeps the
    conditions of a SELECT source and does not correlate to the outer row by mistake."""

    def __init__(self, scope: Scope, column: Mapping[str, Any], key: str) -> None:
        tree = scope.req.tree
        assert tree is not None
        self.scope, self.x, self.key, self.keys = scope, scope.x, key, tree.keys
        self.name, self.is_path = str(column["name"]), column.get("path") is True

    def conditions(self) -> list[Expr]:
        """The rows of the tree level. With a parent column, each key must also be a row of the
        source whose parent is the key before it: one flat EXISTS for each key. The filter does
        not apply to the ancestors."""
        src, keys = self.x.source, self.keys
        if self.is_path:
            return [self.x.equal(self.name, TREE_PATH_SEPARATOR.join(map(str, keys)), src)]
        chain: list[Expr] = []
        for parent, k in zip((None, *keys), keys, strict=False):
            inner = src.alias("lattice_chain")
            cond = sa.and_(self.x.equal(self.key, k, inner), self.x.equal(self.name, parent, inner))
            chain.append(sa.exists(sa.select(1).select_from(inner).where(cond)))
        return [*chain, self.x.equal(self.name, keys[-1] if keys else None, src)]

    def count(self, sq: sa.Subquery) -> Expr:
        """The number of direct children of the outer row that match the filter and the search."""
        child = self.x.source.alias("lattice_child")
        parent: Expr = sq.c[self.key]
        if self.is_path:
            prefix = "".join(f"{k}{TREE_PATH_SEPARATOR}" for k in self.keys)
            # `+` on strings is `||`, or `concat()` on MySQL.
            parent = sa.literal(prefix, sa.String) + sa.cast(parent, sa.String)
        link = child.c[self.name] == parent
        sel = sa.select(sa.func.count()).select_from(child).where(link, *self.scope.where(child))
        return sel.scalar_subquery()
