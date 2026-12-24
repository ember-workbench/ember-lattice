"""The server copy of the sheet model: a port of packages/server/src/collab/model.ts.

It keeps tombstones: the full row and column order with the deleted IDs, so a late op can find
where a deleted row was. A cell is a dict. A key that is not in the dict is "undefined" in the
TypeScript model; a key with ``None`` is a JSON null and is kept.
"""

from __future__ import annotations

import copy
import json
import math
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from typing import Any

from lattice_grid.collab.refs import RefContext, SheetAxes, shrink_deleted
from lattice_grid.collab.wire import Json

# A change value that removes the key (`undefined` in the TypeScript model).
_UNSET: Any = object()

Cell = dict[str, Any]

# The limits of a column width and a row height in px: `SIZE_LIMITS` of `@ember-lattice/sheet`.
# Keep them in step with the TypeScript and Ruby servers.
SIZE_LIMITS = {"col": (20, 2000), "row": (16, 400)}


def fit_size(axis: str, size: float) -> int:
    """Clamps and rounds a size as JS `Math.round` does: a half goes up, not to the even int."""
    lo, hi = SIZE_LIMITS[axis]
    return math.floor(min(hi, max(lo, size)) + 0.5)


def _fit_sizes(axis: str, sizes: Json, live: Axis) -> Json | None:
    """The sizes for live IDs only, clamped and rounded; None when no live ID is left."""
    out = {
        id_: None if size is None else fit_size(axis, size)
        for id_, size in sizes.items()
        if live.has(id_)
    }
    return out or None


def _apply_sizes(old: dict[str, int], sizes: Json) -> None:
    """A number sets the size, None removes it."""
    for id_, size in sizes.items():
        if size is None:
            old.pop(id_, None)
        else:
            old[id_] = size


class Axis:
    """One axis: the live order, and the full order with the deleted IDs in their old places."""

    def __init__(self, live: list[str], all_ids: list[str] | None = None) -> None:
        self.live = list(live)
        self.all = list(live if all_ids is None else all_ids)
        self._known = set(self.all)
        alive = set(live)
        self.dead = {id_ for id_ in self.all if id_ not in alive}

    def has(self, id_: str) -> bool:
        return id_ in self._known and id_ not in self.dead

    def known(self, id_: str) -> bool:
        return id_ in self._known

    def next_live(self, id_: str) -> str | None:
        """The first live ID at or after `id_` in the full order, or None for the end."""
        for other in self.all[self.all.index(id_) :]:
            if other not in self.dead:
                return other
        return None

    def insert(self, ids: list[str], before: str | None) -> None:
        for lst in (self.live, self.all):
            at = len(lst) if before is None else lst.index(before)
            lst[at:at] = ids
        self._known.update(ids)

    def remove(self, ids: set[str]) -> None:
        self.live = [id_ for id_ in self.live if id_ not in ids]
        self.dead |= ids


@dataclass
class ModelSheet:
    id: str
    name: str
    rows: Axis
    cols: Axis
    cells: dict[str, dict[str, Cell]] = field(default_factory=dict)
    merges: list[Json] = field(default_factory=list)
    frozen: Json = field(default_factory=lambda: {"rows": 0, "cols": 0})
    col_sizes: dict[str, int] = field(default_factory=dict)
    row_sizes: dict[str, int] = field(default_factory=dict)

    def axis(self, key: str) -> Axis:
        return self.rows if key == "row" else self.cols

    def sizes(self, key: str) -> dict[str, int]:
        return self.row_sizes if key == "row" else self.col_sizes

    def has_cell(self, row: str, col: str) -> bool:
        return self.rows.has(row) and self.cols.has(col)

    def get(self, row: str, col: str) -> Cell | None:
        return self.cells.get(row, {}).get(col)

    def put(self, row: str, col: str, cell: Cell) -> None:
        """Replaces a cell. An empty one clears it."""
        if cell:
            self.cells.setdefault(row, {})[col] = cell
        elif row in self.cells:
            self.cells[row].pop(col, None)

    def update(self, row: str, col: str, change: Cell) -> None:
        cell = {**(self.get(row, col) or {}), **change}
        self.put(row, col, {k: v for k, v in cell.items() if v is not _UNSET})

    def cells_of(self, area: Json) -> Iterator[tuple[str, str]]:
        """The cells of an area, row by row. None when an end is not live."""
        rows, cols = self.rows.live, self.cols.live
        try:
            r0, r1 = rows.index(area["start"]["row"]), rows.index(area["end"]["row"])
            c0, c1 = cols.index(area["start"]["col"]), cols.index(area["end"]["col"])
        except ValueError:
            return
        for row in rows[r0 : r1 + 1]:
            for col in cols[c0 : c1 + 1]:
                yield row, col


