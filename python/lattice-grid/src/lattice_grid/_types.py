"""The types and the limits of the Lattice protocol: a port of types.ts and limits.ts."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Literal

PROTOCOL_VERSION = 1
GROUP_COUNT_KEY = "$count"
#: The separator of the keys in a `path` column. A string key cannot contain it.
TREE_PATH_SEPARATOR = "/"

FILTER_OPS = (
    "eq",
    "ne",
    "lt",
    "lte",
    "gt",
    "gte",
    "in",
    "notIn",
    "contains",
    "startsWith",
    "endsWith",
    "blank",
    "notBlank",
    "between",
    "inRange",
)
AGGREGATE_FNS = ("sum", "avg", "min", "max", "count", "first", "last")

Scalar = str | int | float | bool
GroupKey = Scalar | None
ColumnType = Literal["string", "number", "boolean", "date"]


@dataclass(frozen=True)
class Limits:
    """Hard limits on a request. The same values as `LIMITS` in limits.ts."""

    max_filter_depth: int = 16
    max_filter_nodes: int = 256
    max_filter_values: int = 1000
    max_list: int = 1000
    max_sort: int = 16
    max_group_by: int = 16
    max_tree_depth: int = 16
    max_page: int = 10_000
    max_string: int = 1024
    max_search: int = 256
    max_cursor: int = 4096
    #: Distinct `pivot.by` value tuples in the scope. The server counts them at run time.
    max_pivot_values: int = 200
    max_errors: int = 50


LIMITS = Limits()


@dataclass(frozen=True)
class OffsetRange:
    start: int
    end: int


@dataclass(frozen=True)
class CursorRange:
    limit: int
    after: str | None = None
    before: str | None = None


@dataclass(frozen=True)
class SortItem:
    column: str
    dir: Literal["asc", "desc"]
    nulls: Literal["first", "last"] | None = None


@dataclass(frozen=True)
class Leaf:
    column: str
    op: str
    #: A scalar, a tuple of scalars (`in`, `notIn`, `between`, `inRange`), or None (`blank`).
    value: Scalar | tuple[Scalar, ...] | None = None


@dataclass(frozen=True)
class And:
    nodes: tuple[FilterNode, ...]


@dataclass(frozen=True)
class Or:
    nodes: tuple[FilterNode, ...]


@dataclass(frozen=True)
class Not:
    node: FilterNode


FilterNode = Leaf | And | Or | Not


@dataclass(frozen=True)
class Aggregate:
    column: str
    fn: str
    as_: str | None = None

    @property
    def key(self) -> str:
        """The output key: `as`, else `fn(column)`."""
        return aggregate_key(self)


@dataclass(frozen=True)
class Group:
    by: tuple[str, ...]
    keys: tuple[GroupKey, ...]


@dataclass(frozen=True)
class Pivot:
    by: tuple[str, ...]
    values: tuple[Aggregate, ...]


@dataclass(frozen=True)
class Tree:
    """One level of tree data: the path of row keys from a root to the parent row."""

    keys: tuple[Scalar, ...]


@dataclass(frozen=True)
class RowsRequest:
    range: OffsetRange | CursorRange
    sort: tuple[SortItem, ...]
    filter: FilterNode | None
    group: Group
    aggregate: tuple[Aggregate, ...]
    search: str | None = None
    pivot: Pivot | None = None
    columns: tuple[str, ...] | None = None
    count: bool | None = None
    tree: Tree | None = None
    v: int = 1


@dataclass(frozen=True)
class ProtocolIssue:
    path: str
    code: str
    message: str

    def to_dict(self) -> dict[str, str]:
        return {"path": self.path, "code": self.code, "message": self.message}


@dataclass(frozen=True)
class ParseResult:
    value: RowsRequest | None
    errors: tuple[ProtocolIssue, ...] = field(default=())

    @property
    def ok(self) -> bool:
        return self.value is not None


class ProtocolValidationError(Exception):
    """A request failed the parser, or a cursor is bad."""

    def __init__(self, errors: Sequence[ProtocolIssue]) -> None:
        self.errors = tuple(errors)
        super().__init__("; ".join(f"{e.path}: {e.code}: {e.message}" for e in self.errors))


def aggregate_key(a: Aggregate) -> str:
    return a.as_ if a.as_ is not None else f"{a.fn}({a.column})"
