# lattice-grid (Python)

The Python server for the Lattice wire protocol, version 1. It reads a grid request, checks it
against an allow-list, and answers it with SQLAlchemy 2 Core. The protocol and its rules are in
[ADR 0005](https://ember-workbench.dev/lattice/docs/adr/0005-wire-protocol/index.html).

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## Install

```bash
pip install "lattice-grid[sqlalchemy]"   # SQLAlchemy only
pip install "lattice-grid[postgres]"     # SQLAlchemy and psycopg
```

The parser has no dependencies. Python 3.11 or later.

## The parser

`parse_rows_request(data, columns)` is the trust boundary. It is a port of the TypeScript
`parseRowsRequest`, with the same limits, error codes, paths and messages. It never raises. It
returns a `ParseResult`: `value` is a frozen `RowsRequest`, or `errors` holds the issues.

```python
from lattice_grid import parse_rows_request

result = parse_rows_request(json.loads(body), columns)
if not result.ok:
    return 400, {"errors": [e.to_dict() for e in result.errors]}
```

Limit the request body size before you parse it.

## The SQLAlchemy query

```python
import sqlalchemy as sa
from lattice_grid.sqlalchemy import RowsQuery

columns = [
    {"name": "id", "type": "number", "key": True, "sort": True},
    {"name": "name", "type": "string", "filter": ["eq", "contains"], "sort": True, "search": True},
    {"name": "dept", "type": "string", "group": True, "aggregate": ["count"]},
    {"name": "salary", "type": "number", "filter": ["gt", "lt"], "aggregate": ["sum", "avg"]},
]
people = RowsQuery(people_table, columns=columns)

with engine.connect() as conn:
    body = people.respond(json.loads(request_body), conn)
status = 400 if "errors" in body else 200
```

- The source is a `Table` or a `Select`. Use a `Select` to limit the rows that a user can see.
- `columns` is the allow-list, with the same shape as the TypeScript `ColumnSchema`. Each name
  must be a column of the source.
- `key="id"` names the row id column. Cursor paging needs a key.
- `RowsQuery(...)(data, conn)` returns the response dict, and raises
  `ProtocolValidationError` for a bad request or a bad cursor.
- `RowsQuery.respond(data, conn)` returns the HTTP body: the response, or `{"errors": [...]}`.
  It does not need a web framework.

The query does filters, quick search, sort with null order, group rows with aggregates and
`$count`, leaf rows under group keys, pivot, offset and cursor paging, `count` and the grand
total. Postgres uses `FILTER (WHERE ...)` for pivot cells. Other databases use `CASE`.

### Security

- Only allow-listed column names go into SQL, as SQLAlchemy columns.
- Every client value is a bound parameter: filter values, group keys, search text and cursor
  values. The query never uses `text()`.
- Every SQL label is a name that the query makes (`c0`, `a1`, `p2`). An aggregate `as` never
  goes into SQL.
- The query checks each cursor value against the type of its sort column.
- The parser rejects every string that holds U+0000 (`bad_string`). Postgres cannot store it.
- Before it builds the pivot SQL, the query counts the distinct `pivot.by` values. When there
  are more than 200, it rejects the request with `pivot_too_wide`.

### Database rules

- Strings sort in binary order: `COLLATE "C"` on Postgres, `BINARY` on SQLite, `utf8mb4_bin`
  on MySQL. On MySQL, `eq`, `in` and groups use the collation of the column. Use a binary
  collation on the column to make `eq` case-sensitive. The tests do not run on MySQL yet.
- SQLite must be version 3.30 or later, for `NULLS LAST`.
- Nulls are last by default, in both directions. MySQL does not have `NULLS LAST`, so the query
  sorts by `col IS NULL` first.
- `contains`, `startsWith` and `endsWith` ignore case, and `%`, `_` and `\` are literal.
- Use a `Date` or `DateTime` column for a `date` protocol column. On a `Date` column, a date-time
  value that is not midnight UTC gets the correct bounds (for example, `gte 2021-11-30T12:00Z`
  is `>= 2021-12-01`). A naive `DateTime` column holds UTC.

## Django

There is no `QuerySet` adapter yet. A thin adapter must compile a `QuerySet` into SQLAlchemy, or
it must use a second query engine on the Django ORM that also passes the conformance suite.
Django apps use the SQLAlchemy path. Make a SQLAlchemy engine with the database settings of the
Django app. Then make a `Table` with the columns of the model:

```python
table = sa.Table(Person._meta.db_table, sa.MetaData(), autoload_with=engine)
```

## The collab server

`lattice_grid.collab` is a port of the Node op log server (`createDocServer`, ADR 0016). It has
the same wire format, the same limits and error messages, and the same conflict rules. The
tests compare it with the Node server on a shared fixture.

```python
from lattice_grid.collab import DocServer, MemoryStore
from lattice_grid.collab.asgi import CollabWebSocket
from lattice_grid.collab.ironcalc import IronCalcEngine

server = DocServer(store=MemoryStore(), engine=IronCalcEngine)
await server.create("d1", {"sheets": [...]})
app = CollabWebSocket(server, max_bytes=1_000_000)  # a plain ASGI app
```

- `parse_client_message(data)` is the trust boundary. It never raises.
- `DocServer.connect(send)` gives a `Connection`. Call `receive(message)` for each message, in
  order, and `close()` at the end. `send` gets each server message as a dict.
- `CollabStore` is a protocol with async methods. `MemoryStore` is for tests and one process.
- `CollabWebSocket` is an ASGI app for the `websocket` scope. Mount it in Starlette with
  `WebSocketRoute("/collab", app)`. Authenticate the socket before it gets to the app: the
  server trusts the client ID of the join.

### The formula engine

`IronCalcEngine` runs the IronCalc WASI module of ADR 0007 and ADR 0020 with `wasmtime`.
Install the `collab` extra. The wheel has the module. The engine finds it in this order:

1. `IronCalcEngine(wasm=path_or_bytes)`.
2. The `LATTICE_IRONCALC_WASM` environment variable.
3. The file `lattice_grid/collab/ironcalc.wasm` in the package.

The process compiles the module one time (about 1 s). The engine keeps the workbook between
submits and applies each submit with one `ic_apply_batch` call: about 5 ms for each submit at
10,000 cells. The recalc runs in the event loop.

To make the shared fixture again after a change to the Node server, run this command from the
repo root:

```bash
volta run --node 24.11.1 node python/lattice-grid/tests/fixtures/collab_fixture.mjs
```

## Checks

The collab tests need the IronCalc module. Build it first; the tests find it in `target/`. The
sdist and wheel builds need the module in the package, so copy it there, as CI does:

```bash
(cd ../../wasm/ironcalc-wasi && cargo build --release --target wasm32-wasip1)
cp ../../wasm/ironcalc-wasi/target/wasm32-wasip1/release/ironcalc_wasi.wasm src/lattice_grid/collab/ironcalc.wasm
python3.11 -m venv .venv
.venv/bin/pip install -e '.[collab]' sqlalchemy "psycopg[binary]" pytest hypothesis ruff mypy build
.venv/bin/ruff check
.venv/bin/ruff format --check
.venv/bin/mypy
.venv/bin/pytest
.venv/bin/python -m build
```

The tests run every case of `packages/protocol/conformance/cases.v1.json` on SQLite. To run
them on Postgres also, set `LATTICE_TEST_POSTGRES_URL`. The database name must start with
`lattice_test_py`. The tests make that database and drop it after the run.

```bash
LATTICE_TEST_POSTGRES_URL='postgresql+psycopg://user@/lattice_test_py?host=/tmp' .venv/bin/pytest
```
