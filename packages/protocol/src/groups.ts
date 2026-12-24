import { cell, compareTuples, compareValues, sameKey, type Value } from './compare'
import { ProtocolValidationError } from './error'
import { LIMITS } from './limits'
import { aggregateKey } from './parse'
import type { Aggregate, ColumnType, GroupKey, PivotColumn, Row } from './types'

export type TypeOf = (column: string) => ColumnType
type Entry = [key: string, value: Value]

function aggregate(a: Aggregate, rows: Row[], type: ColumnType): Value {
  if (a.fn === 'first') return rows.length ? cell(rows[0]!, a.column) : null
  if (a.fn === 'last') return rows.length ? cell(rows[rows.length - 1]!, a.column) : null
  const values = rows.map(r => cell(r, a.column)).filter(v => v !== null)
  if (a.fn === 'count') return values.length
  return values.length === 0 ? null : reduceValues(a.fn, values, type)
}

function reduceValues(fn: 'sum' | 'avg' | 'min' | 'max', values: Value[], type: ColumnType): Value {
  if (fn === 'sum' || fn === 'avg') {
    const sum = values.reduce<number>((s, v) => s + (v as number), 0)
    return fn === 'sum' ? sum : sum / values.length
  }
  const sign = fn === 'min' ? -1 : 1
  return values.reduce((best, v) => (compareValues(v, best, type) * sign > 0 ? v : best))
}

export const aggregates = (rows: Row[], list: Aggregate[], type: TypeOf): Entry[] =>
  list.map(a => [aggregateKey(a), aggregate(a, rows, type(a.column))])

/** Distinct values of `columns` in `rows`, in first-seen order, with the rows of each. */
export function groupRows(rows: Row[], columns: string[]): { keys: GroupKey[]; rows: Row[] }[] {
  const map = new Map<string, { keys: GroupKey[]; rows: Row[] }>()
  for (const row of rows) {
    const keys = columns.map(c => cell(row, c) as GroupKey)
    const id = JSON.stringify(keys)
    let g = map.get(id)
    if (!g) map.set(id, (g = { keys, rows: [] }))
    g.rows.push(row)
  }
  return [...map.values()]
}

export interface Pivot {
  columns: PivotColumn[]
  /** The pivot values of the rows of one group. */
  cells: (rows: Row[]) => Entry[]
}

/** Pivot columns: every pivot key in the scope, sorted ascending, nulls last. */
export function pivotOf(
  pivot: { by: string[]; values: Aggregate[] },
  scope: Row[],
  type: TypeOf,
): Pivot {
  const sort = pivot.by.map(c => ({ type: type(c), dir: 'asc' as const, nulls: 'last' as const }))
  const combos = groupRows(scope, pivot.by)
    .map(g => g.keys)
    .sort((a, b) => compareTuples(a, b, sort))
  if (combos.length > LIMITS.maxPivotValues) {
    const message = `${combos.length} distinct pivot values; at most ${LIMITS.maxPivotValues}`
    throw new ProtocolValidationError([{ path: 'pivot', code: 'pivot_too_wide', message }])
  }
  const field = (keys: GroupKey[], value: string) => JSON.stringify([...keys, value])
  return {
    columns: combos.flatMap(keys =>
      pivot.values.map(aggregateKey).map(value => ({ field: field(keys, value), keys, value })),
    ),
    cells: rows =>
      combos.flatMap(keys => {
        const sub = rows.filter(r =>
          pivot.by.every((c, i) => sameKey(cell(r, c), keys[i], type(c))),
        )
        return aggregates(sub, pivot.values, type).map(([k, v]): Entry => [field(keys, k), v])
      }),
  }
}