def _load_cell(c: Json, styles: Json) -> Cell:
    cell = {k: v for k, v in c.items() if k not in ("row", "col", "style")}
    # As `Workbook.load`: a plain value is its own computed value.
    if not cell.get("formula") and "computed" not in cell and "value" in cell:
        cell["computed"] = cell["value"]
    style = c.get("style")
    if style is not None and styles.get(style):
        cell["style"] = styles[style]
    return cell


def _load_frozen(frozen: Json) -> Json:
    return {k: frozen.get(k, 0) for k in ("rows", "cols")}


def _load_sheet(s: Json, axes: Json, styles: Json) -> ModelSheet:
    """A sheet of a doc. `axes` has the full order, with the deleted IDs."""
    sheet = ModelSheet(
        id=s["id"],
        name=s["name"],
        rows=Axis(s["rows"], axes.get("rows")),
        cols=Axis(s["cols"], axes.get("cols")),
        merges=copy.deepcopy(s.get("merges") or []),
        frozen=_load_frozen(s.get("frozen") or {}),
    )
    _apply_sizes(sheet.col_sizes, _fit_sizes("col", s.get("colSizes") or {}, sheet.cols) or {})
    _apply_sizes(sheet.row_sizes, _fit_sizes("row", s.get("rowSizes") or {}, sheet.rows) or {})
    for c in s["cells"]:
        sheet.put(c["row"], c["col"], _load_cell(c, styles))
    return sheet


def _key_of(op: Json) -> str:
    """The axis of an op on rows or columns."""
    return "row" if op["type"].endswith("Rows") else "col"


def _live_ends(axis: Axis, start: str, end: str) -> tuple[str, str] | None:
    """The ends of a range with the dead ones moved inward; None when no live ID is left."""
    if not (axis.known(start) and axis.known(end)):
        return None
    ids = axis.all[axis.all.index(start) : axis.all.index(end) + 1]
    live = [id_ for id_ in ids if id_ not in axis.dead]
    if not live:
        return None
    return live[0] if start in axis.dead else start, live[-1] if end in axis.dead else end


def _drop(items: dict[str, Any], gone: set[str]) -> None:
    for id_ in gone:
        items.pop(id_, None)


def _has_input(cell: Json) -> bool:
    return "value" in cell or "formula" in cell


def _engine_cell(cell: Json) -> Json:
    return {k: cell[k] for k in ("row", "col", "value", "formula") if k in cell}


def _unique(ids: list[str]) -> bool:
    return len(set(ids)) == len(ids)


def _shrink_area(area: Json, key: str, live: list[str], gone: set[str]) -> Json | None:
    """Moves the ends of an area off the deleted IDs; None when no ID is left."""
    lo, hi = live.index(area["start"][key]), live.index(area["end"][key])
    keep = [id_ for id_ in live[lo : hi + 1] if id_ not in gone]
    if not keep:
        return None
    return {"start": {**area["start"], key: keep[0]}, "end": {**area["end"], key: keep[-1]}}


class _Styles:
    """The styles of a doc. Equal styles get the same ID."""

    def __init__(self) -> None:
        self.by_id: Json = {}
        self._ids: dict[str, str] = {}

    def id_of(self, style: Json) -> str:
        k = json.dumps(style, separators=(",", ":"))
        sid = self._ids.get(k)
        if sid is None:
            sid = self._ids[k] = f"st{len(self._ids) + 1}"
            self.by_id[sid] = style
        return sid


def _cell_json(row: str, col: str, cell: Cell, styles: _Styles) -> Json:
    out: Json = {"row": row, "col": col}
    out.update({k: v for k, v in cell.items() if k != "style"})
    if cell.get("style"):
        out["style"] = styles.id_of(cell["style"])
    return out


