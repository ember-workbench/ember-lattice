"""The Lattice protocol, version 1: types, limits and the parser.

A port of `packages/protocol/src/{types,limits,parse}.ts`. The parser is the trust boundary of
every server. It has the same errors, paths, messages and limits as the TypeScript parser.
"""

from lattice_grid._filter import (
    op_fits_type,
)
from lattice_grid._parser import (
    RESERVED_NAMES,
    aggregate_fits_type,
    parse_rows_request,
)
from lattice_grid._types import (
    AGGREGATE_FNS,
    FILTER_OPS,
    GROUP_COUNT_KEY,
    LIMITS,
    PROTOCOL_VERSION,
    TREE_PATH_SEPARATOR,
    Aggregate,
    And,
    ColumnType,
    CursorRange,
    FilterNode,
    Group,
    GroupKey,
    Leaf,
    Limits,
    Not,
    OffsetRange,
    Or,
    ParseResult,
    Pivot,
    ProtocolIssue,
    ProtocolValidationError,
    RowsRequest,
    Scalar,
    SortItem,
    Tree,
    aggregate_key,
)
from lattice_grid._values import (
    bad_string,
    json_number,
    parse_date,
    utf16_len,
)

__all__ = [
    "AGGREGATE_FNS",
    "FILTER_OPS",
    "GROUP_COUNT_KEY",
    "LIMITS",
    "PROTOCOL_VERSION",
    "RESERVED_NAMES",
    "TREE_PATH_SEPARATOR",
    "Aggregate",
    "And",
    "ColumnType",
    "CursorRange",
    "FilterNode",
    "Group",
    "GroupKey",
    "Leaf",
    "Limits",
    "Not",
    "OffsetRange",
    "Or",
    "ParseResult",
    "Pivot",
    "ProtocolIssue",
    "ProtocolValidationError",
    "RowsRequest",
    "Scalar",
    "SortItem",
    "Tree",
    "aggregate_fits_type",
    "aggregate_key",
    "bad_string",
    "json_number",
    "op_fits_type",
    "parse_date",
    "parse_rows_request",
    "utf16_len",
]
