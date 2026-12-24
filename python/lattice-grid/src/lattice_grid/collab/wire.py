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
# Reads a value at a path, or fails.
Read = Callable[[object, str], Any]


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
    return _error_value(data, path)


def _error_value(data: object, path: str) -> Json:
    error = _obj(data, path, ["error"])["error"]
    if not isinstance(error, str) or error not in ERRORS:
        _fail(f"{path}.error is not known")
    return {"error": error}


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


def _style_flag(data: object, path: str) -> bool:
    if not isinstance(data, bool):
        _fail(f"{path} must be a boolean")
    return data


def _word(allowed: tuple[str, ...]) -> Read:
    def read(data: object, path: str) -> str:
        if not isinstance(data, str) or data not in allowed:
            _fail(f"{path} is not known")
        return data

    return read


def _border(data: object, path: str) -> Json:
    b = _obj(data, path, [], _SIDES)
    return {side: _short(v, f"{path}.{side}") for side, v in b.items()}


_STYLE_FIELDS: tuple[tuple[str, Read], ...] = (
    *((flag, _style_flag) for flag in _STYLE_FLAGS),
    ("color", _short),
    ("fill", _short),
    ("align", _word(_ALIGN)),
    ("valign", _word(_VALIGN)),
    ("border", _border),
)


def _style(data: object, path: str) -> Json:
    o = _obj(data, path, [], tuple(key for key, _ in _STYLE_FIELDS))
    return {key: read(o[key], f"{path}.{key}") for key, read in _STYLE_FIELDS if key in o}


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


def _is_finite(size: object) -> bool:
    # A huge int does not fit a float: in JS it is Infinity.
    try:
        return isinstance(size, int | float) and _is_number(size) and math.isfinite(float(size))
    except OverflowError:
        return False


def _sizes(data: object, path: str) -> Json:
    """ID to a size in px, or None. The model clamps and rounds the size."""
    if type(data) is not dict:
        _fail(f"{path} must be an object")
    if len(data) == 0 or len(data) > COLLAB_LIMITS["maxIds"]:
        _fail(f"{path} must have 1 to {COLLAB_LIMITS['maxIds']} sizes")
    for key, size in data.items():
        _id(key, f"{path} key")
        if size is not None and not _is_finite(size):
            _fail(f"{path}.{key} must be a finite number or null")
    return dict(data)


def _long_text(data: object, path: str) -> str:
    return _text(data, path, COLLAB_LIMITS["maxText"])


def _formula(data: object, path: str) -> str:
    f = _long_text(data, path)
    if not f.startswith("=") or utf16_len(f) < 2:
        _fail(f"{path} must start with =")
    return f


def _name(data: object, path: str) -> str:
    name = _text(data, path, 255)
    if not _NAME.fullmatch(name):
        _fail(f"{path} is not a valid name")
    return name


def _nullable(data: object, path: str, read: Callable[[object, str], T]) -> T | None:
    return None if data is None else read(data, path)


def _or_null(read: Read) -> Read:
    return lambda data, path: _nullable(data, path, read)


_CELL: tuple[tuple[str, Read], ...] = (("sheet", _id), ("row", _id), ("col", _id))
_INSERT = (("sheet", _id), ("ids", _ids), ("before", _or_null(_id)))
_DELETE = (("sheet", _id), ("ids", _ids))
_RESIZE = (("sheet", _id), ("sizes", _sizes))

# The fields of each op, in the order in which they are read and written. All are required.
_OPS: dict[str, tuple[tuple[str, Read], ...]] = {
    "insertRows": _INSERT,
    "insertCols": _INSERT,
    "deleteRows": _DELETE,
    "deleteCols": _DELETE,
    "merge": (("range", _range),),
    "unmerge": (("range", _range),),
    "setName": (("name", _name), ("ref", _or_null(_long_text))),
    "addSheet": (("id", _id), ("name", _sheet_name), ("rows", _ids), ("cols", _ids)),
    "removeSheet": (("id", _id),),
    "renameSheet": (("id", _id), ("name", _sheet_name)),
    "freeze": (("sheet", _id), ("rows", _count), ("cols", _count)),
    "resizeCols": _RESIZE,
    "resizeRows": _RESIZE,
}


def _fields(o: Json, path: str, fields: tuple[tuple[str, Read], ...]) -> Json:
    return {key: read(o[key], f"{path}.{key}") for key, read in fields}


