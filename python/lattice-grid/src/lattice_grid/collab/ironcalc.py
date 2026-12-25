"""A `FormulaEngine` on the IronCalc WASI module (ADR 0007, ADR 0020), run with wasmtime-py.

The module is the crate in ``wasm/ironcalc-wasi``. The workbook stays loaded: ``apply`` turns the
ops of one submit into one ``ic_apply_batch`` call, and the module gives the cells that changed.
The compile (about 1 s) happens once for each process.

Where the ``.wasm`` comes from, in this order:

1. the ``wasm`` argument (a path or the bytes);
2. the ``LATTICE_IRONCALC_WASM`` environment variable (a path);
3. ``ironcalc.wasm`` next to this file. The wheel build puts the file that CI builds there.

Install the ``collab`` extra for ``wasmtime``.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import re
import struct
from collections.abc import Callable
from pathlib import Path
from typing import Any

import wasmtime

from lattice_grid.collab.refs import (
    REF_ERROR,
    IdRef,
    RefContext,
    SheetAxes,
    has_range,
    scan_stored,
    shrink_deleted,
    to_a1,
)
from lattice_grid.collab.wire import Json

WASM_ENV = "LATTICE_IRONCALC_WASM"
_PACKAGED = Path(__file__).with_name("ironcalc.wasm")
_MISSING: Any = object()

_compiled: dict[str, tuple[wasmtime.Engine, wasmtime.Module]] = {}

Key = tuple[str, str, str]


class EngineError(Exception):
    """IronCalc refused an op (for example, a bad name ref)."""


def _find_wasm() -> str | Path:
    wasm = os.environ.get(WASM_ENV) or (_PACKAGED if _PACKAGED.exists() else None)
    if wasm is None:
        raise FileNotFoundError(
            f"Lattice: no IronCalc .wasm. Give `wasm=` or set {WASM_ENV} to the path of "
            "ironcalc_wasi.wasm."
        )
    return wasm


def _compile(engine: wasmtime.Engine, wasm: str | os.PathLike[str] | bytes) -> wasmtime.Module:
    if isinstance(wasm, bytes):
        return wasmtime.Module(engine, wasm)
    return wasmtime.Module.from_file(engine, wasm)


def _module(wasm: str | os.PathLike[str] | bytes | None) -> tuple[wasmtime.Engine, wasmtime.Module]:
    if wasm is None:
        wasm = _find_wasm()
    key = hashlib.sha256(wasm).hexdigest() if isinstance(wasm, bytes) else str(wasm)
    found = _compiled.get(key)
    if found is None:
        engine = wasmtime.Engine()
        found = _compiled[key] = (engine, _compile(engine, wasm))
    return found


def js_number(n: float) -> str:
    """`String(n)` in JS, for the numbers that JSON gives."""
    if isinstance(n, int) or (n.is_integer() and abs(n) < 1e21):
        return str(int(n))
    return re.sub(r"e([+-])0*(\d)", r"e\1\2", repr(n))


def _to_input(value: Any) -> str:
    if value is None:
        return ""
    if value is True:
        return "TRUE"
    if value is False:
        return "FALSE"
    if isinstance(value, int | float):
        return js_number(value)
    if isinstance(value, str):
        return "" if value == "" else f"'{value}"
    return str(value["error"])


def _number(bits: str) -> float | int:
    x: float = struct.unpack(">d", bytes.fromhex(bits))[0]
    if not math.isfinite(x):
        return x
    # As Node: IronCalc prints the number with 15 significant digits, and `Number()` reads it.
    x = float(f"{x:.14e}")
    return int(x) if x.is_integer() and abs(x) < 2**53 else x


def _read(typed: str) -> Any:
    """A typed value of the module: "n:<f64 bits>", "s:<text>", "b:<bool>", "e:<error>" or ""."""
    kind, text = typed[:2], typed[2:]
    if kind == "n:":
        return _number(text)
    if kind == "b:":
        return text == "true"
    if kind == "e:":
        return {"error": text}
    return text if kind == "s:" else None


def _same(a: Any, b: Any) -> bool:
    if isinstance(a, dict) and isinstance(b, dict):
        return bool(a["error"] == b["error"])
    if isinstance(a, bool) or isinstance(b, bool):
        return a is b
    return bool(a == b)


def _runs(positions: list[int]) -> list[tuple[int, int]]:
    """Groups positions into runs of (start, count), from the last run to the first."""
    out: list[list[int]] = []
    for p in sorted(set(positions), reverse=True):
        if out and out[-1][0] - 1 == p:
            out[-1][0] = p
            out[-1][1] += 1
        else:
            out.append([p, 1])
    return [(start, count) for start, count in out]


class _Book:
    """One IronCalc workbook in a wasmtime store. The workbook stays in the store."""

    def __init__(self, engine: wasmtime.Engine, module: wasmtime.Module) -> None:
        linker = wasmtime.Linker(engine)
        linker.define_wasi()
        self.store = wasmtime.Store(engine)
        self.store.set_wasi(wasmtime.WasiConfig())
        exports = linker.instantiate(self.store, module).exports(self.store)
        memory = exports["memory"]
        if not isinstance(memory, wasmtime.Memory):
            raise TypeError("Lattice: the IronCalc module has no memory export")
        self.memory = memory
        self.fns: dict[str, wasmtime.Func] = {}
        for name in (
            "ic_new",
            "ic_close",
            "ic_apply_batch",
            "ic_alloc",
            "ic_free",
            "ic_last_error",
        ):
            fn = exports[name]
            if not isinstance(fn, wasmtime.Func):
                raise TypeError(f"Lattice: the IronCalc module has no function {name}")
            self.fns[name] = fn
        self.h = self._open()

    def _int(self, name: str, *args: int) -> int:
        return int(self.fns[name](self.store, *args))

    def _error(self) -> str:
        return self._take_str(self._int("ic_last_error"))

    def _open(self) -> int:
        h = self._int("ic_new")
        if h < 0:
            raise EngineError(f"Lattice: IronCalc new: {self._error()}")
        return h

    def reset(self) -> None:
        """Frees the workbook and starts a new, empty one in the same store."""
        self._int("ic_close", self.h)
        self.h = self._open()

    def _take_str(self, packed: int) -> str:
        packed &= 0xFFFFFFFFFFFFFFFF  # wasmtime-py gives an i64 as a signed int
        ptr, n = packed >> 32, packed & 0xFFFFFFFF
        s = bytes(self.memory.read(self.store, ptr, ptr + n)).decode("utf-8")
        self.fns["ic_free"](self.store, ptr, n)
        return s

    def apply_batch(self, batch: list[Json]) -> list[list[Any]]:
        """Applies module ops (see book.rs) and gives the changed cells."""
        b = json.dumps(batch).encode("utf-8")
        p = self._int("ic_alloc", len(b))
        self.memory.write(self.store, b, p)
        try:
            packed = self._int("ic_apply_batch", self.h, p, len(b))
        finally:
            self.fns["ic_free"](self.store, p, len(b))
        if packed == 0:
            raise EngineError(f"Lattice: IronCalc batch: {self._error()}")
        out: list[list[Any]] = json.loads(self._take_str(packed))
        return out


def _is_gone(key: Key, sheet: str, rows: bool, gone: set[str]) -> bool:
    """True when a delete of rows (or columns) of the sheet removes the cell."""
    return key[0] == sheet and key[1 if rows else 2] in gone


def _names_deleted(formula: str, sheet: str, deleted: str, gone: set[str]) -> bool:
    """True when a ref of the formula names a deleted row or column of the sheet `deleted`."""
    refs = (t.ref for t in scan_stored(formula) if t.ref is not None)
    return any((r.sheet or sheet) == deleted and not gone.isdisjoint(_ids_of(r)) for r in refs)


def _ids_of(ref: IdRef) -> list[str | None]:
    parts = (ref.start, ref.end or ref.start)
    return [id_ for p in parts for id_ in (p.row, p.col)]


class IronCalcEngine:
    """Keeps one IronCalc workbook for a doc and applies the ops of each submit in place.

    A port of packages/formula-ironcalc/src/engine.ts. The engine keeps its own row and column
    IDs, so each op of a batch finds its cells at the positions that the ops before it made.
    """

    def __init__(self, wasm: str | os.PathLike[str] | bytes | None = None) -> None:
        self._engine, self._module = _module(wasm)
        self._book: _Book | None = None
        # The last values read, as the Node engine keeps them.
        self._values: dict[Key, Any] = {}
        self._sheets: list[Json] = []
        # The stored formulas that hold a range, for the range shrink on delete.
        self._ranges: dict[Key, str] = {}
        self._ctx: RefContext | None = None
        self._batch: list[Json] = []

    def _start(self) -> None:
        """Starts with an empty workbook."""
        if self._book is None:
            self._book = _Book(self._engine, self._module)
        else:
            self._book.reset()
        self._values, self._sheets, self._ranges, self._ctx = {}, [], {}, None
        self._batch = []

    def load(self, doc: Json) -> list[Json]:
        self._start()
        for i, s in enumerate(doc["sheets"]):
            self._add_sheet(s, i)
        for n in doc.get("names") or []:
            # IronCalc refuses a name whose row, column or sheet is gone, and a doc keeps such a
            # name. Without it, the doc opens, and a formula with the name gives `#NAME?`.
            # IronCalc takes a ref with spaces around it.
            if to_a1(n["ref"], self._first_sheet(), self._refs()).strip() != REF_ERROR:
                self._set_name(n)
        for s in doc["sheets"]:
            for c in s["cells"]:
                self._set_cell((s["id"], c["row"], c["col"]), c)
        self._run()
        return [
            {"sheet": s, "row": r, "col": c, "value": v} for (s, r, c), v in self._values.items()
        ]

    def apply(self, ops: list[Json]) -> list[Json]:
        """Applies the ops of one submit and gives the computed values that changed.

        After an `EngineError`, call `load` again: the ops before the bad op stay applied.
        """
        self._batch = []
        for op in ops:
            self._op(op)
        return self._run()

    def _run(self) -> list[Json]:
        if self._book is None:
            raise EngineError("Lattice: call load() before apply()")
        changes: list[Json] = []
        for sheet, row, col, typed in self._book.apply_batch(self._batch):
            s = self._sheets[sheet]
            key = (s["id"], s["rows"][row - 1], s["cols"][col - 1])
            value = _read(typed)
            if self._keep(key, value):
                changes.append({"sheet": key[0], "row": key[1], "col": key[2], "value": value})
        return changes

    def _keep(self, key: Key, value: Any) -> bool:
        """Keeps a value that the module gave. True when it is not the last one."""
        prev = self._values.get(key, _MISSING)
        if value is None:
            self._values.pop(key, None)
        else:
            self._values[key] = value
        return value is not None if prev is _MISSING else not _same(prev, value)

    def _op(self, op: Json) -> None:
        """Formats, styles and merges are Lattice state: they do not change a computed value."""
        kind = op["type"]
        if kind == "setCell":
            self._set_cell((op["sheet"], op["row"], op["col"]), op)
        elif kind == "addSheet":
            self._add_sheet(op, len(self._sheets))
        elif kind in _OPS:
            _OPS[kind](self, op)

    def _remove_sheet(self, op: Json) -> None:
        index = self._index(op["id"])
        self._batch.append({"op": "removeSheet", "sheet": index})
        del self._sheets[index]
        self._forget(lambda k: k[0] == op["id"])

    def _rename_sheet(self, op: Json) -> None:
        index = self._index(op["id"])
        self._batch.append({"op": "renameSheet", "sheet": index, "name": op["name"]})
        self._sheets[index]["name"] = op["name"]
        self._ctx = None

    def _refs(self) -> RefContext:
        if self._ctx is None:
            self._ctx = RefContext(
                SheetAxes(s["id"], s["name"], s["rows"], s["cols"]) for s in self._sheets
            )
        return self._ctx

    def _index(self, sheet_id: str) -> int:
        for i, s in enumerate(self._sheets):
            if s["id"] == sheet_id:
                return i
        raise EngineError(f'Lattice: no sheet with the ID "{sheet_id}"')

    def _add_sheet(self, sheet: Json, index: int) -> None:
        # The module starts with one sheet, so the first sheet of a doc is a rename.
        op: Json = {"op": "renameSheet", "sheet": 0} if index == 0 else {"op": "addSheet"}
        self._batch.append(op | {"name": sheet["name"]})
        self._sheets.append(
            {
                "id": sheet["id"],
                "name": sheet["name"],
                "rows": list(sheet["rows"]),
                "cols": list(sheet["cols"]),
            }
        )
        self._ctx = None

    def _first_sheet(self) -> str:
        """The sheet of a name ref that names no sheet."""
        return self._sheets[0]["id"] if self._sheets else ""

    def _set_name(self, op: Json) -> None:
        ref = op.get("ref")
        formula = None if ref is None else to_a1(ref, self._first_sheet(), self._refs())
        self._batch.append({"op": "setName", "name": op["name"], "formula": formula})

    def _set_cell(self, key: Key, cell: Json) -> None:
        sheet_id = key[0]
        formula = cell.get("formula")
        if formula and has_range(formula):
            self._ranges[key] = formula
        else:
            self._ranges.pop(key, None)
        ctx = self._refs()
        r, c = self._place(key, ctx)
        text = to_a1(formula, sheet_id, ctx) if formula else _to_input(cell.get("value"))
        index = self._index(sheet_id)
        self._batch.append({"op": "set", "sheet": index, "row": r + 1, "col": c + 1, "input": text})

    @staticmethod
    def _place(key: Key, ctx: RefContext) -> tuple[int, int]:
        """The row and column index of a cell."""
        sheet_id, row, col = key
        axes = ctx.by_id.get(sheet_id)
        r, c = (-1, -1) if axes is None else (axes.index("row", row), axes.index("col", col))
        if r < 0 or c < 0:
            raise EngineError(f'Lattice: no cell at row "{row}", column "{col}" on "{sheet_id}"')
        return r, c

    def _insert(self, op: Json) -> None:
        index = self._index(op["sheet"])
        ids: list[str] = self._sheets[index]["rows" if op["type"] == "insertRows" else "cols"]
        before = op.get("before")
        if before is not None and before not in ids:
            raise EngineError(f'Lattice: no row or column "{before}"')
        at = len(ids) if before is None else ids.index(before)
        self._batch.append(
            {"op": op["type"], "sheet": index, "at": at + 1, "count": len(op["ids"])}
        )
        ids[at:at] = op["ids"]
        self._ctx = None

    def _delete(self, op: Json) -> None:
        rows = op["type"] == "deleteRows"
        index = self._index(op["sheet"])
        sheet, axis = self._sheets[index], "rows" if rows else "cols"
        gone = set(op["ids"])
        shrunk = self._shrink(op["sheet"], rows, gone)
        for start, count in _runs([i for i, id_ in enumerate(sheet[axis]) if id_ in gone]):
            self._batch.append({"op": op["type"], "sheet": index, "at": start + 1, "count": count})
        sheet[axis] = [id_ for id_ in sheet[axis] if id_ not in gone]
        self._forget(lambda k: _is_gone(k, op["sheet"], rows, gone))
        for key, formula in shrunk:
            self._set_cell(key, {"formula": formula})

    def _shrink(self, sheet_id: str, rows: bool, gone: set[str]) -> list[tuple[Key, str]]:
        """IronCalc 0.9.1 turns a range end that a delete removes into ``#REF!``; Excel moves
        the end inward. Gives the range formulas to set again after the delete."""
        ctx = self._refs()
        lines = {"rows" if rows else "cols": gone}
        out: list[tuple[Key, str]] = []
        for key, formula in self._ranges.items():
            # A formula that names no deleted ID does not change: skip the scan.
            named = any(id_ in formula for id_ in gone)
            if not named or _is_gone(key, sheet_id, rows, gone):
                continue
            after = shrink_deleted(formula, key[0], ctx, sheet_id, **lines)
            if after != formula or _names_deleted(after, key[0], sheet_id, gone):
                out.append((key, after))
        return out

    def _forget(self, gone: Any) -> None:
        self._values = {k: v for k, v in self._values.items() if not gone(k)}
        self._ranges = {k: v for k, v in self._ranges.items() if not gone(k)}
        self._ctx = None


_OPS: dict[str, Callable[[IronCalcEngine, Json], None]] = {
    "insertRows": IronCalcEngine._insert,
    "insertCols": IronCalcEngine._insert,
    "deleteRows": IronCalcEngine._delete,
    "deleteCols": IronCalcEngine._delete,
    "setName": IronCalcEngine._set_name,
    "removeSheet": IronCalcEngine._remove_sheet,
    "renameSheet": IronCalcEngine._rename_sheet,
}
