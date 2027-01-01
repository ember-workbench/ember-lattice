"""S6: run the shared fixture on the WASI shim with wasmtime-py.

Run: .venv/bin/python -I s6/python_run.py
"""

import hashlib
import json
import pathlib
import platform
import time

import wasmtime

HERE = pathlib.Path(__file__).resolve().parent
fx = json.loads((HERE / "fixture.json").read_text())

t0 = time.perf_counter()
engine = wasmtime.Engine()
linker = wasmtime.Linker(engine)
linker.define_wasi()
store = wasmtime.Store(engine)
store.set_wasi(wasmtime.WasiConfig())
module = wasmtime.Module.from_file(
    engine,
    str(HERE.parents[2] / "wasm/ironcalc-wasi/target/wasm32-wasip1/release/ironcalc_wasi.wasm"),
)
inst = linker.instantiate(store, module)
load_ms = (time.perf_counter() - t0) * 1000
x = inst.exports(store)
mem = x["memory"]


def with_str(s, fn):
    b = s.encode("utf-8")
    p = x["ic_alloc"](store, len(b))
    mem.write(store, b, p)
    try:
        return fn(p, len(b))
    finally:
        x["ic_free"](store, p, len(b))


def take_str(packed):
    packed &= 0xFFFFFFFFFFFFFFFF  # wasmtime-py gives i64 as a signed int
    ptr, n = packed >> 32, packed & 0xFFFFFFFF
    s = mem.read(store, ptr, ptr + n).decode("utf-8")
    x["ic_free"](store, ptr, n)
    return s


def ok(rc, what):
    if rc != 0:
        raise RuntimeError(f"{what}: rc={rc} {take_str(x['ic_last_error'](store))}")


def set_cell(s, r, c, v):
    ok(with_str(v, lambda p, n: x["ic_set"](store, h, s + 1, r, c, p, n)), f"set {s},{r},{c}")


def define_name(name, f):
    def define(np, nl):
        return with_str(f, lambda fp, fl: x["ic_define_name"](store, h, np, nl, fp, fl))

    ok(with_str(name, define), f"name {name}")


h = x["ic_new"](store)
for s in fx["sheets"]:
    ok(with_str(s, lambda p, n: x["ic_add_sheet"](store, h, p, n)), f"add {s}")
for name, f in fx["names"]:
    define_name(name, f)
for s, r, c, v in fx["cells"]:
    set_cell(s, r, c, v)
g = fx["generated"]
for r in range(1, g["rows"] + 1):
    set_cell(g["sheet"], r, g["col"], g["formula"])
t1 = time.perf_counter()
ok(x["ic_evaluate"](store, h), "eval")
eval_ms = (time.perf_counter() - t1) * 1000


def read(cells):
    return [
        [
            s,
            r,
            c,
            take_str(x["ic_get"](store, h, s + 1, r, c)),
            take_str(x["ic_get_raw"](store, h, s + 1, r, c)),
        ]
        for s, r, c, _ in cells
    ]


before = read(fx["expect"])
raws = [
    take_str(x["ic_get_raw"](store, h, g["sheet"] + 1, r, g["col"]))
    for r in range(1, g["rows"] + 1)
]
sha = hashlib.sha256("\n".join(raws).encode()).hexdigest()
es, er, ec, ev = fx["edit"]
set_cell(es, er, ec, ev)
ok(x["ic_evaluate"](store, h), "eval2")
after = read(fx["expectAfterEdit"])
out = {
    "host": f"python {platform.python_version()} wasmtime-py 51.0.0",
    "loadMs": round(load_ms, 1),
    "evalMs": round(eval_ms, 1),
    "generatedSha256": sha,
    "before": before,
    "after": after,
}
(HERE.parent / "results/s6-python.json").write_text(json.dumps(out, indent=1))
print(json.dumps({**out, "before": len(before), "after": len(after)}))