def _set_cell(data: Json, path: str) -> Json:
    o = _obj(data, path, ["type", "sheet", "row", "col"], ("value", "formula"))
    optional = tuple((k, r) for k, r in (("value", _value), ("formula", _formula)) if k in o)
    return {"type": "setCell", **_fields(o, path, (*_CELL, *optional))}


def _set_format(data: Json, path: str) -> Json:
    o = _obj(data, path, ["type", "range", "format"])
    fmt = _nullable(o["format"], f"{path}.format", _short)
    return {"type": "setFormat", "range": _range(o["range"], f"{path}.range"), "format": fmt}


def _set_style(data: Json, path: str) -> Json:
    o = _obj(data, path, ["type", "range", "style"])
    style = _nullable(o["style"], f"{path}.style", _style)
    return {"type": "setStyle", "range": _range(o["range"], f"{path}.range"), "style": style}


def _set_note(data: Json, path: str) -> Json:
    o = _obj(data, path, ["type", "sheet", "row", "col", "note"])
    note = _nullable(o["note"], f"{path}.note", _long_text)
    return {"type": "setNote", **_fields(o, path, _CELL), "note": note}


# The ops with an optional field, or with a different read order.
_SPECIAL_OPS: dict[str, Callable[[Json, str], Json]] = {
    "setCell": _set_cell,
    "setFormat": _set_format,
    "setStyle": _set_style,
    "setNote": _set_note,
}


def _op(data: object, path: str) -> Json:
    if type(data) is not dict:
        _fail(f"{path} must be an object")
    kind = data.get("type")
    if not isinstance(kind, str):
        _fail(f"{path}.type is not a known op")
    special = _SPECIAL_OPS.get(kind)
    if special is not None:
        return special(data, path)
    fields = _OPS.get(kind)
    if fields is None:
        _fail(f"{path}.type is not a known op")
    o = _obj(data, path, ["type", *(key for key, _ in fields)])
    return {"type": kind, **_fields(o, path, fields)}


def _op_list(data: object, path: str) -> list[Any]:
    if not isinstance(data, list):
        _fail(f"{path} must be a list")
    if len(data) > COLLAB_LIMITS["maxOps"]:
        _fail(f"{path} has more than {COLLAB_LIMITS['maxOps']} items")
    return data


def _join(data: Json) -> Json:
    o = _obj(data, "join", ["v", "type", "docId", "clientId", "sinceSeq"], ("name",))
    out: Json = {
        "docId": _id(o["docId"], "docId"),
        "clientId": _id(o["clientId"], "clientId"),
        "sinceSeq": _nullable(o["sinceSeq"], "sinceSeq", _seq),
    }
    if "name" in o:
        out["name"] = _short(o["name"], "name")
    return out


def _submit(data: Json) -> Json:
    o = _obj(data, "submit", ["v", "type", "docId", "clientId", "opId", "baseSeq", "ops"])
    # The size of the list is the first check: the error names it before a bad ID.
    ops = _op_list(o["ops"], "ops")
    return {
        "docId": _id(o["docId"], "docId"),
        "clientId": _id(o["clientId"], "clientId"),
        "opId": _id(o["opId"], "opId"),
        "baseSeq": _seq(o["baseSeq"], "baseSeq"),
        "ops": [_op(x, f"ops[{i}]") for i, x in enumerate(ops)],
    }


def _presence(data: Json) -> Json:
    o = _obj(data, "presence", ["v", "type", "docId", "cursor", "selection", "editing"])
    return {
        "docId": _id(o["docId"], "docId"),
        "cursor": _nullable(o["cursor"], "cursor", _cell),
        "selection": _nullable(o["selection"], "selection", _range),
        "editing": _nullable(o["editing"], "editing", _cell),
    }


_MESSAGES: dict[str, Callable[[Json], Json]] = {
    "join": _join,
    "submit": _submit,
    "presence": _presence,
}


def _message(data: object) -> Json:
    if type(data) is not dict:
        _fail("the message must be an object")
    v = data.get("v")
    if not _is_number(v) or v != COLLAB_VERSION:
        _fail(f"v must be {COLLAB_VERSION}")
    kind = data.get("type")
    read = _MESSAGES.get(kind) if isinstance(kind, str) else None
    if read is None:
        _fail("type is not a known message type")
    return {"v": 1, "type": kind, **read(data)}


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
