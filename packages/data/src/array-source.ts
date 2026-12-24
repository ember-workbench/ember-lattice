// `arrayDataSource`: a DataSource over rows in memory, for tests and demos. The protocol's
// `evaluate` answers each request, so it acts the same as a conforming server.
import {
  evaluate,
  type AllowList,
  type MutateResult,
  type Row as ProtocolRow,
  type RowOp,
  type RowOpResult,
  type Transaction,
} from '@ember-lattice/protocol'
import type { DataSource } from './types.ts'

/** A new row list with the transaction applied: remove, then update in place, then add. */
export function applyTransaction<Row>(
  rows: readonly Row[],
  tx: Transaction<Row>,
  getRowId: (row: Row) => string,
): Row[] {
  const removed = new Set(tx.remove ?? [])
  const updates = new Map((tx.update ?? []).map(row => [getRowId(row), row]))
  const next = rows
    .filter(row => !removed.has(getRowId(row)))
    .map(row => updates.get(getRowId(row)) ?? row)
  const at = Math.min(tx.addIndex ?? next.length, next.length)
  // Not `splice(at, 0, ...add)`: a call takes only about 100,000 arguments.
  return [...next.slice(0, at), ...(tx.add ?? []), ...next.slice(at)]
}

export interface ArrayDataSource<Row> extends DataSource<Row> {
  /** The current rows. */
  readonly rows: readonly Row[]
  /** Apply a transaction and send it to the subscribers, as a server push does. */
  push(tx: Transaction<Row>): void
}

const abortError = () => new DOMException('The request was aborted.', 'AbortError')

/** Adds one op to the transaction, and gives its result. An update changes `byId` too. */
function addOp<Row extends object>(
  op: RowOp<Row>,
  tx: Transaction<Row>,
  byId: Map<string, Row>,
  getRowId: (row: Row) => string,
): RowOpResult<Row> {
  if (op.type === 'add') {
    ;(tx.add ??= []).push(op.row)
    return { status: 'ok', id: getRowId(op.row), row: op.row }
  }
  const row = byId.get(op.id)
  if (!row) return { status: 'error', id: op.id, message: `no row with id ${op.id}` }
  if (op.type === 'remove') {
    ;(tx.remove ??= []).push(op.id)
    return { status: 'ok', id: op.id }
  }
  const next = { ...row, ...op.changes }
  byId.set(op.id, next)
  ;(tx.update ??= []).push(next)
  return { status: 'ok', id: op.id, row: next }
}

export function arrayDataSource<Row extends object>(
  initial: readonly Row[],
  allowList: AllowList,
): ArrayDataSource<Row> {
  const key = allowList.find(c => c.key === true)?.name
  if (!key) throw new Error('arrayDataSource: the allow-list needs one key column')
  let rows = [...initial]
  const listeners = new Set<(tx: Transaction<Row>) => void>()
  const getRowId = (row: Row) => String(Reflect.get(row, key))

  const push = (tx: Transaction<Row>) => {
    rows = applyTransaction(rows, tx, getRowId)
    for (const listener of listeners) listener(tx)
  }

  return {
    capabilities: {
      sort: true,
      filter: true,
      group: true,
      aggregate: true,
      pivot: true,
      tree: allowList.some(c => c.parent === true || c.path === true),
      count: true,
      transactions: true,
      push: true,
    },
    get rows() {
      return rows
    },
    getRowId,
    push,
    getRows(request, signal) {
      if (signal.aborted) return Promise.reject(abortError())
      try {
        // Rows are plain objects, so the protocol's row type fits them.
        const response = evaluate(request, rows as unknown as ProtocolRow[], allowList)
        return Promise.resolve({ ...response, rows: response.rows as unknown as Row[] })
      } catch (error) {
        return Promise.reject(error)
      }
    },
    subscribe(onChange) {
      listeners.add(onChange)
      return () => listeners.delete(onChange)
    },
    mutate(ops: RowOp<Row>[]) {
      const results: RowOpResult<Row>[] = []
      const tx: Transaction<Row> = { v: 1 }
      const byId = new Map(rows.map(row => [getRowId(row), row]))
      for (const op of ops) results.push(addOp(op, tx, byId, getRowId))
      push(tx)
      const result: MutateResult<Row> = { results, transaction: tx }
      return Promise.resolve(result)
    },
  }
}
