"""The collab wire format, version 1: a port of packages/server/src/collab/wire.ts.

The codes, limits and error messages are the same as in the TypeScript parser. Messages are
plain JSON dicts with ``v: 1``. Keep this file in step with ``wire.ts``.
"""

from __future__ import annotations

import math
import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, NoReturn, TypeVar

Json = dict[str, Any]

COLLAB_VERSION = 1

COLLAB_LIMITS = {
    # Ops in one submit.
    "maxOps": 1000,
    # IDs in one insert or delete.
    "maxIds": 10_000,
    # Characters (UTF-16 units) in a text value, a formula or a name ref.
    "maxText": 32_767,
    # Characters in a number format, a style color or a user name.
    "maxShort": 256,
    # Characters in an ID (doc, client, op, sheet, row or column).
    "maxId": 64,
}

MAX_SAFE_INTEGER = 2**53 - 1

# JS `\w` is ASCII only, so every pattern uses re.ASCII and fullmatch (`$` allows a final \n).
_ID = re.compile(r"[\w.-]+", re.ASCII)
_ID_TEXT = "/^[\\w.-]+$/"
# Excel sheet names: no `[ ] : * ? / \` and no quote. The length check is in UTF-16 units.
_SHEET_NAME = re.compile(r"[^\[\]:*?/\\']+")
_NAME = re.compile(r"[A-Za-z_\\][\w.]{0,254}", re.ASCII)
ERRORS = frozenset(["#NULL!", "#DIV/0!", "#VALUE!", "#REF!", "#NAME?", "#NUM!", "#N/A"])
_STYLE_FLAGS = ("bold", "italic", "underline", "strike", "wrap")
_ALIGN = ("left", "center", "right")
_VALIGN = ("top", "middle", "bottom")
_SIDES = ("top", "right", "bottom", "left")

T = TypeVar("T")


class _Bad(Exception):
    pass


@dataclass(frozen=True)
class ParseResult:
    """``message`` on success, else ``error``."""

    message: Json | None = None
    error: str | None = None

    @property
    def ok(self) -> bool:
        return self.message is not None

    def to_dict(self) -> Json:
        if self.message is not None:
            return {"ok": True, "message": self.message}
        return {"ok": False, "error": self.error}


def _fail(message: str) -> NoReturn:
    raise _Bad(message)


def utf16_len(s: str) -> int:
    """The JS `length` of a string."""
    return len(s.encode("utf-16-le", "surrogatepass")) // 2


def _bad_string(s: str) -> bool:
    return any(c == "\x00" or 0xD800 <= ord(c) <= 0xDFFF for c in s)


def _is_number(x: object) -> bool:
    return isinstance(x, int | float) and not isinstance(x, bool)


def _obj(data: object, path: str, required: list[str], optional: tuple[str, ...] = ()) -> Json:
    """A plain object with only the keys in `required` and `optional`."""
    if type(data) is not dict:
        _fail(f"{path} must be an object")
    known = {*required, *optional}
    for key in data:
        if key not in known:
            _fail(f"{path}.{key} is not known")
    for key in required:
        if key not in data:
            _fail(f"{path}.{key} is missing")
    return data


def _text(data: object, path: str, max_len: int) -> str:
    if not isinstance(data, str):
        _fail(f"{path} must be a string")
    if utf16_len(data) > max_len:
        _fail(f"{path} has more than {max_len} characters")
    if _bad_string(data):
        _fail(f"{path} has U+0000 or a lone surrogate")
    return data


def _id(data: object, path: str) -> str:
    s = _text(data, path, COLLAB_LIMITS["maxId"])
    if not _ID.fullmatch(s):
        _fail(f"{path} must match {_ID_TEXT}")
    return s


