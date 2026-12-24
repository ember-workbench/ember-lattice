"""The Lattice protocol over SQLAlchemy 2 Core.

`RowsQuery(table_or_select, columns=allow_list)(request, connection)` gives a `RowsResponse` as a
JSON-ready dict. The semantics follow the reference evaluator (`packages/protocol/src/evaluate.ts`).

Every column name, op and aggregate function comes from the allow-list. Every value from the
client (filter values, group keys, search text, cursor values) is a bound parameter. Every SQL
label is a name that this module makes (`c0`, `a1`, `p2`), never a client string.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

import sqlalchemy as sa

from lattice_grid._sql.allow_list import check_columns, key_column, tree_column
from lattice_grid._sql.json_text import js_json
from lattice_grid._sql.run import Run, Source
from lattice_grid.protocol import ProtocolValidationError, parse_rows_request

__all__ = ["RowsQuery", "js_json"]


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
        check_columns(cols, self.source)
        self.columns: tuple[Mapping[str, Any], ...] = tuple(cols)
        self.key: str | None = key_column(cols, key)
        self.tree_column: Mapping[str, Any] | None = tree_column(cols, self.key)

    def __call__(self, request: object, connection: sa.Connection) -> dict[str, Any]:
        """Parse and run a request. Raises `ProtocolValidationError` when it is not valid."""
        parsed = parse_rows_request(request, self.columns)
        if parsed.value is None:
            raise ProtocolValidationError(parsed.errors)
        source = Source(self.source, self.columns, self.key, self.tree_column)
        return Run(source, parsed.value, connection).response()

    def respond(self, data: object, connection: sa.Connection) -> dict[str, Any]:
        """The HTTP body: the response, or `{"errors": [...]}` for an HTTP 400."""
        try:
            return self(data, connection)
        except ProtocolValidationError as e:
            return {"errors": [i.to_dict() for i in e.errors]}
