"""The server copy of the sheet model: a port of packages/server/src/collab/model.ts.

It keeps tombstones: the full row and column order with the deleted IDs, so a late op can find
where a deleted row was. A cell is a dict. A key that is not in the dict is "undefined" in the
TypeScript model; a key with ``None`` is a JSON null and is kept.
"""

from __future__ import annotations

import copy
import json
import math
from collections.abc import Iterator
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
            full = axes.get(s["id"], {})
            sheet = ModelSheet(
                id=s["id"],
                name=s["name"],
                rows=Axis(s["rows"], full.get("rows")),
                cols=Axis(s["cols"], full.get("cols")),
                merges=copy.deepcopy(s.get("merges") or []),
                frozen={k: (s.get("frozen") or {}).get(k, 0) for k in ("rows", "cols")},
            )
            _apply_sizes(
                sheet.col_sizes, _fit_sizes("col", s.get("colSizes") or {}, sheet.cols) or {}
            )
            _apply_sizes(
                sheet.row_sizes, _fit_sizes("row", s.get("rowSizes") or {}, sheet.rows) or {}
            )
            for c in s["cells"]:
                cell = {k: v for k, v in c.items() if k not in ("row", "col", "style")}
                # As `Workbook.load`: a plain value is its own computed value.
                if not cell.get("formula") and "computed" not in cell and "value" in cell:
                    cell["computed"] = cell["value"]
                style = c.get("style")
                if style is not None and styles.get(style):
                    cell["style"] = styles[style]
                self._put(sheet, c["row"], c["col"], cell)
            self.sheets.append(sheet)
        for n in doc.get("names") or []:
            self.names[n["name"]] = n["ref"]

    def sheet(self, id_: str) -> ModelSheet | None:
        return next((s for s in self.sheets if s.id == id_), None)

    def cell(self, sheet_id: str, row: str, col: str) -> Cell | None:
        sheet = self.sheet(sheet_id)
        return sheet.cells.get(row, {}).get(col) if sheet else None

    def _put(self, sheet: ModelSheet, row: str, col: str, cell: Cell) -> None:
        cols = sheet.cells.get(row)
        if not cell:
            if cols is not None:
                cols.pop(col, None)
            return
        if cols is None:
            cols = sheet.cells[row] = {}
        cols[col] = cell

    def _update(self, sheet: ModelSheet, row: str, col: str, change: Cell) -> None:
        cell = {**sheet.cells.get(row, {}).get(col, {}), **change}
        self._put(sheet, row, col, {k: v for k, v in cell.items() if v is not _UNSET})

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
            axis = sheet.axis(key)
            try:
                lo = axis.all.index(area["start"][key])
                hi = axis.all.index(area["end"][key])
            except ValueError:
                return None
            live = [id_ for id_ in axis.all[lo : hi + 1] if id_ not in axis.dead]
            if not live:
                return None
            if area["start"][key] in axis.dead:
                out["start"][key] = live[0]
            if area["end"][key] in axis.dead:
                out["end"][key] = live[-1]
        return out

    def _name_used(self, name: str, except_id: str | None = None) -> bool:
        n = name.lower()
        return any(s.id != except_id and s.name.lower() == n for s in self.sheets)

    def normalize(self, op: Json) -> Json | None:
        """The op as the server applies it now, or None when it must drop."""
        kind = op["type"]
        if kind == "setNote":
            sheet = self.sheet(op["sheet"])
            live = sheet and sheet.rows.has(op["row"]) and sheet.cols.has(op["col"])
            return op if live else None
        if kind == "freeze":
            return op if self.sheet(op["sheet"]) else None
        if kind in ("resizeCols", "resizeRows"):
            sheet = self.sheet(op["sheet"])
            is_cols = kind == "resizeCols"
            sizes = sheet and _fit_sizes(
                "col" if is_cols else "row", op["sizes"], sheet.cols if is_cols else sheet.rows
            )
            return {**op, "sizes": sizes} if sizes else None
        if kind == "setCell":
            sheet = self.sheet(op["sheet"])
            if not sheet or not sheet.rows.has(op["row"]) or not sheet.cols.has(op["col"]):
                return None
            if op.get("formula"):
                return {**op, "formula": self._late_formula(op["formula"], op["sheet"])}
            return op
        if kind in ("insertRows", "insertCols"):
            sheet = self.sheet(op["sheet"])
            if not sheet or len(set(op["ids"])) != len(op["ids"]):
                return None
            axis = sheet.rows if kind == "insertRows" else sheet.cols
            if any(axis.known(id_) for id_ in op["ids"]):
                return None
            if op["before"] is None:
                return op
            if not axis.known(op["before"]):
                return None
            return {**op, "before": axis.next_live(op["before"])}
        if kind in ("deleteRows", "deleteCols"):
            sheet = self.sheet(op["sheet"])
            if not sheet:
                return None
            axis = sheet.rows if kind == "deleteRows" else sheet.cols
            ids = [id_ for id_ in dict.fromkeys(op["ids"]) if axis.has(id_)]
            if not ids:
                return None
            return op if len(ids) == len(op["ids"]) else {**op, "ids": ids}
        if kind in ("setFormat", "setStyle", "merge", "unmerge"):
            sheet = self.sheet(op["range"]["sheet"])
            area = sheet and self._late_area(sheet, op["range"])
            return {**op, "range": area} if area else None
        if kind == "setName":
            return op
        if kind == "addSheet":
            if self.sheet(op["id"]) or op["id"] in self._removed_sheets:
                return None
            if self._name_used(op["name"]):
                return None
            unique = len(set(op["rows"])) == len(op["rows"]) and len(set(op["cols"])) == len(
                op["cols"]
            )
            return op if unique else None
        if kind == "removeSheet":
            return op if self.sheet(op["id"]) and len(self.sheets) > 1 else None
        if kind == "renameSheet":
            ok = self.sheet(op["id"]) and not self._name_used(op["name"], op["id"])
            return op if ok else None
        return None

    def apply(self, op: Json, read: dict[str, Any] | None = None) -> None:
        """Applies a normalized op, with the same rules as `Workbook.apply`.

        Give one `read` dict to all ops of a batch: it keeps the computed value of each cell
        before the batch (the last value the engine read). A formula keeps that value until the
        engine reports a change.
        """
        kind = op["type"]
        if kind == "setNote":
            note = _UNSET if op["note"] is None else op["note"]
            self._update(self._sheet(op["sheet"]), op["row"], op["col"], {"note": note})
        elif kind == "freeze":
            self._sheet(op["sheet"]).frozen = {"rows": op["rows"], "cols": op["cols"]}
        elif kind == "resizeCols":
            _apply_sizes(self._sheet(op["sheet"]).col_sizes, op["sizes"])
        elif kind == "resizeRows":
            _apply_sizes(self._sheet(op["sheet"]).row_sizes, op["sizes"])
        elif kind == "setCell":
            sheet = self._sheet(op["sheet"])
            at = _key(op["sheet"], op["row"], op["col"])
            if read is None:
                read = {}
            if at not in read:
                read[at] = sheet.cells.get(op["row"], {}).get(op["col"], {}).get("computed", _UNSET)
            formula = op.get("formula")
            value = op.get("value", _UNSET)
            self._update(
                sheet,
                op["row"],
                op["col"],
                {
                    "value": _UNSET if formula else value,
                    "formula": formula if formula is not None else _UNSET,
                    "computed": read[at] if formula else value,
                },
            )
        elif kind in ("insertRows", "insertCols"):
            sheet = self._sheet(op["sheet"])
            (sheet.rows if kind == "insertRows" else sheet.cols).insert(op["ids"], op["before"])
        elif kind in ("deleteRows", "deleteCols"):
            self._delete(op)
        elif kind in ("setFormat", "setStyle"):
            sheet = self._sheet(op["range"]["sheet"])
            name = "format" if kind == "setFormat" else "style"
            v = op[name]
            change = {name: _UNSET if v is None else v}
            for row, col in self._cells_of(sheet, op["range"]):
                self._update(sheet, row, col, change)
        elif kind == "merge":
            sheet = self._sheet(op["range"]["sheet"])
            sheet.merges = [
                *sheet.merges,
                {"start": op["range"]["start"], "end": op["range"]["end"]},
            ]
        elif kind == "unmerge":
            sheet = self._sheet(op["range"]["sheet"])
            sheet.merges = [m for m in sheet.merges if not _same_area(m, op["range"])]
        elif kind == "setName":
            if op["ref"] is None:
                self.names.pop(op["name"], None)
            else:
                self.names[op["name"]] = op["ref"]
        elif kind == "addSheet":
            self.sheets.append(ModelSheet(op["id"], op["name"], Axis(op["rows"]), Axis(op["cols"])))
        elif kind == "removeSheet":
            self.sheets = [s for s in self.sheets if s.id != op["id"]]
            self._removed_sheets.add(op["id"])
        elif kind == "renameSheet":
            self._sheet(op["id"]).name = op["name"]

    def _sheet(self, id_: str) -> ModelSheet:
        sheet = self.sheet(id_)
        if sheet is None:
            raise LookupError(f'Lattice: no sheet "{id_}"')
        return sheet

    def _cells_of(self, sheet: ModelSheet, area: Json) -> Iterator[tuple[str, str]]:
        rows, cols = sheet.rows.live, sheet.cols.live
        try:
            r0, r1 = rows.index(area["start"]["row"]), rows.index(area["end"]["row"])
            c0, c1 = cols.index(area["start"]["col"]), cols.index(area["end"]["col"])
        except ValueError:
            return
        for r in range(r0, r1 + 1):
            for c in range(c0, c1 + 1):
                yield rows[r], cols[c]

    def _delete(self, op: Json) -> None:
        sheet = self._sheet(op["sheet"])
        is_rows = op["type"] == "deleteRows"
        ids: list[str] = op["ids"]
        rows, cols = (ids, ()) if is_rows else ((), ids)
        ctx = self._ctx(False)
        for s in self.sheets:
            for row_cells in s.cells.values():
                for col, cell in row_cells.items():
                    if not cell.get("formula"):
                        continue
                    formula = shrink_deleted(cell["formula"], s.id, ctx, op["sheet"], rows, cols)
                    if formula != cell["formula"]:
                        row_cells[col] = {**cell, "formula": formula}
        for name, ref in self.names.items():
            self.names[name] = shrink_deleted(ref, op["sheet"], ctx, op["sheet"], rows, cols)
        gone = set(ids)
        key = "row" if is_rows else "col"
        live = sheet.axis(key).live
        merges: list[Json] = []
        for area in sheet.merges:
            lo, hi = live.index(area["start"][key]), live.index(area["end"][key])
            keep = [id_ for id_ in live[lo : hi + 1] if id_ not in gone]
            if keep:
                merges.append(
                    {
                        "start": {**area["start"], key: keep[0]},
                        "end": {**area["end"], key: keep[-1]},
                    }
                )
        sheet.merges = merges
        for id_ in gone:
            (sheet.row_sizes if is_rows else sheet.col_sizes).pop(id_, None)
        if is_rows:
            for id_ in gone:
                sheet.cells.pop(id_, None)
        else:
            for row_cells in sheet.cells.values():
                for id_ in gone:
                    row_cells.pop(id_, None)
        sheet.axis(key).remove(gone)

    def take(self, changes: list[Json]) -> None:
        """Sets the computed values that the engine gives. A change for an empty cell is skipped."""
        for c in changes:
            sheet = self.sheet(c["sheet"])
            cell = sheet and sheet.cells.get(c["row"], {}).get(c["col"])
            if sheet and cell:
                self._put(sheet, c["row"], c["col"], {**cell, "computed": c["value"]})

    def sheet_doc(self) -> Json:
        """The doc for the engine."""
        doc = self.to_doc()
        sheets = []
        for s in doc["sheets"]:
            cells = [
                {"row": c["row"], "col": c["col"]}
                | {k: c[k] for k in ("value", "formula") if k in c}
                for c in s["cells"]
                if "value" in c or "formula" in c
            ]
            sheets.append({k: s[k] for k in ("id", "name", "rows", "cols")} | {"cells": cells})
        return {"sheets": sheets, "names": doc["names"]}

    def to_doc(self) -> Json:
        """The doc for the clients, with the computed values. Equal styles share one ID."""
        styles: Json = {}
        style_ids: dict[str, str] = {}

        def style_id(style: Json) -> str:
            k = json.dumps(style, separators=(",", ":"))
            sid = style_ids.get(k)
            if sid is None:
                sid = style_ids[k] = f"st{len(style_ids) + 1}"
                styles[sid] = style
            return sid

        sheets = []
        for s in self.sheets:
            cells = []
            for row, row_cells in s.cells.items():
                for col, cell in row_cells.items():
                    out: Json = {"row": row, "col": col}
                    out.update({k: v for k, v in cell.items() if k != "style"})
                    if cell.get("style"):
                        out["style"] = style_id(cell["style"])
                    cells.append(out)
            sheet: Json = {
                "id": s.id,
                "name": s.name,
                "rows": list(s.rows.live),
                "cols": list(s.cols.live),
                "cells": cells,
                "merges": copy.deepcopy(s.merges),
            }
            # Only when set, so a doc without panes keeps the form of wire version 1.
            if s.frozen["rows"] or s.frozen["cols"]:
                sheet["frozen"] = dict(s.frozen)
            if s.col_sizes:
                sheet["colSizes"] = dict(s.col_sizes)
            if s.row_sizes:
                sheet["rowSizes"] = dict(s.row_sizes)
            sheets.append(sheet)
        names = [{"name": n, "ref": r} for n, r in self.names.items()]
        return {"sheets": sheets, "names": names, "styles": styles}

    def axes(self) -> Json:
        return {s.id: {"rows": list(s.rows.all), "cols": list(s.cols.all)} for s in self.sheets}
