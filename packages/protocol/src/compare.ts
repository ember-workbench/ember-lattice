import { isBoolean, isNumber, isString } from '@sindresorhus/is'
import type { ColumnType, Row } from './types'

export type Value = unknown

export interface SortKey {
  type: ColumnType
  dir: 'asc' | 'desc'
  nulls: 'first' | 'last'
}

/** A missing field is null. */
export function cell(row: Row, column: string): Value {
  return Object.hasOwn(row, column) ? (row[column] ?? null) : null
}

function dateMs(v: string): number {
  // A date-time without a zone is UTC.
  return Date.parse(/T[^Z+-]*$/.test(v) ? `${v}Z` : v)
}

/** Compare two non-null values of one column type. Strings compare by UTF-16 code unit (binary collation). */
export function compareValues(a: Value, b: Value, type: ColumnType): number {
  if (type === 'date' && isString(a) && isString(b)) return Math.sign(dateMs(a) - dateMs(b))
  if (isNumber(a) && isNumber(b)) return Math.sign(a - b)
  if (isBoolean(a) && isBoolean(b)) return Number(a) - Number(b)
  return compareText(String(a), String(b))
}

function compareText(a: string, b: string): number {
  if (a === b) return 0
  return a < b ? -1 : 1
}

/** Compare two values of a sort key. Nulls go first or last in both directions; `dir` does not flip them. */
function compareByKey(x: Value, y: Value, key: SortKey): number {
  if (x === null || y === null) {
    if (x === y) return 0
    return (x === null) === (key.nulls === 'first') ? -1 : 1
  }
  const c = compareValues(x, y, key.type)
  return key.dir === 'asc' ? c : -c
}

export function compareTuples(a: Value[], b: Value[], keys: SortKey[]): number {
  for (let i = 0; i < keys.length; i++) {
    const c = compareByKey(a[i] ?? null, b[i] ?? null, keys[i]!)
    if (c !== 0) return c
  }
  return 0
}

export function sameKey(a: Value, b: Value, type: ColumnType): boolean {
  return a === null || b === null ? a === b : compareValues(a, b, type) === 0
}
