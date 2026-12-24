import { isArray, isBoolean, isNull, isNumber, isSafeInteger, isString } from '@sindresorhus/is'
import { sql, type QueryExecutorProvider, type RawBuilder } from 'kysely'
import {
  aggregateKey,
  GROUP_COUNT_KEY,
  LIMITS,
  parseRowsRequest,
  ProtocolValidationError,
  type Aggregate,
  type AllowList,
  type ColumnType,
  type FilterLeaf,
  type FilterNode,
  type PivotColumn,
  type Row,
  type RowsRequest,
  type RowsResponse,
  type Scalar,
  TREE_PATH_SEPARATOR,
} from '@ember-lattice/protocol'

export type Dialect = 'postgres' | 'sqlite' | 'mysql'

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

type Sql = RawBuilder<unknown>
type DbRow = Record<string, unknown>
type Value = Scalar | null

interface SortKey {
  column: string
  type: ColumnType
  dir: 'asc' | 'desc'
  nulls: 'first' | 'last'
  /** The key column: never null, so the keyset needs no null branch (an index can serve it). */
  notNull: boolean
}

/** The alias of the outer table of a tree level. */
const OUTER = sql.id('$to')
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/
const RESERVED = new Set(['__proto__', 'constructor', 'prototype'])

const and = (xs: Sql[]): Sql => (xs.length ? sql`(${sql.join(xs, sql` and `)})` : sql`1 = 1`)
const or = (xs: Sql[]): Sql => (xs.length ? sql`(${sql.join(xs, sql` or `)})` : sql`1 = 0`)
const comma = (xs: Sql[]): Sql => sql.join(xs)

/** A date-time without a zone is UTC, as in the reference evaluator. */
function utcIso(v: string): string {
  return new Date(Date.parse(/T[^Z+-]*$/.test(v) ? `${v}Z` : v)).toISOString()
}