def _sheet_json(s: ModelSheet, styles: _Styles) -> Json:
    sheet: Json = {
        "id": s.id,
        "name": s.name,
        "rows": list(s.rows.live),
        "cols": list(s.cols.live),
        "cells": [
            _cell_json(row, col, cell, styles)
            for row, row_cells in s.cells.items()
            for col, cell in row_cells.items()
        ],
        "merges": copy.deepcopy(s.merges),
    }
    # Only when set, so a doc without panes keeps the form of wire version 1.
    optional = {"colSizes": s.col_sizes, "rowSizes": s.row_sizes}
    if any(s.frozen.values()):
        sheet["frozen"] = dict(s.frozen)
    sheet.update({k: dict(sizes) for k, sizes in optional.items() if sizes})
    return sheet


def _same_area(a: Json, b: Json) -> bool:
    return bool(a["start"] == b["start"] and a["end"] == b["end"])


def _key(sheet: str, row: str, col: str) -> str:
    return f"{sheet} {row} {col}"


class DocModel:
    def __init__(self, doc: Json, axes: Json | None = None) -> None:
        axes = axes or {}
        styles: Json = doc.get("styles") or {}
        self.sheets: list[ModelSheet] = []
        self.names: dict[str, str] = {}
        self._removed_sheets: set[str] = set()
        for s in doc["sheets"]:
            self.sheets.append(_load_sheet(s, axes.get(s["id"], {}), styles))
        for n in doc.get("names") or []:
            self.names[n["name"]] = n["ref"]

    def sheet(self, id_: str) -> ModelSheet | None:
        return next((s for s in self.sheets if s.id == id_), None)

    def cell(self, sheet_id: str, row: str, col: str) -> Cell | None:
        sheet = self.sheet(sheet_id)
        return sheet.get(row, col) if sheet else None

    def _ctx(self, full: bool) -> RefContext:
        return RefContext(
            SheetAxes(
                s.id,
                s.name,
                s.rows.all if full else s.rows.live,
                s.cols.all if full else s.cols.live,
            )
            for s in self.sheets
        )

    def _late_formula(self, formula: str, sheet_id: str) -> str:
        """Moves the range ends of a late formula off deleted rows and columns."""
        with_dead = [s for s in self.sheets if s.rows.dead or s.cols.dead]
        if not with_dead:
            return formula
        ctx = self._ctx(True)
        for s in with_dead:
            formula = shrink_deleted(formula, sheet_id, ctx, s.id, s.rows.dead, s.cols.dead)
        return formula

    def _late_area(self, sheet: ModelSheet, area: Json) -> Json | None:
        """Moves dead range ends inward in the full order; None when no live ID is left."""
        out = copy.deepcopy(area)
        for key in ("row", "col"):
            ends = _live_ends(sheet.axis(key), area["start"][key], area["end"][key])
            if ends is None:
                return None
            out["start"][key], out["end"][key] = ends
        return out

    def _name_used(self, name: str, except_id: str | None = None) -> bool:
        n = name.lower()
        return any(s.id != except_id and s.name.lower() == n for s in self.sheets)

    def normalize(self, op: Json) -> Json | None:
        """The op as the server applies it now, or None when it must drop."""
        fit = _NORMALIZE.get(op["type"])
        return fit(self, op) if fit else None

    def _fit_note(self, op: Json) -> Json | None:
        sheet = self.sheet(op["sheet"])
        return op if sheet and sheet.has_cell(op["row"], op["col"]) else None

    def _fit_freeze(self, op: Json) -> Json | None:
        return op if self.sheet(op["sheet"]) else None

    def _fit_resize(self, op: Json) -> Json | None:
        sheet, key = self.sheet(op["sheet"]), _key_of(op)
        sizes = sheet and _fit_sizes(key, op["sizes"], sheet.axis(key))
        return {**op, "sizes": sizes} if sizes else None

    def _fit_cell(self, op: Json) -> Json | None:
        sheet = self.sheet(op["sheet"])
        if not sheet or not sheet.has_cell(op["row"], op["col"]):
            return None
        if op.get("formula"):
            return {**op, "formula": self._late_formula(op["formula"], op["sheet"])}
        return op

    def _fit_insert(self, op: Json) -> Json | None:
        sheet, ids, before = self.sheet(op["sheet"]), op["ids"], op["before"]
        if not sheet or not _unique(ids):
            return None
        axis = sheet.axis(_key_of(op))
        if any(axis.known(id_) for id_ in ids):
            return None
        if before is None:
            return op
        return {**op, "before": axis.next_live(before)} if axis.known(before) else None

    def _fit_delete(self, op: Json) -> Json | None:
        sheet = self.sheet(op["sheet"])
        if not sheet:
            return None
        axis = sheet.axis(_key_of(op))
        ids = [id_ for id_ in dict.fromkeys(op["ids"]) if axis.has(id_)]
        if not ids:
            return None
        return op if len(ids) == len(op["ids"]) else {**op, "ids": ids}

    def _fit_range(self, op: Json) -> Json | None:
        sheet = self.sheet(op["range"]["sheet"])
        area = sheet and self._late_area(sheet, op["range"])
        return {**op, "range": area} if area else None

    def _fit_name(self, op: Json) -> Json | None:
        return op

    def _fit_new_sheet(self, op: Json) -> Json | None:
        used = self.sheet(op["id"]) or op["id"] in self._removed_sheets
        if used or self._name_used(op["name"]):
            return None
        return op if _unique(op["rows"]) and _unique(op["cols"]) else None

    def _fit_removed_sheet(self, op: Json) -> Json | None:
        return op if self.sheet(op["id"]) and len(self.sheets) > 1 else None

    def _fit_sheet_name(self, op: Json) -> Json | None:
        ok = self.sheet(op["id"]) and not self._name_used(op["name"], op["id"])
        return op if ok else None

    def apply(self, op: Json, read: dict[str, Any] | None = None) -> None:
        """Applies a normalized op, with the same rules as `Workbook.apply`.

        Give one `read` dict to all ops of a batch: it keeps the computed value of each cell
        before the batch (the last value the engine read). A formula keeps that value until the
        engine reports a change.
        """
        if op["type"] == "setCell":
            self._set_cell(op, {} if read is None else read)
            return
        write = _APPLY.get(op["type"])
        if write:
            write(self, op)

    def _set_cell(self, op: Json, read: dict[str, Any]) -> None:
        sheet, row, col = self._sheet(op["sheet"]), op["row"], op["col"]
        at = _key(op["sheet"], row, col)
        if at not in read:
            read[at] = (sheet.get(row, col) or {}).get("computed", _UNSET)
        formula = op.get("formula")
        value = op.get("value", _UNSET)
        change = {
            "value": _UNSET if formula else value,
            "formula": formula if formula is not None else _UNSET,
            "computed": read[at] if formula else value,
        }
        sheet.update(row, col, change)

    def _set_note(self, op: Json) -> None:
        note = _UNSET if op["note"] is None else op["note"]
        self._sheet(op["sheet"]).update(op["row"], op["col"], {"note": note})

    def _freeze(self, op: Json) -> None:
        self._sheet(op["sheet"]).frozen = {"rows": op["rows"], "cols": op["cols"]}

    def _resize(self, op: Json) -> None:
        _apply_sizes(self._sheet(op["sheet"]).sizes(_key_of(op)), op["sizes"])

    def _insert(self, op: Json) -> None:
        self._sheet(op["sheet"]).axis(_key_of(op)).insert(op["ids"], op["before"])

    def _set_look(self, op: Json) -> None:
        """A number format or a style on a range."""
        sheet = self._sheet(op["range"]["sheet"])
        name = "format" if op["type"] == "setFormat" else "style"
        change = {name: _UNSET if op[name] is None else op[name]}
        for row, col in sheet.cells_of(op["range"]):
            sheet.update(row, col, change)

    def _merge(self, op: Json) -> None:
        sheet, area = self._sheet(op["range"]["sheet"]), op["range"]
        sheet.merges = [*sheet.merges, {"start": area["start"], "end": area["end"]}]

    def _unmerge(self, op: Json) -> None:
        sheet = self._sheet(op["range"]["sheet"])
        sheet.merges = [m for m in sheet.merges if not _same_area(m, op["range"])]

    def _set_name(self, op: Json) -> None:
        if op["ref"] is None:
            self.names.pop(op["name"], None)
        else:
            self.names[op["name"]] = op["ref"]

    def _add_sheet(self, op: Json) -> None:
        self.sheets.append(ModelSheet(op["id"], op["name"], Axis(op["rows"]), Axis(op["cols"])))

    def _remove_sheet(self, op: Json) -> None:
        self.sheets = [s for s in self.sheets if s.id != op["id"]]
        self._removed_sheets.add(op["id"])

    def _rename_sheet(self, op: Json) -> None:
        self._sheet(op["id"]).name = op["name"]

    def _sheet(self, id_: str) -> ModelSheet:
        sheet = self.sheet(id_)
        if sheet is None:
            raise LookupError(f'Lattice: no sheet "{id_}"')
        return sheet

    def _delete(self, op: Json) -> None:
        sheet, key = self._sheet(op["sheet"]), _key_of(op)
        self._shrink_formulas(op, key)
        gone = set(op["ids"])
        live = sheet.axis(key).live
        areas = (_shrink_area(area, key, live, gone) for area in sheet.merges)
        sheet.merges = [area for area in areas if area is not None]
        _drop(sheet.sizes(key), gone)
        # The rows of the sheet, or the cells of each row.
        for cells in [sheet.cells] if key == "row" else sheet.cells.values():
            _drop(cells, gone)
        sheet.axis(key).remove(gone)

    def _shrink_formulas(self, op: Json, key: str) -> None:
        """Moves the range ends in each formula and name off the rows or columns of a delete."""
        ids: list[str] = op["ids"]
        rows, cols = (ids, ()) if key == "row" else ((), ids)
        ctx = self._ctx(False)

        def shrink(formula: str, sheet_id: str) -> str:
            return shrink_deleted(formula, sheet_id, ctx, op["sheet"], rows, cols)

        for s in self.sheets:
            for row_cells in s.cells.values():
                for col, cell in row_cells.items():
                    formula = cell.get("formula")
                    if formula:
                        row_cells[col] = {**cell, "formula": shrink(formula, s.id)}
        for name, ref in self.names.items():
            self.names[name] = shrink(ref, op["sheet"])

    def take(self, changes: list[Json]) -> None:
        """Sets the computed values that the engine gives. A change for an empty cell is skipped."""
        for c in changes:
            sheet = self.sheet(c["sheet"])
            cell = sheet and sheet.get(c["row"], c["col"])
            if sheet and cell:
                sheet.put(c["row"], c["col"], {**cell, "computed": c["value"]})

    def sheet_doc(self) -> Json:
        """The doc for the engine."""
        doc = self.to_doc()
        axes = ("id", "name", "rows", "cols")
        sheets = [
            {
                **{k: s[k] for k in axes},
                "cells": [_engine_cell(c) for c in s["cells"] if _has_input(c)],
            }
            for s in doc["sheets"]
        ]
        return {"sheets": sheets, "names": doc["names"]}

    def to_doc(self) -> Json:
        """The doc for the clients, with the computed values. Equal styles share one ID."""
        styles = _Styles()
        sheets = [_sheet_json(s, styles) for s in self.sheets]
        names = [{"name": n, "ref": r} for n, r in self.names.items()]
        return {"sheets": sheets, "names": names, "styles": styles.by_id}

    def axes(self) -> Json:
        return {s.id: {"rows": list(s.rows.all), "cols": list(s.cols.all)} for s in self.sheets}


