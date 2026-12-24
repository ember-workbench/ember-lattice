import { sql, type QueryExecutorProvider } from 'kysely'
import {
  aggregateKey,
  GROUP_COUNT_KEY,
  LIMITS,
  parseRowsRequest,
  ProtocolValidationError,
  type Aggregate,
  type AllowList,
  type PivotColumn,
  type RowsRequest,
  type RowsResponse,
} from '@ember-lattice/protocol'
import { Aggregates } from './rows/aggregates'
import {
  and,
  Columns,
  comma,
  decode,
  id,
  type DbRow,
  type Dialect,
  type SortKey,
  type Sql,
  type Value,
} from './rows/columns'
import { Filter } from './rows/filter'
import { pageOfOne, Pager, type Page, type PagedQuery, type Run } from './rows/page'
import { OUTER, treeLevel, type TreeLevel, type TreeTable } from './rows/tree'

export type { Dialect } from './rows/columns'

export interface RowsHandlerOptions {
  /** A Kysely instance (or a transaction) for the database. */
  db: QueryExecutorProvider
  /** The table or view. Server config, never a client string. */
  table: string
  /** The allow-list: the trust boundary. */
  columns: AllowList
  /** The unique, not-null key column. It is the last sort key, and cursor paging needs it. */
  key: string
  dialect: Dialect
}

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/
const RESERVED = new Set(['__proto__', 'constructor', 'prototype'])

function checkColumns(columns: AllowList, key: string) {
  for (const c of columns) {
    if (!IDENTIFIER.test(c.name) || RESERVED.has(c.name))
      throw new Error(`lattice: bad column name "${c.name}"`)
  }
  if (!columns.some(c => c.name === key))
    throw new Error(`lattice: the key "${key}" is not in the allow-list`)
}

/** The parent column or the path column of tree data, if there is one. */
function treeColumnOf(columns: AllowList, key: string): AllowList[number] | undefined {
  const [column, ...others] = columns.filter(c => c.parent === true || c.path === true)
  if (!column) return undefined
  const keyType = columns.find(c => c.name === key)!.type
  const typesFit =
    (column.parent !== true || column.type === keyType) &&
    (column.path !== true || column.type === 'string')
  if (others.length > 0 || !typesFit)
    throw new Error(
      'lattice: tree data needs one parent column of the key type, or one string path column',
    )
  return column
}

/** Select items, and the reader that gives their values as row entries. */
interface Cells {
  sql: Sql[]
  read(r: DbRow): [string, unknown][]
}

const NO_CELLS: Cells = { sql: [], read: () => [] }

/** The table and its configuration. */
interface Config {
  run: Run
  table: Sql
  key: string
  allowList: AllowList
  columns: Columns
  filter: Filter
  searchColumns: string[]
  tree: TreeTable | undefined
}

function configOf(options: RowsHandlerOptions): Config {
  const { db, key, dialect } = options
  checkColumns(options.columns, key)
  const treeColumn = treeColumnOf(options.columns, key)
  const allowList: AllowList = options.columns.map(c => ({ ...c, key: c.name === key }))
  const columns = new Columns(allowList, dialect)
  const table = sql.table(options.table)
  return {
    run: async q => (await q.execute(db)).rows as DbRow[],
    table,
    key,
    allowList,
    columns,
    filter: new Filter(columns),
    searchColumns: allowList.filter(c => c.search === true && c.type === 'string').map(c => c.name),
    tree: treeColumn && { columns, table, key, column: treeColumn },
  }
}

/** The queries of one request. */
class RequestQueries {
  private readonly aggregates: Aggregates
  /** The request sort, then the key. */
  private readonly leafKeys: SortKey[]
  /** The filter, the search and the group keys. The `$count` of a tree row uses it. */
  private readonly matchScope: Sql
  /** `matchScope`, and the tree level. */
  private readonly scope: Sql
  private readonly tree: TreeLevel | undefined

  constructor(
    private readonly config: Config,
    private readonly req: RowsRequest,
  ) {
    const { columns, key, table } = config
    const conds = this.conditions()
    this.matchScope = and(conds)
    this.tree = req.tree && treeLevel(config.tree!, req.tree.keys)
    this.scope = this.tree ? and([...conds, this.tree.level]) : and(conds)
    this.leafKeys = [
      ...req.sort.map(s => this.sortKey(s.column, s.dir, s.nulls)),
      { ...columns.sortKey(key, 'asc'), notNull: true },
    ]
    this.aggregates = new Aggregates(columns, table, this.leafKeys)
  }

