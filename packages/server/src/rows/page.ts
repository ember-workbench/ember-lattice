// Paging (offset or keyset) over a query.
import { sql } from 'kysely'
import type {
  CursorRange,
  OffsetRange,
  Row,
  RowsRequest,
  RowsResponse,
} from '@ember-lattice/protocol'
import {
  decode,
  decodeCursor,
  or,
  type Columns,
  type DbRow,
  type SortKey,
  type Sql,
  type Value,
} from './columns'

export type Run = (q: Sql) => Promise<DbRow[]>
export type Page = Pick<RowsResponse, 'rows' | 'count' | 'cursor'>

/** A query to page: the rows and the count, each with one more condition. */
export interface PagedQuery {
  keys: SortKey[]
  select(extra: Sql): Sql
  count(extra: Sql): Sql
  toRow(r: DbRow): Row
}

const ALL = sql`1 = 1`

function cursorOf(range: CursorRange, keys: SortKey[], after: boolean): Value[] | undefined {
  const cursor = range.after ?? range.before
  return cursor === undefined ? undefined : decodeCursor(cursor, keys, after)
}

/** The cursor of a row: the JSON list of its sort values. No row gives no cursor. */
function cursorAt(side: 'next' | 'prev', keys: SortKey[], row: DbRow | undefined) {
  if (!row) return undefined
  return { [side]: JSON.stringify(keys.map((k, i) => decode(k.type, row[`$k${i}`]))) }
}

export class Pager {
  constructor(
    private readonly run: Run,
    private readonly columns: Columns,
  ) {}

  page(req: RowsRequest, query: PagedQuery): Promise<Page> {
    const wantsCount = req.count === true
    return 'start' in req.range
      ? this.offsetPage(req.range, query, wantsCount)
      : this.cursorPage(req.range, query, wantsCount)
  }

  private async countAll(query: PagedQuery) {
    return Number((await this.run(query.count(ALL)))[0]!['$n'])
  }

  private async offsetPage(
    { start, end }: OffsetRange,
    query: PagedQuery,
    wantsCount: boolean,
  ): Promise<Page> {
    const size = end - start
    const raw = await this.run(
      sql`${query.select(ALL)} order by ${this.columns.orderBy(query.keys)} limit ${size + 1} offset ${start}`,
    )
    const rows = raw.slice(0, size).map(r => query.toRow(r))
    // The last page: the count is known without a query when the page is not empty.
    const isLast = raw.length <= size
    if (isLast && rows.length > 0) return { rows, count: start + rows.length }
    if (isLast && start === 0) return { rows, count: 0 }
    if (isLast || wantsCount) return { rows, count: await this.countAll(query) }
    return { rows }
  }

  private async cursorPage(
    range: CursorRange,
    query: PagedQuery,
    wantsCount: boolean,
  ): Promise<Page> {
    const { keys } = query
    const after = range.before === undefined
    const at = cursorOf(range, keys, after)
    const extra = at ? this.columns.keyset(keys, at, after) : ALL
    const order = after ? this.columns.orderBy(keys) : this.columns.orderByReverse(keys)
    const raw = await this.run(
      sql`${query.select(extra)} order by ${order} limit ${range.limit + 1}`,
    )
    const more = raw.length > range.limit
    const got = raw.slice(0, range.limit)
    if (!after) got.reverse()
    const rows = got.map(r => query.toRow(r))
    const other = await this.hasOtherSide(query, at, after, rows.length > 0)
    const [hasNext, hasPrev] = after ? [more, other] : [other, more]
    const page: Page = {
      rows,
      cursor: {
        ...cursorAt('next', keys, hasNext ? got.at(-1) : undefined),
        ...cursorAt('prev', keys, hasPrev ? got[0] : undefined),
      },
    }
    if (!hasNext || wantsCount) page.count = await this.countAll(query)
    return page
  }

  /** True when rows are at the cursor or past it on its other side. */
  private async hasOtherSide(
    query: PagedQuery,
    at: Value[] | undefined,
    after: boolean,
    hasRows: boolean,
  ): Promise<boolean> {
    // An empty page after a cursor is the last page: nothing reads the other side.
    if (at === undefined || (after && !hasRows)) return false
    const side = or([
      this.columns.keyset(query.keys, at, !after),
      this.columns.equalAll(query.keys, at),
    ])
    return (await this.run(sql`${query.select(side)} limit 1`)).length > 0
  }
}

/** A page of one row, paged as the reference evaluator pages it. */
export function pageOfOne({ range, count }: RowsRequest, row: Row): Page {
  const { has, page, isLast } = 'start' in range ? oneByOffset(range) : oneByCursor(range)
  return {
    rows: has ? [row] : [],
    ...page,
    ...((count === true || isLast) && { count: 1 }),
  }
}

const oneByOffset = ({ start, end }: OffsetRange) => ({
  has: start < 1 && end > 0,
  isLast: end >= 1,
  page: {},
})

function oneByCursor(range: CursorRange) {
  const isLast = range.before === undefined
  // The row has no sort key, so a cursor is an empty list, and it is at the row.
  const at = cursorOf(range, [], isLast)
  return { has: at === undefined, isLast, page: { cursor: {} } }
}