def _ids(data: object, path: str) -> list[str]:
    if not isinstance(data, list):
        _fail(f"{path} must be a list")
    if len(data) == 0 or len(data) > COLLAB_LIMITS["maxIds"]:
        _fail(f"{path} must have 1 to {COLLAB_LIMITS['maxIds']} IDs")
    return [_id(x, f"{path}[{i}]") for i, x in enumerate(data)]


def _seq(data: object, path: str) -> int:
    # `Number.isSafeInteger`: 1.0 is an integer in JS.
    if isinstance(data, bool) or not isinstance(data, int | float):
        _fail(f"{path} must be an integer >= 0")
    if isinstance(data, float) and not data.is_integer():
        _fail(f"{path} must be an integer >= 0")
    n = int(data)
    if n < 0 or n > MAX_SAFE_INTEGER:
        _fail(f"{path} must be an integer >= 0")
    return n


def _value(data: object, path: str) -> Any:
    if data is None or isinstance(data, bool):
        return data
    if isinstance(data, int | float):
        if not math.isfinite(data):
            _fail(f"{path} must be finite")
        return data
    if isinstance(data, str):
        return _text(data, path, COLLAB_LIMITS["maxText"])
    o = _obj(data, path, ["error"])
    if not isinstance(o["error"], str) or o["error"] not in ERRORS:
        _fail(f"{path}.error is not known")
    return {"error": o["error"]}


def _cell(data: object, path: str) -> Json:
    o = _obj(data, path, ["sheet", "row", "col"])
    return {
        "sheet": _id(o["sheet"], f"{path}.sheet"),
        "row": _id(o["row"], f"{path}.row"),
        "col": _id(o["col"], f"{path}.col"),
    }


def _corner(data: object, path: str) -> Json:
    o = _obj(data, path, ["row", "col"])
    return {"row": _id(o["row"], f"{path}.row"), "col": _id(o["col"], f"{path}.col")}


def _range(data: object, path: str) -> Json:
    o = _obj(data, path, ["sheet", "start", "end"])
    return {
        "sheet": _id(o["sheet"], f"{path}.sheet"),
        "start": _corner(o["start"], f"{path}.start"),
        "end": _corner(o["end"], f"{path}.end"),
    }


def _short(data: object, path: str) -> str:
    return _text(data, path, COLLAB_LIMITS["maxShort"])


def _style(data: object, path: str) -> Json:
    o = _obj(data, path, [], (*_STYLE_FLAGS, "color", "fill", "align", "valign", "border"))
    out: Json = {}
    for flag in _STYLE_FLAGS:
        if flag not in o:
            continue
        if not isinstance(o[flag], bool):
            _fail(f"{path}.{flag} must be a boolean")
        out[flag] = o[flag]
    if "color" in o:
        out["color"] = _short(o["color"], f"{path}.color")
    if "fill" in o:
        out["fill"] = _short(o["fill"], f"{path}.fill")
    for key, allowed in (("align", _ALIGN), ("valign", _VALIGN)):
        if key in o:
            if not isinstance(o[key], str) or o[key] not in allowed:
                _fail(f"{path}.{key} is not known")
            out[key] = o[key]
    if "border" in o:
        b = _obj(o["border"], f"{path}.border", [], _SIDES)
        out["border"] = {side: _short(v, f"{path}.border.{side}") for side, v in b.items()}
    return out


def _sheet_name(data: object, path: str) -> str:
    s = _text(data, path, 31)
    if not _SHEET_NAME.fullmatch(s):
        _fail(f"{path} is not a valid sheet name")
    return s


def _count(data: object, path: str) -> int:
    """An integer from 0 to `maxIds`. 1.0 is an integer in JS."""
    # An int is not made a float: a huge int does not fit one.
    n = data if isinstance(data, int) and not isinstance(data, bool) else None
    if isinstance(data, float) and data.is_integer():
        n = int(data)
    if n is not None and 0 <= n <= COLLAB_LIMITS["maxIds"]:
        return n
    _fail(f"{path} must be an integer from 0 to {COLLAB_LIMITS['maxIds']}")


