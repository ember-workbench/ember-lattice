import { isArray, isBoolean, isNull, isNumber, isString } from '@sindresorhus/is'
import { compareTuples, type SortKey, type Value } from './compare'
import { ProtocolValidationError } from './error'
import type { Row, RowsRequest, RowsResponse } from './types'

/** All the rows of the level of a request, in order, before paging. */
export interface Level {
  rows: Row[]
  sort: SortKey[]
  /** The values of `sort` for a row. */
  tuple: (row: Row) => Value[]
  /** Makes the row of the response. Only the rows of the page need it. */
  project: (row: Row) => Row
}

interface Page {
  from: number
  to: number
  cursor?: NonNullable<RowsResponse['cursor']>
}

type CursorRange = Extract<RowsRequest['range'], { limit: number }>

export function pageOf(range: RowsRequest['range'], level: Level): Page {
  const length = level.rows.length
  if ('start' in range)
    return { from: Math.min(range.start, length), to: Math.min(range.end, length) }

  const [from, to] = cursorBounds(range, level)
  const cursor: Page['cursor'] = {}
  if (to > from) {
    if (to < length) cursor.next = JSON.stringify(level.tuple(level.rows[to - 1]!))
    if (from > 0) cursor.prev = JSON.stringify(level.tuple(level.rows[from]!))
  }
  return { from, to, cursor }
}

function cursorBounds(range: CursorRange, level: Level): [from: number, to: number] {
  const length = level.rows.length
  /** The index of the first row that compares with the cursor as `test` needs. */
  const first = (at: Value[], test: (c: number) => boolean) => {
    const i = level.rows.findIndex(r => test(compareTuples(level.tuple(r), at, level.sort)))
    return i < 0 ? length : i
  }
  if (range.after !== undefined) {
    const from = first(decodeCursor(range.after, level.sort.length, 'after'), c => c > 0)
    return [from, Math.min(from + range.limit, length)]
  }
  if (range.before !== undefined) {
    const to = first(decodeCursor(range.before, level.sort.length, 'before'), c => c >= 0)
    return [Math.max(0, to - range.limit), to]
  }
  return [0, Math.min(range.limit, length)]
}

const isCursorValue = (x: unknown) => isNull(x) || isString(x) || isNumber(x) || isBoolean(x)

/** The reference cursor is the JSON tuple of the sort values of a row. Other servers may use any format. */
function decodeCursor(cursor: string, length: number, k: 'after' | 'before'): Value[] {
  const bad = () =>
    new ProtocolValidationError([{ path: `range.${k}`, code: 'bad_cursor', message: 'bad cursor' }])
  let v: unknown
  try {
    v = JSON.parse(cursor)
  } catch {
    throw bad()
  }
  if (!isArray(v) || v.length !== length || !v.every(isCursorValue)) throw bad()
  return v
}
