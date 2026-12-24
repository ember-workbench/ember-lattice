# @ember-lattice/server

Serve the Lattice wire protocol from Node. The package changes each request into SQL with
[Kysely](https://kysely.dev), and gives the same response as the reference evaluator of
`@ember-lattice/protocol`. It supports Postgres, SQLite and MySQL.

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## Install

```sh
pnpm add @ember-lattice/server @ember-lattice/protocol kysely
```

Also install the driver for your database, for example `pg` or `better-sqlite3`.

## Setup

`createRowsHandler` gives an async function. The function takes the request body (parsed JSON)
and returns a `RowsResponse`. It throws `ProtocolValidationError` when the request is bad.

```ts
import express from 'express'
import { Kysely, PostgresDialect } from 'kysely'
import pg from 'pg'
import { ProtocolValidationError, type AllowList } from '@ember-lattice/protocol'
import { createRowsHandler } from '@ember-lattice/server'

const db = new Kysely<unknown>({
  dialect: new PostgresDialect({
    pool: new pg.Pool({ connectionString: process.env.DATABASE_URL, options: '-c TimeZone=UTC' }),
  }),
})

const columns: AllowList = [
  { name: 'id', type: 'number', sort: true },
  { name: 'name', type: 'string', filter: ['eq', 'contains'], sort: true, search: true },
  { name: 'dept', type: 'string', filter: ['eq', 'in'], sort: true, group: true },
  { name: 'salary', type: 'number', filter: ['gt', 'lt'], aggregate: ['sum', 'avg'] },
]

const rows = createRowsHandler({ db, table: 'people', columns, key: 'id', dialect: 'postgres' })

const app = express()
app.use(express.json({ limit: '100kb' }))
app.post('/people/rows', async (req, res, next) => {
  try {
    res.json(await rows(req.body))
  } catch (e) {
    if (e instanceof ProtocolValidationError) res.status(400).json({ errors: e.errors })
    else next(e)
  }
})
```

With the Node `http` module, read the body, limit its size, call `JSON.parse`, and then call the
handler in the same way. Send HTTP 400 with `{ errors }` for a `ProtocolValidationError`.

Always limit the body size before you parse it. The parser has its own limits (see the protocol
README), but it can only check a body that is already in memory.

## Options

| Option    | Value                                                                         |
| --------- | ----------------------------------------------------------------------------- |
| `db`      | A Kysely instance or a Kysely transaction.                                    |
| `table`   | The table or view name. It can have a schema: `hr.people`.                    |
| `columns` | The allow-list: a list of `ColumnSchema` from `@ember-lattice/protocol`.      |
| `key`     | The unique column that is never null. It is the last sort key.                |
| `dialect` | `'postgres'`, `'sqlite'` or `'mysql'`. It must agree with the Kysely dialect. |

## The allow-list

The allow-list is the trust boundary. A request can only use the columns, filter ops, aggregate
functions, sort, group and search that the allow-list gives.

- Each name must be an identifier (`[A-Za-z_][A-Za-z0-9_]*`). `__proto__`, `constructor` and
  `prototype` are not permitted. `createRowsHandler` throws an error for a bad name or a `key`
  that is not in the list.
- Each request goes through `parseRowsRequest` first. A request that fails the check never
  makes a query.
- Only allow-list names become SQL identifiers, through `sql.id` and `sql.table`. The SQL
  aliases are generated names (`a0`, `k1`, `v2`), so an aggregate `as` never goes into SQL.
- Every value is a bound parameter: filter values, search text, group keys, pivot keys and
  cursor values. The tests read each compiled query and make sure that client strings are
  never in the SQL text.
- The cursor is the JSON list of the sort values of a row. The handler checks each value
  against the type of its sort column before it binds the value. A bad cursor gives the error
  code `bad_cursor`.

## Queries

Each request uses one query for the page. It can also use these queries:

- The pivot keys, when the request has `pivot`. This query also checks the pivot width.
- The grand total, when the request has `aggregate`.
- The count, when the request asks for it, or when the page is the last page. An offset page
  that is not empty and not full gives the count without a query.
- On a cursor page, one `limit 1` query that finds if rows are on the other side of the
  cursor. This makes `cursor.prev` (for `after`) and `cursor.next` (for `before`) exact.

The queries do not run in one transaction. To get one snapshot, give a Kysely transaction as
`db`.

`first` and `last` use `first_value` and `last_value` window functions in a derived table,
in the leaf sort order.

## Dialects

| Item                     | Postgres                 | SQLite                 | MySQL                     |
| ------------------------ | ------------------------ | ---------------------- | ------------------------- |
| Tested                   | Yes (conformance)        | Yes (conformance)      | No: no server in the test |
| String order and compare | `collate "C"`            | `collate binary`       | `collate utf8mb4_bin`     |
| Nulls first and last     | `nulls first/last`       | `nulls first/last`     | `(col is null)` sort item |
| Pivot cells              | `agg(x) filter (where)`  | `agg(case when … end)` | `agg(case when … end)`    |
| Date compare (filters)   | `cast(x as timestamptz)` | `julianday(x)`         | `col` with a UTC param    |
| Boolean values           | `boolean`                | `0` and `1`            | `0` and `1`               |
| `min` and `max` boolean  | cast to `integer`        | native                 | native                    |

Requirements:

- **Postgres: set the session time zone to UTC.** For example, use
  `options: '-c TimeZone=UTC'` in the `pg` pool. The protocol reads a date without a zone as
  UTC. Postgres reads it in the session time zone.
- **Postgres: `date` columns.** By default, `pg` changes a `date` value into a JavaScript
  `Date`. To get the ISO text that the protocol uses, add
  `pg.types.setTypeParser(pg.types.builtins.DATE, v => v)`.
- **Date columns.** Filters and group keys compare dates by time. Sort, keyset, `min` and `max`
  use the stored value. Thus, store each date column in one format: a native date type, or ISO
  8601 text in one form (for example, all `YYYY-MM-DD`).
- **MySQL** needs version 8 (window functions) and a `utf8mb4` column character set. Store dates
  as `DATE` or `DATETIME` in UTC. The MySQL SQL is not tested against a server.
- **Numbers.** `pg` gives `bigint` and `numeric` values as strings. The handler changes the
  values of number columns, `count`, `sum`, `avg` and `$count` into JavaScript numbers. Very
  large integers can lose precision.

## Differences from the reference evaluator

The conformance suite passes on SQLite and on Postgres. A random test (fast-check) also compares
the handler with `evaluate()` over many requests and cursor walks. These differences remain:

- **Text case.** `contains`, `startsWith`, `endsWith` and quick search use `lower()`. SQLite
  `lower()` changes ASCII letters only. JavaScript `toLowerCase()` changes all letters.
- **String order.** Binary collation sorts UTF-8 bytes, which is code point order. The
  evaluator sorts UTF-16 code units. The two orders are different only for characters above
  `U+FFFF` and characters from `U+E000` to `U+FFFF`.
- **Pivot fields.** The handler writes the JSON of the pivot keys after it changes each key into
  a JavaScript value. Postgres sends `float8` text that gives back the same number, so the
  field text agrees with the evaluator.
- **Pivot width.** Each pivot key and value is one SQL column. Before the handler builds the
  pivot SQL, it reads at most `LIMITS.maxPivotValues + 1` distinct pivot keys. If the scope has
  more than `LIMITS.maxPivotValues` (200), the handler throws `ProtocolValidationError` with the
  code `pivot_too_wide`.

## Tests

- `pnpm vitest run packages/server` runs the conformance suite, the security tests and the
  random test on SQLite in memory.
- The Postgres tests run when a server answers at `LATTICE_TEST_PG_URL` (default
  `postgres://localhost:5432/postgres`). If no server answers, they skip. They make a database
  `lattice_test_node_<name>_<pid>` and drop it at the end.
- `LATTICE_PERF=1` also runs a smoke test on one million rows in Postgres.
