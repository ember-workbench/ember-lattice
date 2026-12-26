// The SQL of the aggregates, over the derived table `s`. `first` and `last` read a window column.
import { sql } from 'kysely'
import type { Aggregate } from '@ember-lattice/protocol'
import { comma, decode, id, type Columns, type SortKey, type Sql } from './columns'

type PlainFn = Exclude<Aggregate['fn'], 'first' | 'last'>

const CALLS: Record<PlainFn, (x: Sql) => Sql> = {
  sum: x => sql`sum(${x})`,
  avg: x => sql`avg(${x})`,
  min: x => sql`min(${x})`,
  max: x => sql`max(${x})`,
  count: x => sql`count(${x})`,
}
const NUMERIC: ReadonlySet<Aggregate['fn']> = new Set(['sum', 'avg', 'count'])

export class Aggregates {
  private readonly windows: Sql[] = []

  constructor(
    private readonly columns: Columns,
    private readonly table: Sql,
    private readonly leafKeys: SortKey[],
  ) {}

  /** One aggregate for each group of `partition`. With `cond`, over the rows that pass it. */
  call(a: Aggregate, partition: string[], cond?: Sql): Sql {
    const { fn } = a
    const isWindow = fn === 'first' || fn === 'last'
    // Every row of a window partition has the same value: min picks it.
    const call = isWindow ? CALLS.min : CALLS[fn]
    const x = isWindow ? this.window(fn, a.column, partition) : this.input(fn, a.column)
    if (!cond) return call(x)
    return this.columns.pg
      ? sql`${call(x)} filter (where ${cond})`
      : call(sql`case when ${cond} then ${x} end`)
  }

  decode(a: Aggregate, v: unknown): unknown {
    return decode(NUMERIC.has(a.fn) ? 'number' : this.columns.type(a.column), v)
  }

  /** `select *, windows from table where scope`, after every `call`. */
  from(scope: Sql): Sql {
    const windows = this.windows.length ? sql`, ${comma(this.windows)}` : sql``
    return sql`(select *${windows} from ${this.table} where ${scope}) as s`
  }

  private input(fn: PlainFn, column: string): Sql {
    if (fn !== 'min' && fn !== 'max') return id(column)
    return this.columns.type(column) === 'string'
      ? this.columns.ord(column)
      : this.columns.input(column)
  }

  /** Adds a window column, and gives its alias. */
  private window(fn: 'first' | 'last', column: string, partition: string[]): Sql {
    const alias = sql.id(`$w${this.windows.length}`)
    const by = partition.length
      ? sql`partition by ${comma(partition.map(c => this.columns.ord(c)))} `
      : sql``
    const over = sql`over (${by}order by ${this.columns.orderBy(this.leafKeys)} rows between unbounded preceding and unbounded following)`
    const value = this.columns.input(column)
    this.windows.push(
      fn === 'first'
        ? sql`first_value(${value}) ${over} as ${alias}`
        : sql`last_value(${value}) ${over} as ${alias}`,
    )
    return alias
  }
}
