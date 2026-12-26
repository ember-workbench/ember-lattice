"""The parser of the filter tree."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from lattice_grid._reader import MISSING, Reader, as_scalar, one_of
from lattice_grid._types import FILTER_OPS, LIMITS, And, FilterNode, Leaf, Not, Or

_SCALAR_OPS = frozenset(
    {"eq", "ne", "lt", "lte", "gt", "gte", "contains", "startsWith", "endsWith"}
)
_TEXT_OPS = frozenset({"contains", "startsWith", "endsWith"})
_ORDER_OPS = frozenset({"lt", "lte", "gt", "gte", "between"})


def op_fits_type(op: str, type_: str) -> bool:
    if op in _TEXT_OPS:
        return type_ == "string"
    if op == "inRange":
        return type_ == "date"
    if op in _ORDER_OPS:
        return type_ != "boolean"
    return True


def _allows(col: Mapping[str, Any], op: str) -> bool:
    return op in (col.get("filter") or ()) and op_fits_type(op, str(col["type"]))


class FilterParser:
    """Reads one filter tree. It stops at the first limit that the tree exceeds."""

    def __init__(self, reader: Reader) -> None:
        self.reader = reader
        self.nodes = 0
        self.values = 0
        self.stopped = False

    def node(self, data: object, path: str, depth: int) -> FilterNode | None:
        if self.stopped or self._exceeds(path, depth):
            return None
        if not isinstance(data, dict):
            self.reader.err(path, "invalid", "must be an object")
            return None
        op = data.get("op", MISSING)
        if one_of(op, ("and", "or")):
            return self._join(data, op, path, depth)
        if one_of(op, ("not",)):
            self.reader.obj(data, path, ["op", "node"])
            r = self.node(data.get("node", MISSING), f"{path}.node", depth + 1)
            return None if r is None else Not(r)
        return self._leaf(data, path)

    def _stop(self, path: str, code: str, message: str) -> bool:
        self.reader.err(path, code, message)
        self.stopped = True
        return True

    def _exceeds(self, path: str, depth: int) -> bool:
        if depth > LIMITS.max_filter_depth:
            message = f"filter depth is at most {LIMITS.max_filter_depth}"
            return self._stop(path, "too_deep", message)
        self.nodes += 1
        if self.nodes > LIMITS.max_filter_nodes:
            message = f"at most {LIMITS.max_filter_nodes} filter nodes"
            return self._stop("filter", "too_long", message)
        return False

    def _join(self, data: dict[Any, Any], op: str, path: str, depth: int) -> FilterNode | None:
        self.reader.obj(data, path, ["op", "nodes"])
        nodes = self.reader.array(
            data.get("nodes", MISSING), f"{path}.nodes", LIMITS.max_list, min_=1
        )
        if nodes is None:
            return None
        out: list[FilterNode] = []
        for i, n in enumerate(nodes):
            if self.stopped:
                break
            r = self.node(n, f"{path}.nodes[{i}]", depth + 1)
            if r is not None:
                out.append(r)
        if len(out) != len(nodes):
            return None
        return And(tuple(out)) if op == "and" else Or(tuple(out))

    def _leaf(self, data: dict[Any, Any], path: str) -> Leaf | None:
        op = one_of(data.get("op", MISSING), FILTER_OPS)
        if op is None:
            self.reader.obj(data, path, ["column", "op", "value"])
            self.reader.err(f"{path}.op", "invalid", "unknown op")
            return None
        no_value = op in ("blank", "notBlank")
        self.reader.obj(data, path, ["column", "op"] if no_value else ["column", "op", "value"])
        col = self.reader.column(data.get("column", MISSING), f"{path}.column")
        if col is None:
            return None
        name = str(col["name"])
        if not _allows(col, op):
            message = f'op "{op}" is not allowed on "{name}"'
            self.reader.err(f"{path}.op", "op_not_allowed", message)
            return None
        if no_value:
            return Leaf(name, op)
        return self._with_value(Leaf(name, op), data.get("value", MISSING), str(col["type"]), path)

    def _with_value(self, leaf: Leaf, raw: object, type_: str, path: str) -> Leaf | None:
        path = f"{path}.value"
        if leaf.op in _SCALAR_OPS:
            v = self.reader.scalar(raw, type_, path)
            return None if v is MISSING else Leaf(leaf.column, leaf.op, as_scalar(v))
        bounds = (1, LIMITS.max_list) if leaf.op in ("in", "notIn") else (2, 2)
        items = self._list(raw, path, bounds)
        values = None if items is None else self.reader.scalars(items, type_, path)
        return None if values is None else Leaf(leaf.column, leaf.op, values)

    def _list(self, raw: object, path: str, bounds: tuple[int, int]) -> Sequence[Any] | None:
        """The values of `in` and `notIn`, or the two ends of a range."""
        items = self.reader.array(raw, path, bounds[1], bounds[0])
        if items is None:
            return None
        self.values += len(items)
        if self.values > LIMITS.max_filter_values:
            message = f"at most {LIMITS.max_filter_values} values in one filter"
            self._stop(path, "too_long", message)
            return None
        return items
