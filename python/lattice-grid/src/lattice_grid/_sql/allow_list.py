"""The check of the allow-list against the source."""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from typing import Any, TypeGuard

import sqlalchemy as sa

from lattice_grid.protocol import RESERVED_NAMES

_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
_TYPES = ("string", "number", "boolean", "date")

Column = Mapping[str, Any]


def _is_name(name: object) -> TypeGuard[str]:
    return isinstance(name, str) and bool(_NAME.fullmatch(name)) and name not in RESERVED_NAMES


def check_columns(cols: Sequence[Column], source: sa.FromClause) -> None:
    names = set()
    for c in cols:
        name = c.get("name")
        if not _is_name(name):
            raise ValueError(f"column name {name!r} is not an identifier")
        if name in names:
            raise ValueError(f"column {name!r} is in the allow-list two times")
        if c.get("type") not in _TYPES:
            raise ValueError(f"column {name!r} has an unknown type")
        if name not in source.c:
            raise ValueError(f"column {name!r} is not in the source")
        names.add(name)


def key_column(cols: Sequence[Column], key: str | None) -> str | None:
    """The name of the key column. `key` is the name that the app gave."""
    keys = [c["name"] for c in cols if c.get("key") is True]
    if len(keys) > 1:
        raise ValueError("only one column can be the key")
    if key is not None and not keys:
        raise ValueError(f"key column {key!r} is not in the allow-list")
    return keys[0] if keys else None


def tree_column(cols: Sequence[Column], key: str | None) -> Column | None:
    """The parent column or the path column of tree data."""
    tree = [c for c in cols if _is_tree(c)]
    key_type = next((c["type"] for c in cols if c["name"] == key), None)
    fits = [_tree_type_fits(c, key_type) for c in tree]
    if len(tree) > 1 or not all(fits):
        raise ValueError(
            "tree data needs one parent column of the key type, or one string path column"
        )
    return tree[0] if tree else None


def _is_tree(c: Column) -> bool:
    return c.get("parent") is True or c.get("path") is True


def _tree_type_fits(c: Column, key_type: str | None) -> bool:
    if c.get("parent") is True and c["type"] != key_type:
        return False
    return c.get("path") is not True or bool(c["type"] == "string")