def _sizes(data: object, path: str) -> Json:
    """ID to a size in px, or None. The model clamps and rounds the size."""
    if type(data) is not dict:
        _fail(f"{path} must be an object")
    if len(data) == 0 or len(data) > COLLAB_LIMITS["maxIds"]:
        _fail(f"{path} must have 1 to {COLLAB_LIMITS['maxIds']} sizes")
    for key, size in data.items():
        _id(key, f"{path} key")
        if size is None:
            continue
        # A huge int does not fit a float: in JS it is Infinity.
        try:
            finite = _is_number(size) and math.isfinite(float(size))
        except OverflowError:
            finite = False
        if not finite:
            _fail(f"{path}.{key} must be a finite number or null")
    return dict(data)


def _op(data: object, path: str) -> Json:
    if type(data) is not dict:
        _fail(f"{path} must be an object")
    kind = data.get("type")
    kind = kind if isinstance(kind, str) else None
    if kind == "setCell":
        o = _obj(data, path, ["type", "sheet", "row", "col"], ("value", "formula"))
        out: Json = {"type": "setCell", **_cell({k: o[k] for k in ("sheet", "row", "col")}, path)}
        if "value" in o:
            out["value"] = _value(o["value"], f"{path}.value")
        if "formula" in o:
            f = _text(o["formula"], f"{path}.formula", COLLAB_LIMITS["maxText"])
            if not f.startswith("=") or utf16_len(f) < 2:
                _fail(f"{path}.formula must start with =")
            out["formula"] = f
        return out
    if kind in ("insertRows", "insertCols"):
        o = _obj(data, path, ["type", "sheet", "ids", "before"])
        return {
            "type": kind,
            "sheet": _id(o["sheet"], f"{path}.sheet"),
            "ids": _ids(o["ids"], f"{path}.ids"),
            "before": None if o["before"] is None else _id(o["before"], f"{path}.before"),
        }
    if kind in ("deleteRows", "deleteCols"):
        o = _obj(data, path, ["type", "sheet", "ids"])
        return {
            "type": kind,
            "sheet": _id(o["sheet"], f"{path}.sheet"),
            "ids": _ids(o["ids"], f"{path}.ids"),
        }
    if kind == "setFormat":
        o = _obj(data, path, ["type", "range", "format"])
        fmt = None if o["format"] is None else _short(o["format"], f"{path}.format")
        return {"type": "setFormat", "range": _range(o["range"], f"{path}.range"), "format": fmt}
    if kind == "setStyle":
        o = _obj(data, path, ["type", "range", "style"])
        st = None if o["style"] is None else _style(o["style"], f"{path}.style")
        return {"type": "setStyle", "range": _range(o["range"], f"{path}.range"), "style": st}
    if kind in ("merge", "unmerge"):
        o = _obj(data, path, ["type", "range"])
        return {"type": kind, "range": _range(o["range"], f"{path}.range")}
    if kind == "setName":
        o = _obj(data, path, ["type", "name", "ref"])
        name = _text(o["name"], f"{path}.name", 255)
        if not _NAME.fullmatch(name):
            _fail(f"{path}.name is not a valid name")
        ref = None if o["ref"] is None else _text(o["ref"], f"{path}.ref", COLLAB_LIMITS["maxText"])
        return {"type": "setName", "name": name, "ref": ref}
    if kind == "addSheet":
        o = _obj(data, path, ["type", "id", "name", "rows", "cols"])
        return {
            "type": "addSheet",
            "id": _id(o["id"], f"{path}.id"),
            "name": _sheet_name(o["name"], f"{path}.name"),
            "rows": _ids(o["rows"], f"{path}.rows"),
            "cols": _ids(o["cols"], f"{path}.cols"),
        }
    if kind == "removeSheet":
        o = _obj(data, path, ["type", "id"])
        return {"type": "removeSheet", "id": _id(o["id"], f"{path}.id")}
    if kind == "renameSheet":
        o = _obj(data, path, ["type", "id", "name"])
        return {
            "type": "renameSheet",
            "id": _id(o["id"], f"{path}.id"),
            "name": _sheet_name(o["name"], f"{path}.name"),
        }
    if kind == "setNote":
        o = _obj(data, path, ["type", "sheet", "row", "col", "note"])
        note = _nullable(
            o["note"], f"{path}.note", lambda x, p: _text(x, p, COLLAB_LIMITS["maxText"])
        )
        cell = _cell({k: o[k] for k in ("sheet", "row", "col")}, path)
        return {"type": "setNote", **cell, "note": note}
    if kind == "freeze":
        o = _obj(data, path, ["type", "sheet", "rows", "cols"])
        return {
            "type": "freeze",
            "sheet": _id(o["sheet"], f"{path}.sheet"),
            "rows": _count(o["rows"], f"{path}.rows"),
            "cols": _count(o["cols"], f"{path}.cols"),
        }
    if kind in ("resizeCols", "resizeRows"):
        o = _obj(data, path, ["type", "sheet", "sizes"])
        return {
            "type": kind,
            "sheet": _id(o["sheet"], f"{path}.sheet"),
            "sizes": _sizes(o["sizes"], f"{path}.sizes"),
        }
    _fail(f"{path}.type is not a known op")


