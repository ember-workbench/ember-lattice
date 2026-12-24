# @ember-lattice/protocol

The Lattice wire protocol, version 1. Plain TypeScript, no framework and no runtime
dependencies, so servers and workers can share it. The design and every rule are in
[ADR 0005](https://ember-workbench.dev/lattice/docs/adr/0005-wire-protocol/index.html).

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## Contents

- Types: `RowsRequest`, `RowsResponse`, `FilterNode`, `RowOp`, `Transaction`, `MutateResult`,
  `ColumnSchema`.
- `parseRowsRequest(input, allowList)`: the trust boundary. Every server calls it first.
- `LIMITS`: the hard limits on a request.
- JSON Schema (draft 2020-12): `rowsRequestSchema`, `rowsResponseSchema`, `rowOpSchema`,
  `transactionSchema`, `mutateResultSchema`.
- `evaluate(request, rows, allowList)`: the reference implementation over rows in memory.
- `matchesFilter(node, row, allowList)`: the row test of `evaluate`. A client filter uses it, so
  the client and the server keep the same rows.
- `conformanceCases()`, `checkCase()`, `compareResponse()`: the conformance suite.
- `fromAgGrid()` and `toAgGrid()`: the AG Grid server-side row model translator.

## A server

```ts
import { parseRowsRequest, type AllowList } from '@ember-lattice/protocol'

const columns: AllowList = [
  { name: 'id', type: 'number', key: true, sort: true },
  { name: 'name', type: 'string', filter: ['eq', 'contains'], sort: true, search: true },
  { name: 'salary', type: 'number', filter: ['gt', 'lt'], aggregate: ['sum', 'avg'] },
]

const result = parseRowsRequest(JSON.parse(body), columns)
if (!result.ok) return reply(400, { errors: result.errors })
// result.value holds only allow-listed columns, ops and functions. Bind every value as a parameter.
```

Limit the request body size before you parse it.

## Limits

| Limit                                        | Value           |
| -------------------------------------------- | --------------- |
| Filter depth                                 | 16              |
| Filter nodes in one tree                     | 256             |
| Items in one list                            | 1000            |
| Sort items                                   | 16              |
| `group.by` and `pivot.by`                    | 16              |
| Rows in one page                             | 10000           |
| String value, search and cursor (characters) | 1024, 256, 4096 |
| Distinct pivot values in the scope           | 200             |

No string in a request can contain U+0000 (error code `bad_string`). A date has a year from
0001 to 9999. The pivot limit depends on the data, so `evaluate` checks it at run time (error
code `pivot_too_wide`). A server counts the distinct pivot values before it builds the SQL.

## Conformance

The suite is in `conformance/cases.v1.json`, which the package ships. It has more than one
dataset: each case names its dataset. The Node server can use
`checkCase(case, handler)`. The Ruby and Python ports read the JSON file and follow these
rules:

- A case with `expected`: send `request`, and compare the response.
- A case with `pages`: send `request`, then send it again with `range.after` set to
  `cursor.next` until `cursor.next` is absent. Compare each page. The last page has `count`.
- A case with `error`: reject the request. One of the errors must have that code.
- Rows come in the same order, with the same keys.
- Numbers match within 1e-9, relative to the larger value.
- Cursor values are opaque. Only the presence of `cursor.next` and `cursor.prev` must match.
- `count`, `total`, `pivotColumns` and `cursor` are present exactly when expected.
- Pivot fields are compact JSON arrays, for example `["east","sum(salary)"]`.

To write the file again after a change to the cases, run
`pnpm --filter @ember-lattice/protocol conformance:export`.

## AG Grid

`fromAgGrid(request, { columns })` translates an AG Grid `IServerSideGetRowsRequest`, with
either filter grammar, into a `RowsRequest`. Give it the allow-list, so it can change string
group keys and set values into numbers and booleans. Then call `parseRowsRequest` on the
result. `toAgGrid(response)` gives the `LoadSuccessParams` for `params.success()`.