_NORMALIZE: dict[str, Callable[[DocModel, Json], Json | None]] = {
    "setNote": DocModel._fit_note,
    "freeze": DocModel._fit_freeze,
    "resizeCols": DocModel._fit_resize,
    "resizeRows": DocModel._fit_resize,
    "setCell": DocModel._fit_cell,
    "insertRows": DocModel._fit_insert,
    "insertCols": DocModel._fit_insert,
    "deleteRows": DocModel._fit_delete,
    "deleteCols": DocModel._fit_delete,
    "setFormat": DocModel._fit_range,
    "setStyle": DocModel._fit_range,
    "merge": DocModel._fit_range,
    "unmerge": DocModel._fit_range,
    "setName": DocModel._fit_name,
    "addSheet": DocModel._fit_new_sheet,
    "removeSheet": DocModel._fit_removed_sheet,
    "renameSheet": DocModel._fit_sheet_name,
}

# `setCell` is not here: it needs the values from before the batch.
_APPLY: dict[str, Callable[[DocModel, Json], None]] = {
    "setNote": DocModel._set_note,
    "freeze": DocModel._freeze,
    "resizeCols": DocModel._resize,
    "resizeRows": DocModel._resize,
    "insertRows": DocModel._insert,
    "insertCols": DocModel._insert,
    "deleteRows": DocModel._delete,
    "deleteCols": DocModel._delete,
    "setFormat": DocModel._set_look,
    "setStyle": DocModel._set_look,
    "merge": DocModel._merge,
    "unmerge": DocModel._unmerge,
    "setName": DocModel._set_name,
    "addSheet": DocModel._add_sheet,
    "removeSheet": DocModel._remove_sheet,
    "renameSheet": DocModel._rename_sheet,
}