def _nullable(data: object, path: str, read: Callable[[object, str], T]) -> T | None:
    return None if data is None else read(data, path)


def _message(data: object) -> Json:
    if type(data) is not dict:
        _fail("the message must be an object")
    v = data.get("v")
    if not _is_number(v) or v != COLLAB_VERSION:
        _fail(f"v must be {COLLAB_VERSION}")
    kind = data.get("type")
    if kind == "join":
        o = _obj(data, "join", ["v", "type", "docId", "clientId", "sinceSeq"], ("name",))
        out: Json = {
            "v": 1,
            "type": "join",
            "docId": _id(o["docId"], "docId"),
            "clientId": _id(o["clientId"], "clientId"),
            "sinceSeq": _nullable(o["sinceSeq"], "sinceSeq", _seq),
        }
        if "name" in o:
            out["name"] = _short(o["name"], "name")
        return out
    if kind == "submit":
        o = _obj(data, "submit", ["v", "type", "docId", "clientId", "opId", "baseSeq", "ops"])
        ops = o["ops"]
        if not isinstance(ops, list):
            _fail("ops must be a list")
        if len(ops) > COLLAB_LIMITS["maxOps"]:
            _fail(f"ops has more than {COLLAB_LIMITS['maxOps']} items")
        return {
            "v": 1,
            "type": "submit",
            "docId": _id(o["docId"], "docId"),
            "clientId": _id(o["clientId"], "clientId"),
            "opId": _id(o["opId"], "opId"),
            "baseSeq": _seq(o["baseSeq"], "baseSeq"),
            "ops": [_op(x, f"ops[{i}]") for i, x in enumerate(ops)],
        }
    if kind == "presence":
        o = _obj(data, "presence", ["v", "type", "docId", "cursor", "selection", "editing"])
        return {
            "v": 1,
            "type": "presence",
            "docId": _id(o["docId"], "docId"),
            "cursor": _nullable(o["cursor"], "cursor", _cell),
            "selection": _nullable(o["selection"], "selection", _range),
            "editing": _nullable(o["editing"], "editing", _cell),
        }
    _fail("type is not a known message type")


def parse_client_message(data: object) -> ParseResult:
    """Checks a client message. This is the trust boundary of the collab server.

    It never raises. On success it gives a fresh copy that holds only known keys.
    """
    try:
        return ParseResult(message=_message(data))
    except _Bad as e:
        return ParseResult(error=str(e))
    except Exception:
        # A deep or odd value can raise something else; it is still a bad message.
        return ParseResult(error="the message is not valid")