  async respond(): Promise<RowsResponse> {
    const { req } = this
    const pivot = req.pivot && (await this.pivotOf(req.pivot))
    const res: RowsResponse = await this.page(pivot)
    if (pivot) res.pivotColumns = pivot.columns
    if (req.aggregate.length > 0) {
      const t = this.aggregateCells([])
      const rows = await this.config.run(
        sql`select ${comma(t.sql)} from ${this.aggregates.from(this.scope)}`,
      )
      res.total = Object.fromEntries(t.read(rows[0]!))
    }
    return res
  }

  private conditions(): Sql[] {
    const { filter, searchColumns } = this.config
    const { filter: node, search, group } = this.req
    const conds: Sql[] = []
    if (node) conds.push(filter.where(node))
    if (search) conds.push(filter.search(searchColumns, search))
    group.keys.forEach((k, i) => conds.push(filter.same(group.by[i]!, k)))
    return conds
  }

  private sortKey(column: string, dir: 'asc' | 'desc', nulls?: 'first' | 'last'): SortKey {
    const key = this.config.columns.sortKey(column, dir, nulls)
    return { ...key, notNull: column === this.config.key }
  }

  /** The level: group rows, one pivot row, or leaf rows. */
  private page(pivot: Pivot | undefined): Promise<Page> {
    const { by, keys } = this.req.group
    const pager = new Pager(this.config.run, this.config.columns)
    if (keys.length < by.length)
      return pager.page(this.req, this.groupQuery(by[keys.length]!, pivot))
    return pivot ? this.pivotRow(pivot) : pager.page(this.req, this.leafQuery())
  }

  private aggregateCells(partition: string[]): Cells {
    const { aggregates, req } = this
    return {
      sql: req.aggregate.map(
        (a, i) => sql`${aggregates.call(a, partition)} as ${sql.id(`$a${i}`)}`,
      ),
      read: r => req.aggregate.map((a, i) => [aggregateKey(a), aggregates.decode(a, r[`$a${i}`])]),
    }
  }

  /** Reads every pivot key in the scope, ascending, nulls last. */
  private async pivotOf({ by, values }: NonNullable<RowsRequest['pivot']>): Promise<Pivot> {
    const { columns, filter, run, table } = this.config
    const select = comma(by.map((c, i) => sql`${columns.ord(c)} as ${sql.id(`$p${i}`)}`))
    const groupBy = comma(by.map(c => columns.ord(c)))
    const orderBy = columns.orderBy(by.map(c => this.sortKey(c, 'asc')))
    const found = await run(
      sql`select ${select} from ${table} where ${this.scope} group by ${groupBy} order by ${orderBy} limit ${LIMITS.maxPivotValues + 1}`,
    )
    // The pivot width check runs before the pivot SQL is built.
    if (found.length > LIMITS.maxPivotValues) {
      const message = `more than ${LIMITS.maxPivotValues} distinct pivot values`
      throw new ProtocolValidationError([{ path: 'pivot', code: 'pivot_too_wide', message }])
    }
    const keySets = found.map(r => by.map((c, i) => decode(columns.type(c), r[`$p${i}`]) as Value))
    const fields = keySets.flatMap(keys =>
      values.map(aggregate => ({
        aggregate,
        keys,
        name: JSON.stringify([...keys, aggregateKey(aggregate)]),
      })),
    )
    return {
      by,
      fields,
      columns: fields.map(f => ({
        field: f.name,
        keys: f.keys,
        value: aggregateKey(f.aggregate),
      })),
      condition: keys => and(by.map((c, i) => filter.same(c, keys[i] ?? null))),
    }
  }

  private pivotCells(pivot: Pivot | undefined, partition: string[]): Cells {
    if (!pivot) return NO_CELLS
    const { aggregates } = this
    const { by, condition, fields } = pivot
    return {
      sql: fields.map((f, i) => {
        const call = aggregates.call(f.aggregate, [...partition, ...by], condition(f.keys))
        return sql`${call} as ${sql.id(`$v${i}`)}`
      }),
      read: r => fields.map((f, i) => [f.name, aggregates.decode(f.aggregate, r[`$v${i}`])]),
    }
  }

