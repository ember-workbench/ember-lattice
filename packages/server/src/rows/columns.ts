// The SQL of values, columns and sort keys in each dialect. Every client value is a bound
// parameter, and only allow-list names become identifiers.
import { isArray, isBoolean, isNull, isNumber, isSafeInteger, isString } from '@sindresorhus/is'
import { sql, type RawBuilder } from 'kysely'
import {
  ProtocolValidationError,
  type AllowList,
  type ColumnType,
  type Scalar,
} from '@ember-lattice/protocol'

export type Dialect = 'postgres' | 'sqlite' | 'mysql'
export type Sql = RawBuilder<unknown>
export type DbRow = Record<string, unknown>
export type Value = Scalar | null

export interface SortKey {
  column: string
  type: ColumnType
  dir: 'asc' | 'desc'
  nulls: 'first' | 'last'
  /** The key column: never null, so the keyset needs no null branch (an index can serve it). */
  notNull: boolean
}

export const and = (xs: Sql[]): Sql => (xs.length ? sql`(${sql.join(xs, sql` and `)})` : sql`1 = 1`)
export const or = (xs: Sql[]): Sql => (xs.length ? sql`(${sql.join(xs, sql` or `)})` : sql`1 = 0`)
export const comma = (xs: Sql[]): Sql => sql.join(xs)
export const id = (column: string): Sql => sql.id(column)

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

/** The value of a column type from a driver value. */
export function decode(t: ColumnType, v: unknown): unknown {
  if (v === null || v === undefined) return null
  if (t === 'number') return Number(v)
  if (t === 'boolean') return Boolean(Number(v))
  return v
}

/** Reads a cursor: the JSON list of the sort values of a row. */
export function decodeCursor(cursor: string, keys: SortKey[], after: boolean): Value[] {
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
  const fits = (x: unknown, i: number) =>
    scalarOk(keys[i]!.type, x) && !(x === null && keys[i]!.notNull)
  if (!isArray(v) || v.length !== keys.length || !v.every(fits)) throw bad()
  return v as Value[]
}

const flip = (k: SortKey): SortKey => ({
  ...k,
  dir: k.dir === 'asc' ? 'desc' : 'asc',
  nulls: k.nulls === 'first' ? 'last' : 'first',
})

/** The columns of the allow-list in one dialect. */
export class Columns {
  readonly pg: boolean
  readonly mysql: boolean
  private readonly types: Map<string, ColumnType>

  constructor(allowList: AllowList, dialect: Dialect) {
    this.pg = dialect === 'postgres'
    this.mysql = dialect === 'mysql'
    this.types = new Map(allowList.map(c => [c.name, c.type]))
  }

  type(column: string): ColumnType {
    return this.types.get(column)!
  }

  param(v: Scalar): Sql {
    if (isBoolean(v)) return this.pg ? sql`${v}` : sql`${Number(v)}`
    // Postgres takes the parameter type from the column, and a fraction does not fit an int.
    if (this.pg && isNumber(v) && !isSafeInteger(v)) return sql`cast(${v} as double precision)`
    return sql`${v}`
  }

  dateParam(v: string): Sql {
    const iso = utcIso(v)
    return this.dateExpr(sql`${this.mysql ? iso.replace('T', ' ').replace('Z', '') : iso}`)
  }

  dateExpr(x: Sql): Sql {
    if (this.mysql) return x
    return this.pg ? sql`cast(${x} as timestamptz)` : sql`julianday(${x})`
  }

  /** The column in binary collation, for sort, group, keyset and min/max. */
  ord(column: string): Sql {
    if (this.type(column) !== 'string') return id(column)
    if (this.pg) return sql`${id(column)} collate "C"`
    return this.mysql ? sql`${id(column)} collate utf8mb4_bin` : sql`${id(column)} collate binary`
  }

  /** The column as the input of an aggregate. Postgres has no min or max on boolean. */
  input(column: string): Sql {
    return this.pg && this.type(column) === 'boolean'
      ? sql`cast(${id(column)} as integer)`
      : id(column)
  }

  sortKey(column: string, dir: 'asc' | 'desc', nulls: 'first' | 'last' = 'last'): SortKey {
    return { column, type: this.type(column), dir, nulls, notNull: false }
  }

  /** A sort value for the cursor. `pg` cuts a timestamp to milliseconds, so it comes as ISO text. */
  cursorValue(k: SortKey): Sql {
    return this.pg && k.type === 'date' ? sql`to_json(${id(k.column)}) #>> '{}'` : id(k.column)
  }

  orderBy(keys: SortKey[]): Sql {
    return comma(keys.map(k => this.orderItem(k)))
  }

  orderByReverse(keys: SortKey[]): Sql {
    return this.orderBy(keys.map(flip))
  }

  private orderItem(k: SortKey): Sql {
    const dir = k.dir === 'desc' ? sql`desc` : sql`asc`
    const e = this.ord(k.column)
    const first = k.nulls === 'first'
    if (this.mysql) return sql`(${e} is null) ${first ? sql`desc` : sql`asc`}, ${e} ${dir}`
    return sql`${e} ${dir} ${first ? sql`nulls first` : sql`nulls last`}`
  }

  /** The sort value equals `v`, or both are null. */
  equal(k: SortKey, v: Value): Sql {
    return v === null
      ? sql`${this.ord(k.column)} is null`
      : sql`${this.ord(k.column)} = ${this.param(v)}`
  }

  equalAll(keys: SortKey[], at: Value[]): Sql {
    return and(keys.map((k, i) => this.equal(k, at[i] ?? null)))
  }

  /** The rows whose sort tuple is after (or before) the cursor tuple. */
  keyset(keys: SortKey[], at: Value[], after: boolean): Sql {
    const branches = keys.map((k, i) => {
      const step = this.keysetStep(k, at[i] ?? null, after)
      return step && and([...keys.slice(0, i).map((p, j) => this.equal(p, at[j] ?? null)), step])
    })
    return or(branches.filter(b => b !== undefined))
  }

  /** The values of one key past `v`, or undefined when nothing is past it. */
  private keysetStep(k: SortKey, v: Value, after: boolean): Sql | undefined {
    const e = this.ord(k.column)
    const nullsAhead = (k.nulls === 'last') === after
    // Past a null, only the non-null values remain, and only when the nulls are behind.
    if (v === null) return nullsAhead ? undefined : sql`${e} is not null`
    const up = (k.dir === 'asc') === after
    const cmp = up ? sql`${e} > ${this.param(v)}` : sql`${e} < ${this.param(v)}`
    return nullsAhead && !k.notNull ? sql`(${cmp} or ${e} is null)` : cmp
  }
}
