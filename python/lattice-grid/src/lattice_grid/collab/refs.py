"""Stored formula refs: a port of the parts of packages/formula/src/refs.ts, scan.ts and a1.ts
that the collab server needs (scan, print, to A1, shrink on delete).

The stored form names rows and columns by ID, for example ``{{s2!c1,r1:c3,r9}}``.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass, field, replace

_WORD = re.compile(r"[\w.$]", re.ASCII)
# A character before which no ref starts.
_IN_NAME = re.compile(r"[\w.$'\]}]", re.ASCII)
_ID = re.compile(r"[\w.-]+", re.ASCII)
_PART = r"(\$?)([\w.-]*),(\$?)([\w.-]*)"
_STORED = re.compile(r"\{\{(?:([\w.-]+)!)?" + _PART + "(?::" + _PART + r")?\}\}", re.ASCII)
_PLAIN_SHEET = re.compile(r"[A-Za-z_][\w.]*", re.ASCII)
_CELL_LIKE = re.compile(r"[A-Za-z]{1,3}\d+|R\d*C\d*", re.ASCII | re.IGNORECASE)
REF_ERROR = "#REF!"


@dataclass(frozen=True)
class IdPart:
    row_abs: bool = False
    col_abs: bool = False
    row: str | None = None
    col: str | None = None


@dataclass(frozen=True)
class IdRef:
    start: IdPart
    end: IdPart | None = None
    sheet: str | None = None


@dataclass(frozen=True)
class Token:
    text: str
    ref: IdRef | None = None


@dataclass
class SheetAxes:
    id: str
    name: str
    rows: list[str]
    cols: list[str]
    _row_index: dict[str, int] = field(init=False)
    _col_index: dict[str, int] = field(init=False)

    def __post_init__(self) -> None:
        self._row_index = {v: i for i, v in enumerate(self.rows)}
        self._col_index = {v: i for i, v in enumerate(self.cols)}

    def index(self, key: str, id_: str) -> int:
        """The index of a row (`key` "row") or column ID, or -1."""
        return (self._row_index if key == "row" else self._col_index).get(id_, -1)

    def ids(self, key: str) -> list[str]:
        return self.rows if key == "row" else self.cols


class RefContext:
    """The sheet axes at one moment. Make a new one after the axes change."""

    def __init__(self, sheets: Iterable[SheetAxes]) -> None:
        self.by_id = {s.id: s for s in sheets}


def _part(col_abs: str, col: str, row_abs: str, row: str) -> IdPart:
    return IdPart(row_abs=row_abs == "$", col_abs=col_abs == "$", row=row or None, col=col or None)


def _string_end(stored: str, i: int) -> int:
    """The index after the string literal that starts at `i`. `""` in a string is a quote."""
    n = len(stored)
    j = i + 1
    while j < n and not (stored[j] == '"' and stored[j + 1 : j + 2] != '"'):
        j += 2 if stored[j] == '"' else 1
    return j + 1


def _word_end(stored: str, i: int) -> int:
    """The index after the name at `i`, so that `ABCD1` or `Tax2` is never read in part."""
    j = i + 1
    if _WORD.match(stored[i]):
        while j < len(stored) and _WORD.match(stored[j]):
            j += 1
    return j


def _ref_at(stored: str, i: int) -> Token | None:
    """The ref that starts at `i`. A ref does not start in a name."""
    m = None if i > 0 and _IN_NAME.match(stored[i - 1]) else _STORED.match(stored, i)
    if m is None:
        return None
    g = [v or "" for v in m.groups()]
    end = _part(g[5], g[6], g[7], g[8]) if m.group(6) is not None else None
    return Token(m.group(0), IdRef(_part(g[1], g[2], g[3], g[4]), end, g[0] or None))


def _text_end(stored: str, i: int) -> int:
    """The index after the string, the name or the other character at `i`."""
    return _string_end(stored, i) if stored[i] == '"' else _word_end(stored, i)


def scan_stored(stored: str) -> list[Token]:
    """Splits a stored formula into text and ref tokens. Refs are never in a string literal."""
    tokens: list[Token] = []
    start = i = 0
    while i < len(stored):
        ref = None if stored[i] == '"' else _ref_at(stored, i)
        if ref is None:
            i = _text_end(stored, i)
            continue
        if start < i:
            tokens.append(Token(stored[start:i]))
        tokens.append(ref)
        start = i = i + len(ref.text)
    if start < len(stored):
        tokens.append(Token(stored[start:]))
    return tokens


def _check_id(id_: str) -> str:
    if not _ID.fullmatch(id_):
        raise ValueError(f'Lattice: the ID "{id_}" must match /^[\\w.-]+$/')
    return id_


def print_stored(ref: IdRef) -> str:
    def part(p: IdPart) -> str:
        col = "" if p.col is None else ("$" if p.col_abs else "") + _check_id(p.col)
        row = "" if p.row is None else ("$" if p.row_abs else "") + _check_id(p.row)
        return f"{col},{row}"

    sheet = "" if ref.sheet is None else f"{_check_id(ref.sheet)}!"
    end = f":{part(ref.end)}" if ref.end else ""
    return "{{" + sheet + part(ref.start) + end + "}}"


def has_range(stored: str) -> bool:
    return any(t.ref is not None and t.ref.end is not None for t in scan_stored(stored))


def column_label(index: int) -> str:
    label = ""
    n = index + 1
    while n > 0:
        label = chr(65 + (n - 1) % 26) + label
        n = (n - 1) // 26
    return label


def quote_sheet(name: str) -> str:
    if _PLAIN_SHEET.fullmatch(name) and not _CELL_LIKE.fullmatch(name):
        return name
    return "'" + name.replace("'", "''") + "'"


def _a1_axis(id_: str | None, is_abs: bool, label: str) -> str:
    """The text of a row or a column, or an empty text when the part has none."""
    return "" if id_ is None else ("$" if is_abs else "") + label


def _a1_part(p: IdPart, axes: SheetAxes) -> str | None:
    c = 0 if p.col is None else axes.index("col", p.col)
    r = 0 if p.row is None else axes.index("row", p.row)
    if c < 0 or r < 0:
        return None
    col = _a1_axis(p.col, p.col_abs, column_label(c))
    return col + _a1_axis(p.row, p.row_abs, str(r + 1))


def _a1_ref(ref: IdRef, sheet_id: str, ctx: RefContext) -> str:
    """The A1 text of a ref, or ``#REF!`` when its sheet, row or column is gone."""
    axes = ctx.by_id.get(ref.sheet or sheet_id)
    parts = [] if axes is None else [_a1_part(p, axes) for p in (ref.start, ref.end) if p]
    if axes is None or None in parts:
        return REF_ERROR
    sheet = "" if ref.sheet is None else f"{quote_sheet(axes.name)}!"
    # The end `{{c1,r1:,}}` has no text.
    return sheet + ":".join(p for p in (parts[0], *filter(None, parts[1:])) if p is not None)


