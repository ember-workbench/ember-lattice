"""JSON text with the numbers of JavaScript."""

from __future__ import annotations

import json
from decimal import Decimal


def js_json(value: object) -> str:
    """Compact JSON with JavaScript number text, the same as `JSON.stringify`."""
    if isinstance(value, list):
        return "[" + ",".join(js_json(v) for v in value) + "]"
    if isinstance(value, float):
        return _js_float(value)
    return json.dumps(value, ensure_ascii=False)


def _js_float(x: float) -> str:
    """`Number.prototype.toString()` for a finite float."""
    if x == 0:
        return "0"
    if x.is_integer() and abs(x) < 1e21:
        return str(int(x))
    _, digits_t, exp = Decimal(repr(abs(x))).normalize().as_tuple()
    assert isinstance(exp, int)
    digits = "".join(map(str, digits_t))
    return ("-" if x < 0 else "") + _js_digits(digits, len(digits) + exp)


def _js_digits(digits: str, n: int) -> str:
    """The text of the digits with the point after the first `n` digits."""
    if len(digits) <= n <= 21:
        return digits.ljust(n, "0")
    if 0 < n <= 21:
        return digits[:n] + "." + digits[n:]
    if -6 < n <= 0:
        return "0." + "0" * -n + digits
    e = n - 1
    mantissa = digits[0] + ("." + digits[1:] if len(digits) > 1 else "")
    return f"{mantissa}e{'+' if e > 0 else '-'}{abs(e)}"
