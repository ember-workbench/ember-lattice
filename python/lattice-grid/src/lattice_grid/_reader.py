"""The reads that each part of a request uses. A read that finds a fault adds an issue."""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from typing import Any

from lattice_grid._types import LIMITS, ProtocolIssue, Scalar
from lattice_grid._values import bad_string, json_number, parse_date, utf16_len

BAD_STRING = "must not contain U+0000 or a lone surrogate"
MISSING: Any = object()


def as_scalar(v: object) -> Scalar:
    assert isinstance(v, str | int | float | bool)
    return v


def one_of(value: object, words: Sequence[str]) -> str | None:
    """The value when it is one of the words. A value of a different type is not one."""
    return value if isinstance(value, str) and value in words else None


def _is_date(v: object) -> bool:
    return isinstance(v, str) and parse_date(v) is not None


#: For each column type, the test of a value that is not a number.
_FITS: Mapping[str, Callable[[object], bool]] = {
    "string": lambda v: isinstance(v, str),
    "boolean": lambda v: isinstance(v, bool),
    "date": _is_date,
}


def _typed(data: object, type_: str) -> object:
    """The value as the column type holds it, or `MISSING`."""
    if type_ == "number":
        n = json_number(data)
        return MISSING if n is None else n
    fits = _FITS.get(type_)
    return data if fits is not None and fits(data) else MISSING


class Reader:
    def __init__(self, columns: Sequence[Mapping[str, Any]]) -> None:
        self.columns = {str(c["name"]): c for c in columns}
        self.issues: list[ProtocolIssue] = []

    def err(self, path: str, code: str, message: str) -> None:
        if len(self.issues) < LIMITS.max_errors:
            self.issues.append(ProtocolIssue(path, code, message))

    def obj(self, data: object, path: str, keys: Sequence[str]) -> dict[Any, Any] | None:
        if not isinstance(data, dict):
            self.err(path, "invalid", "must be an object")
            return None
        for k in data:
            if k not in keys:
                self.err(f"{path}.{k}" if path else str(k), "unknown_key", f'unknown key "{k}"')
        return data

    def array(self, data: object, path: str, max_: int, min_: int = 0) -> list[Any] | None:
        if not isinstance(data, list):
            self.err(path, "invalid", "must be an array")
            return None
        if len(data) > max_:
            self.err(path, "too_long", f"at most {max_} items")
            return None
        if len(data) < min_:
            self.err(path, "invalid", f"at least {min_} items")
            return None
        return data

    def string(self, data: object, path: str, max_: int) -> str | None:
        if not isinstance(data, str):
            self.err(path, "invalid", "must be a string")
            return None
        if len(data) > max_ or utf16_len(data) > max_:
            self.err(path, "too_long", f"at most {max_} characters")
            return None
        if bad_string(data):
            self.err(path, "bad_string", BAD_STRING)
            return None
        return data

    def column(self, data: object, path: str) -> Mapping[str, Any] | None:
        name = self.string(data, path, LIMITS.max_string)
        if name is None:
            return None
        col = self.columns.get(name)
        if col is None:
            self.err(path, "unknown_column", f'unknown column "{name}"')
        return col

    def scalar(self, data: object, type_: str, path: str) -> object:
        """A value of the column type, else `MISSING`."""
        value = _typed(data, type_)
        if value is MISSING:
            self.err(path, "invalid", f"must be a {type_}")
            return MISSING
        if isinstance(value, str) and self.string(value, path, LIMITS.max_string) is None:
            return MISSING
        return value

    def scalars(self, items: Sequence[object], type_: str, path: str) -> tuple[Scalar, ...] | None:
        """All the values of a list, or None when one has a fault."""
        values = [self.scalar(v, type_, f"{path}[{i}]") for i, v in enumerate(items)]
        if any(v is MISSING for v in values):
            return None
        return tuple(as_scalar(v) for v in values)