def to_a1(stored: str, sheet_id: str, ctx: RefContext) -> str:
    """Converts a stored formula on `sheet_id` to A1 text. A lost ref prints as ``#REF!``."""
    return "".join(
        t.text if t.ref is None else _a1_ref(t.ref, sheet_id, ctx) for t in scan_stored(stored)
    )


@dataclass(frozen=True)
class _Deletion:
    """The rows and the columns that a delete removes from a sheet."""

    sheet: str
    rows: frozenset[str] = frozenset()
    cols: frozenset[str] = frozenset()


def _places(start: int, end: int) -> range:
    """The places from one end of a range to the other. A range can go from the bottom to the top.
    A range to an unknown ID (-1) has no places."""
    if end < 0:
        return range(0)
    return range(start, end + 1) if start <= end else range(start, end - 1, -1)


def _first_kept(ids: list[str], places: range, gone: frozenset[str]) -> str | None:
    """The first ID at the places that the delete keeps. A place can be out of the list."""
    return next((ids[i] for i in places if 0 <= i < len(ids) and ids[i] not in gone), None)


def _shrink_axis(ref: IdRef, key: str, gone: frozenset[str], axes: SheetAxes) -> IdRef:
    """Moves the deleted ends of a range inward on one axis. A range with no ID left stays."""
    end = ref.end
    a, b = _id(ref.start, key), _id(end, key) if end else None
    if end is None or a is None or b is None:
        return ref
    ids = axes.ids(key)
    lo, hi = axes.index(key, a), axes.index(key, b)
    first = _first_kept(ids, _places(lo, hi), gone) if a in gone else None
    last = _first_kept(ids, _places(hi, lo), gone) if b in gone else None
    return replace(ref, start=_with(ref.start, key, first), end=_with(end, key, last))


def _id(part: IdPart, key: str) -> str | None:
    return part.row if key == "row" else part.col


def _with(part: IdPart, key: str, id_: str | None) -> IdPart:
    """The part with a new ID on one axis. None is no change."""
    if id_ is None:
        return part
    return replace(part, row=id_) if key == "row" else replace(part, col=id_)


def _shrink_ref(ref: IdRef, deletion: _Deletion, ctx: RefContext) -> str:
    axes = ctx.by_id.get(deletion.sheet)
    if axes is not None:
        ref = _shrink_axis(ref, "row", deletion.rows, axes)
        ref = _shrink_axis(ref, "col", deletion.cols, axes)
    return print_stored(ref)


def shrink_deleted(
    stored: str,
    sheet_id: str,
    ctx: RefContext,
    sheet: str,
    rows: Iterable[str] = (),
    cols: Iterable[str] = (),
) -> str:
    """Moves each range end that a delete removes to the nearest row or column that stays in the
    range, as Excel does. Call it with the context from before the delete."""
    deletion = _Deletion(sheet, frozenset(rows), frozenset(cols))

    def text(t: Token) -> str:
        ref = t.ref
        if ref is None or ref.end is None or (ref.sheet or sheet_id) != sheet:
            return t.text
        return _shrink_ref(ref, deletion, ctx)

    return "".join(text(t) for t in scan_stored(stored))