  /** The aggregates, the row count and the pivot values of one group or of all the rows. */
  private summaryCells(pivot: Pivot | undefined, partition: string[]): Cells {
    const t = this.aggregateCells(partition)
    const p = this.pivotCells(pivot, partition)
    return {
      sql: [...t.sql, sql`count(*) as ${sql.id('$n')}`, ...p.sql],
      read: r => [...t.read(r), [GROUP_COUNT_KEY, Number(r['$n'])], ...p.read(r)],
    }
  }

  private async pivotRow(pivot: Pivot): Promise<Page> {
    const cells = this.summaryCells(pivot, [])
    const rows = await this.config.run(
      sql`select ${comma(cells.sql)} from ${this.aggregates.from(this.scope)}`,
    )
    return pageOfOne(this.req, Object.fromEntries(cells.read(rows[0]!)))
  }

  private groupQuery(col: string, pivot: Pivot | undefined): PagedQuery {
    const { columns, table } = this.config
    const s = this.req.sort.find(x => x.column === col)
    const key = columns.sortKey(col, s?.dir ?? 'asc', s?.nulls)
    const cells = this.summaryCells(pivot, [col])
    const keyItem = sql`${columns.ord(col)} as ${sql.id('$k0')}`
    return {
      keys: [key],
      select: extra =>
        sql`select ${comma([keyItem, ...cells.sql])} from ${this.aggregates.from(this.scope)} where ${extra} group by ${columns.ord(col)}`,
      count: extra =>
        sql`select count(*) as ${sql.id('$n')} from (select ${keyItem} from ${table} where ${and([this.scope, extra])} group by ${columns.ord(col)}) as q`,
      toRow: r => Object.fromEntries([[col, decode(key.type, r['$k0'])], ...cells.read(r)]),
    }
  }

  private leafQuery(): PagedQuery {
    const { allowList, columns, key, table } = this.config
    const { leafKeys, matchScope, req, scope, tree } = this
    const names = req.columns ? [...new Set([key, ...req.columns])] : allowList.map(c => c.name)
    const cols = [
      ...names.map((n, i) => sql`${id(n)} as ${sql.id(`$c${i}`)}`),
      ...leafKeys.map((k, i) => sql`${columns.cursorValue(k)} as ${sql.id(`$k${i}`)}`),
      ...(tree ? [sql`${tree.children(matchScope)} as ${sql.id('$t')}`] : []),
    ]
    // A tree level names the outer table, so the `$count` subquery can refer to its key.
    const from = tree ? sql`${table} as ${OUTER}` : table
    return {
      keys: leafKeys,
      select: extra => sql`select ${comma(cols)} from ${from} where ${and([scope, extra])}`,
      count: extra =>
        sql`select count(*) as ${sql.id('$n')} from ${table} where ${and([scope, extra])}`,
      toRow: r =>
        Object.fromEntries([
          ...names.map((n, i) => [n, decode(columns.type(n), r[`$c${i}`])]),
          ...(tree ? [[GROUP_COUNT_KEY, Number(r['$t'])]] : []),
        ]),
    }
  }
}

/** The pivot of a request: its fields, one for each key and each value. */
interface Pivot {
  by: string[]
  fields: { name: string; keys: Value[]; aggregate: Aggregate }[]
  columns: PivotColumn[]
  condition(keys: Value[]): Sql
}

/**
 * Make the handler for one table. It parses each request with `parseRowsRequest`, and throws
 * `ProtocolValidationError` for a bad request or a bad cursor. Every client value is a bound
 * parameter. Only allow-list names (server config) become SQL identifiers, and SQL aliases are
 * generated names.
 */
export function createRowsHandler(
  options: RowsHandlerOptions,
): (input: unknown) => Promise<RowsResponse> {
  const config = configOf(options)
  return async (input: unknown): Promise<RowsResponse> => {
    const parsed = parseRowsRequest(input, config.allowList)
    if (!parsed.ok) throw new ProtocolValidationError(parsed.errors)
    return new RequestQueries(config, parsed.value).respond()
  }
}