/** A decoded cursor value fits the type of its sort column. */
function scalarOk(t: ColumnType, v: unknown): boolean {
  if (isNull(v)) return true
  if (t === 'number') return isNumber(v) && Number.isFinite(v)
  if (t === 'boolean') return isBoolean(v)
  return isString(v) && (t === 'string' || !Number.isNaN(Date.parse(v)))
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
  const { db, dialect } = options
  for (const c of options.columns) {
    if (!IDENTIFIER.test(c.name) || RESERVED.has(c.name))
      throw new Error(`lattice: bad column name "${c.name}"`)
  }
  if (!options.columns.some(c => c.name === options.key))
    throw new Error(`lattice: the key "${options.key}" is not in the allow-list`)
  const treeColumns = options.columns.filter(c => c.parent === true || c.path === true)
  const treeColumn = treeColumns[0]
  const keyType = options.columns.find(c => c.name === options.key)!.type
  if (
    treeColumns.length > 1 ||
    (treeColumn?.parent === true && treeColumn.type !== keyType) ||
    (treeColumn?.path === true && treeColumn.type !== 'string')
  )
    throw new Error(
      'lattice: tree data needs one parent column of the key type, or one string path column',
    )
  const allowList: AllowList = options.columns.map(c => ({ ...c, key: c.name === options.key }))
  const types = new Map(allowList.map(c => [c.name, c.type]))
  const type = (c: string) => types.get(c)!
  const searchColumns = allowList.filter(c => c.search === true && c.type === 'string')
  const table = sql.table(options.table)
  const pg = dialect === 'postgres'
  const mysql = dialect === 'mysql'
  const run = async (q: Sql): Promise<DbRow[]> => (await q.execute(db)).rows as DbRow[]

  // Values: always bound parameters.
  const dateExpr = (x: Sql): Sql =>
    pg ? sql`cast(${x} as timestamptz)` : mysql ? x : sql`julianday(${x})`
  const param = (v: Scalar): Sql => {
    if (isBoolean(v)) return pg ? sql`${v}` : sql`${Number(v)}`
    // Postgres takes the parameter type from the column, and a fraction does not fit an int.
    if (pg && isNumber(v) && !isSafeInteger(v)) return sql`cast(${v} as double precision)`
    return sql`${v}`
  }
  const dateParam = (v: string): Sql => {
    const iso = utcIso(v)
    return dateExpr(sql`${mysql ? iso.replace('T', ' ').replace('Z', '') : iso}`)
  }
  const decode = (t: ColumnType, v: unknown): unknown => {
    if (v === null || v === undefined) return null
    if (t === 'number') return Number(v)
    if (t === 'boolean') return Boolean(Number(v))
    return v
  }

  // Columns.
  const id = (c: string): Sql => sql.id(c)
  /** The column in binary collation, for sort, group, keyset and min/max. */
  const ord = (c: string): Sql => {
    if (type(c) !== 'string') return id(c)
    if (pg) return sql`${id(c)} collate "C"`
    return mysql ? sql`${id(c)} collate utf8mb4_bin` : sql`${id(c)} collate binary`
  }
  const orderItem = (k: SortKey): Sql => {
    const dir = k.dir === 'desc' ? sql`desc` : sql`asc`
    const e = ord(k.column)
    if (mysql) return sql`(${e} is null) ${k.nulls === 'first' ? sql`desc` : sql`asc`}, ${e} ${dir}`
    return sql`${e} ${dir} ${k.nulls === 'first' ? sql`nulls first` : sql`nulls last`}`
  }
  /** A sort value for the cursor. `pg` cuts a timestamp to milliseconds, so it comes as ISO text. */
  const cursorValue = (k: SortKey): Sql =>
    pg && k.type === 'date' ? sql`to_json(${id(k.column)}) #>> '{}'` : id(k.column)
  const orderBy = (keys: SortKey[]): Sql => comma(keys.map(orderItem))
  const flip = (k: SortKey): SortKey => ({
    ...k,
    dir: k.dir === 'asc' ? 'desc' : 'asc',
    nulls: k.nulls === 'first' ? 'last' : 'first',
  })

  // Filter.
  const like = (c: string, pattern: Sql): Sql =>
    mysql ? sql`lower(${id(c)}) like ${pattern}` : sql`lower(${id(c)}) like ${pattern} escape '\\'`
  const esc = (v: Scalar) =>
    String(v)
      .toLowerCase()
      .replace(/[\\%_]/g, '\\$&')
  const where = (node: FilterNode): Sql => {
    if (node.op === 'and') return and(node.nodes.map(where))
    if (node.op === 'or') return or(node.nodes.map(where))
    if (node.op === 'not') return sql`not ${where(node.node)}`
    return leaf(node)
  }
  const leaf = (node: FilterLeaf): Sql => {
    const c = node.column
    const t = type(c)
    const blank =
      t === 'string' ? sql`(${id(c)} is null or ${id(c)} = '')` : sql`(${id(c)} is null)`
    const lhs = t === 'date' ? dateExpr(id(c)) : ord(c)
    const p = (v: Scalar): Sql => (t === 'date' && isString(v) ? dateParam(v) : param(v))
    switch (node.op) {
      case 'blank':
        return blank
      case 'notBlank':
        return sql`not ${blank}`
      case 'contains':
        return like(c, sql`${`%${esc(node.value)}%`}`)
      case 'startsWith':
        return like(c, sql`${`${esc(node.value)}%`}`)
      case 'endsWith':
        return like(c, sql`${`%${esc(node.value)}`}`)
      case 'eq':
        return sql`${lhs} = ${p(node.value)}`
      case 'ne':
        return sql`${lhs} <> ${p(node.value)}`
      case 'lt':
        return sql`${lhs} < ${p(node.value)}`
      case 'lte':
        return sql`${lhs} <= ${p(node.value)}`
      case 'gt':
        return sql`${lhs} > ${p(node.value)}`
      case 'gte':
        return sql`${lhs} >= ${p(node.value)}`
      case 'in':
        return sql`${lhs} in (${comma(node.value.map(p))})`
      case 'notIn':
        return sql`${lhs} not in (${comma(node.value.map(p))})`
      case 'between':
        return sql`(${lhs} between ${p(node.value[0])} and ${p(node.value[1])})`
      case 'inRange':
        return sql`(${lhs} >= ${p(node.value[0])} and ${lhs} < ${p(node.value[1])})`
    }
  }
  /** The value equals `v`, or both are null. Group keys and pivot keys. */
  const same = (c: string, v: Value): Sql =>
    v === null ? sql`${id(c)} is null` : leaf({ column: c, op: 'eq', value: v })

  // Keyset: the rows whose sort tuple is after (or before) the cursor tuple.
  const keyset = (keys: SortKey[], at: Value[], after: boolean): Sql => {
    const branches = keys.map((k, i) => {
      const e = ord(k.column)
      const v = at[i] ?? null
      const nullsAhead = (k.nulls === 'last') === after
      let step: Sql | undefined
      // Past a null, only the non-null values remain, and only when the nulls are behind.
      if (v === null) step = nullsAhead ? undefined : sql`${e} is not null`
      else {
        const gt = (k.dir === 'asc') === after
        const cmp = gt ? sql`${e} > ${param(v)}` : sql`${e} < ${param(v)}`
        step = nullsAhead && !k.notNull ? sql`(${cmp} or ${e} is null)` : cmp
      }
      return step && and([...keys.slice(0, i).map((p, j) => equal(p, at[j] ?? null)), step])
    })
    return or(branches.filter(b => b !== undefined))
  }
  const equal = (k: SortKey, v: Value): Sql =>
    v === null ? sql`${ord(k.column)} is null` : sql`${ord(k.column)} = ${param(v)}`

  // Aggregates over the derived table `s`. `first` and `last` read a window column.
  const aggregates = (leafKeys: SortKey[]) => {
    const windows: Sql[] = []
    const input = (c: string): Sql =>
      // Postgres has no min or max on boolean.
      pg && type(c) === 'boolean' ? sql`cast(${id(c)} as integer)` : id(c)
    const agg = (a: Aggregate, partition: string[], cond?: Sql): Sql => {
      let fn: (x: Sql) => Sql
      let x: Sql
      if (a.fn === 'first' || a.fn === 'last') {
        const alias = sql.id(`$w${windows.length}`)
        const over = sql`over (${partition.length ? sql`partition by ${comma(partition.map(ord))} ` : sql``}order by ${orderBy(leafKeys)} rows between unbounded preceding and unbounded following)`
        const value = input(a.column)
        windows.push(
          a.fn === 'first'
            ? sql`first_value(${value}) ${over} as ${alias}`
            : sql`last_value(${value}) ${over} as ${alias}`,
        )
        // Every row of the partition has the same value: min picks it.
        fn = v => sql`min(${v})`
        x = alias
      } else {
        x =
          a.fn === 'min' || a.fn === 'max'
            ? type(a.column) === 'string'
              ? ord(a.column)
              : input(a.column)
            : id(a.column)
        fn = {
          sum: (v: Sql) => sql`sum(${v})`,
          avg: (v: Sql) => sql`avg(${v})`,
          min: (v: Sql) => sql`min(${v})`,
          max: (v: Sql) => sql`max(${v})`,
          count: (v: Sql) => sql`count(${v})`,
        }[a.fn]
      }
      if (!cond) return fn(x)
      return pg ? sql`${fn(x)} filter (where ${cond})` : fn(sql`case when ${cond} then ${x} end`)
    }
    const decodeAgg = (a: Aggregate, v: unknown) =>
      decode(a.fn === 'sum' || a.fn === 'avg' || a.fn === 'count' ? 'number' : type(a.column), v)
    /** `select *, windows from table where scope`, after every `agg` call. */
    const from = (scope: Sql): Sql =>
      sql`(select *${windows.length ? sql`, ${comma(windows)}` : sql``} from ${table} where ${scope}) as s`
    return { agg, decodeAgg, from }
  }

  return async (input: unknown): Promise<RowsResponse> => {
    const parsed = parseRowsRequest(input, allowList)
    if (!parsed.ok) throw new ProtocolValidationError(parsed.errors)
    const req = parsed.value
    const { by, keys } = req.group

    // 1. The scope: filter, quick search and group keys.
    const conds: Sql[] = []
    if (req.filter) conds.push(where(req.filter))
    if (req.search) {
      const pattern = sql`${`%${esc(req.search)}%`}`
      conds.push(or(searchColumns.map(c => like(c.name, pattern))))
    }
    keys.forEach((k, i) => conds.push(same(by[i]!, k)))
    // The filter and the search without the tree level: the `$count` of a tree row uses them.
    const matchScope = and(conds)
    const tree = req.tree ? treeLevel(req.tree.keys) : undefined
    if (tree) conds.push(tree.level)
    const scope = and(conds)

    // 2. The leaf sort: the request sort, then the key.
    const sortKey = (column: string, dir: 'asc' | 'desc', nulls?: 'first' | 'last'): SortKey => ({
      column,
      type: type(column),
      dir,
      nulls: nulls ?? 'last',
      notNull: column === options.key,
    })
    const leafKeys = [
      ...req.sort.map(s => sortKey(s.column, s.dir, s.nulls)),
      sortKey(options.key, 'asc'),
    ]

    // 3. Pivot columns: every pivot key in the scope, ascending, nulls last.
    const A = aggregates(leafKeys)
    let pivotColumns: PivotColumn[] | undefined
    let pivotCells: (partition: string[]) => {
      sql: Sql[]
      read: (r: DbRow) => [string, unknown][]
    } = () => ({ sql: [], read: () => [] })
    if (req.pivot) {
      const pivot = req.pivot
      const pkeys = pivot.by.map(c => sortKey(c, 'asc'))
      const combos = (
        await run(
          sql`select ${comma(pivot.by.map((c, i) => sql`${ord(c)} as ${sql.id(`$p${i}`)}`))} from ${table} where ${scope} group by ${comma(pivot.by.map(ord))} order by ${orderBy(pkeys)} limit ${LIMITS.maxPivotValues + 1}`,
        )
      ).map(r => pivot.by.map((c, i) => decode(type(c), r[`$p${i}`]) as Value))
      // The pivot width check runs before the pivot SQL is built.
      if (combos.length > LIMITS.maxPivotValues) {
        const message = `more than ${LIMITS.maxPivotValues} distinct pivot values`
        throw new ProtocolValidationError([{ path: 'pivot', code: 'pivot_too_wide', message }])
      }
      const field = (k: Value[], v: Aggregate) => JSON.stringify([...k, aggregateKey(v)])
      pivotColumns = combos.flatMap(k =>
        pivot.values.map(v => ({ field: field(k, v), keys: k, value: aggregateKey(v) })),
      )
      pivotCells = partition => {
        const cells = combos.flatMap(k =>
          pivot.values.map(v => ({
            name: field(k, v),
            v,
            sql: A.agg(
              v,
              [...partition, ...pivot.by],
              and(pivot.by.map((c, i) => same(c, k[i] ?? null))),
            ),
          })),
        )
        return {
          sql: cells.map((c, i) => sql`${c.sql} as ${sql.id(`$v${i}`)}`),
          read: r => cells.map((c, i) => [c.name, A.decodeAgg(c.v, r[`$v${i}`])]),
        }
      }
    }
    const aggCols = (partition: string[]) => {
      const list = req.aggregate.map(a => A.agg(a, partition))
      return {
        sql: list.map((x, i) => sql`${x} as ${sql.id(`$a${i}`)}`),
        read: (r: DbRow) =>
          req.aggregate.map(
            (a, i) => [aggregateKey(a), A.decodeAgg(a, r[`$a${i}`])] as [string, unknown],
          ),
      }
    }

    // 4. The level: group rows, one pivot row, or leaf rows.
    const res: RowsResponse = { rows: [] }

    if (keys.length >= by.length && req.pivot) {
      const t = aggCols([])
      const p = pivotCells([])
      const r = (
        await run(
          sql`select ${comma([...t.sql, sql`count(*) as ${sql.id('$n')}`, ...p.sql])} from ${A.from(scope)}`,
        )
      )[0]!
      const row = Object.fromEntries([
        ...t.read(r),
        [GROUP_COUNT_KEY, Number(r['$n'])],
        ...p.read(r),
      ])
      pageOne(res, req, row)
    } else {
      let page: Paged
      if (keys.length < by.length) {
        const col = by[keys.length]!
        const s = req.sort.find(x => x.column === col)
        const k = sortKey(col, s?.dir ?? 'asc', s?.nulls)
        k.notNull = false
        const t = aggCols([col])
        const p = pivotCells([col])
        const select = (extra: Sql) =>
          sql`select ${comma([sql`${ord(col)} as ${sql.id('$k0')}`, ...t.sql, sql`count(*) as ${sql.id('$n')}`, ...p.sql])} from ${A.from(scope)} where ${extra} group by ${ord(col)}`
        page = await paged(
          req,
          [k],
          select,
          extra =>
            sql`select count(*) as ${sql.id('$n')} from (select ${ord(col)} as ${sql.id('$k0')} from ${table} where ${and([scope, extra])} group by ${ord(col)}) as q`,
          r =>
            Object.fromEntries([
              [col, decode(k.type, r['$k0'])],
              ...t.read(r),
              [GROUP_COUNT_KEY, Number(r['$n'])],
              ...p.read(r),
            ]),
        )
      } else {
        const names = req.columns
          ? [...new Set([options.key, ...req.columns])]
          : allowList.map(c => c.name)
        const cols = [
          ...names.map((n, i) => sql`${id(n)} as ${sql.id(`$c${i}`)}`),
          ...leafKeys.map((k, i) => sql`${cursorValue(k)} as ${sql.id(`$k${i}`)}`),
          ...(tree ? [sql`${tree.children(matchScope)} as ${sql.id('$t')}`] : []),
        ]
        // A tree level names the outer table, so the `$count` subquery can refer to its key.
        const from = tree ? sql`${table} as ${OUTER}` : table
        page = await paged(
          req,
          leafKeys,
          extra => sql`select ${comma(cols)} from ${from} where ${and([scope, extra])}`,
          extra =>
            sql`select count(*) as ${sql.id('$n')} from ${table} where ${and([scope, extra])}`,
          r =>
            Object.fromEntries([
              ...names.map((n, i) => [n, decode(type(n), r[`$c${i}`])]),
              ...(tree ? [[GROUP_COUNT_KEY, Number(r['$t'])]] : []),
            ]),
        )
      }
      Object.assign(res, page)
    }

    if (pivotColumns) res.pivotColumns = pivotColumns
    if (req.aggregate.length > 0) {
      const t = aggCols([])
      const r = await run(sql`select ${comma(t.sql)} from ${A.from(scope)}`)
      res.total = Object.fromEntries(t.read(r[0]!))
    }
    return res
  }

  /**
   * Tree data (ADR 0022). `level` keeps the rows of the level. A parent column also needs each key
   * to be a child of the key before it: flat `exists` tests, one for each key, with no recursion.
   * `children` is the correlated count of the child rows that match `match` (the filter and the
   * search). Its unqualified names refer to the inner table.
   */
  function treeLevel(keys: Scalar[]): { level: Sql; children: (match: Sql) => Sql } {
    const col = treeColumn!
    const key = id(options.key)
    const outerKey = sql`${OUTER}.${key}`
    const inner = sql.id('$tc')
    if (col.parent === true) {
      const parent = id(col.name)
      const is = (e: Sql, v: Scalar | null): Sql =>
        v === null ? sql`${e} is null` : sql`${e} = ${param(v)}`
      const chain = keys.map(
        (k, i) =>
          sql`exists (select 1 from ${table} as ${inner} where ${is(sql`${inner}.${key}`, k)} and ${is(sql`${inner}.${parent}`, i ? keys[i - 1]! : null)})`,
      )
      return {
        level: and([...chain, is(parent, keys.length ? keys[keys.length - 1]! : null)]),
        children: match =>
          sql`(select count(*) from ${table} as ${inner} where ${and([match, sql`${inner}.${parent} = ${outerKey}`])})`,
      }
    }
    const path = id(col.name)
    const prefix = keys.map(k => `${String(k)}${TREE_PATH_SEPARATOR}`).join('')
    const keyText = mysql ? sql`cast(${outerKey} as char)` : sql`cast(${outerKey} as text)`
    const childPath = mysql ? sql`concat(${prefix}, ${keyText})` : sql`(${prefix} || ${keyText})`
    return {
      level: sql`${path} = ${prefix.slice(0, -1)}`,
      children: match =>
        sql`(select count(*) from ${table} as ${inner} where ${and([match, sql`${inner}.${path} = ${childPath}`])})`,
    }
  }

  // Paging (offset or keyset) over a query that `select(extra)` builds.
  interface Paged {
    rows: Row[]
    count?: number
    cursor?: { next?: string; prev?: string }
  }
  async function paged(
    req: RowsRequest,
    keys: SortKey[],
    select: (extra: Sql) => Sql,
    count: (extra: Sql) => Sql,
    toRow: (r: DbRow) => Row,
  ): Promise<Paged> {
    const countAll = async () => Number((await run(count(sql`1 = 1`)))[0]!['$n'])
    const tuple = (r: DbRow) => keys.map((k, i) => decode(k.type, r[`$k${i}`]))
    const range = req.range
    if ('start' in range) {
      const size = range.end - range.start
      const raw = await run(
        sql`${select(sql`1 = 1`)} order by ${orderBy(keys)} limit ${size + 1} offset ${range.start}`,
      )
      const rows = raw.slice(0, size).map(toRow)
      const out: Paged = { rows }
      if (raw.length <= size) {
        // The last page: the count is known without a query when the page is not empty.
        out.count =
          rows.length > 0 ? range.start + rows.length : range.start === 0 ? 0 : await countAll()
      } else if (req.count === true) out.count = await countAll()
      return out
    }
    const after = range.before === undefined
    const cursor = range.after ?? range.before
    const at = cursor === undefined ? undefined : decodeCursor(cursor, keys, after)
    const dirKeys = after ? keys : keys.map(flip)
    const extra = at === undefined ? sql`1 = 1` : keyset(keys, at, after)
    const raw = await run(
      sql`${select(extra)} order by ${orderBy(dirKeys)} limit ${range.limit + 1}`,
    )
    const more = raw.length > range.limit
    const got = raw.slice(0, range.limit)
    if (!after) got.reverse()
    const rows = got.map(toRow)
    // The other side of the cursor: rows at or past it.
    const otherSide = async () =>
      at !== undefined &&
      (
        await run(
          sql`${select(or([keyset(keys, at, !after), and(keys.map((k, i) => equal(k, at[i] ?? null)))]))} limit 1`,
        )
      ).length > 0
    const c: { next?: string; prev?: string } = {}
    let last: boolean
    if (rows.length === 0) last = after ? true : !(await otherSide())
    else if (after) {
      last = !more
      if (more) c.next = JSON.stringify(tuple(got[got.length - 1]!))
      if (await otherSide()) c.prev = JSON.stringify(tuple(got[0]!))
    } else {
      last = !(await otherSide())
      if (!last) c.next = JSON.stringify(tuple(got[got.length - 1]!))
      if (more) c.prev = JSON.stringify(tuple(got[0]!))
    }
    const out: Paged = { rows, cursor: c }
    if (last || req.count === true) out.count = await countAll()
    return out
  }

  function decodeCursor(cursor: string, keys: SortKey[], after: boolean): Value[] {
    const bad = () =>
      new ProtocolValidationError([
        { path: `range.${after ? 'after' : 'before'}`, code: 'bad_cursor', message: 'bad cursor' },
      ])
    let v: unknown
    try {
      v = JSON.parse(cursor)
    } catch {
      throw bad()
    }
    if (!isArray(v) || v.length !== keys.length || !v.every((x, i) => scalarOk(keys[i]!.type, x)))
      throw bad()
    if (v.some((x, i) => x === null && keys[i]!.notNull)) throw bad()
    return v as Value[]
  }

  /** The pivot row at the leaf level: one row, paged as the reference evaluator pages it. */
  function pageOne(res: RowsResponse, req: RowsRequest, row: Row): void {
    const range = req.range
    if ('start' in range) {
      res.rows = range.start < 1 && range.end > 0 ? [row] : []
      if (req.count === true || range.end >= 1) res.count = 1
      return
    }
    const cursor = range.after ?? range.before
    if (cursor !== undefined) decodeCursor(cursor, [], range.before === undefined)
    res.rows = cursor === undefined ? [row] : []
    res.cursor = {}
    if (req.count === true || range.before === undefined) res.count = 1
  }
}
