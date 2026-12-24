import { isString } from '@sindresorhus/is'
import { cell, compareTuples, sameKey, type SortKey, type Value } from './compare'
import { ProtocolValidationError } from './error'
import { matchesFilter } from './filter'
import { aggregates, groupRows, pivotOf, type Pivot, type TypeOf } from './groups'
import { pageOf, type Level } from './page'
import { parseRowsRequest } from './parse'
import { treeLevel, type TreeLevel } from './tree-level'
import {
  GROUP_COUNT_KEY,
  type AllowList,
  type Row,
  type RowsRequest,
  type RowsResponse,
  type SortItem,
} from './types'

export { ProtocolValidationError } from './error'
export { matchesFilter } from './filter'

/**
 * The reference implementation of the Lattice protocol over rows in memory. It is the executable
 * spec: the conformance suite comes from it, and every server must give the same response.
 * It validates the request first, and throws `ProtocolValidationError` when the request is bad.
 */
export function evaluate(
  request: RowsRequest,
  rows: readonly Row[],
  allowList: AllowList,
): RowsResponse {
  const parsed = parseRowsRequest(request, allowList)
  if (!parsed.ok) throw new ProtocolValidationError(parsed.errors)
  return new Evaluation(parsed.value, rows, allowList).response()
}

class Evaluation {
  private readonly type: TypeOf
  private readonly keyColumn: string | undefined
  /** Keeps the rows that pass the filter and the quick search. */
  private readonly matches: (row: Row) => boolean
  private readonly tree: TreeLevel | undefined

  constructor(
    private readonly req: RowsRequest,
    private readonly rows: readonly Row[],
    private readonly allowList: AllowList,
  ) {
    const types = new Map(allowList.map(c => [c.name, c.type]))
    this.type = column => types.get(column)!
    this.keyColumn = allowList.find(c => c.key === true)?.name
    this.matches = rowTest(req, allowList)
    this.tree = req.tree && treeLevel(req.tree.keys, rows, allowList)
  }

  response(): RowsResponse {
    const { req } = this
    // The leaf rows have the request sort, then the key. `first` and `last` use this order.
    const leaves = this.leaves()
    const scope = leaves.rows
    const pivot = req.pivot && pivotOf(req.pivot, scope, this.type)
    const level = this.level(leaves, pivot)

    const { from, to, cursor } = pageOf(req.range, level)
    const res: RowsResponse = { rows: [] }
    if (cursor) res.cursor = cursor
    res.rows = level.rows.slice(from, to).map(level.project)
    if (req.count === true || to >= level.rows.length) res.count = level.rows.length
    if (pivot) res.pivotColumns = pivot.columns
    if (req.aggregate.length > 0)
      res.total = Object.fromEntries(aggregates(scope, req.aggregate, this.type))
    return res
  }

  /** The leaf rows in the scope of the request: the filter, the quick search, and the group keys. */
  private leaves(): Omit<Level, 'project'> {
    const { type, tree, keyColumn } = this
    const { by, keys } = this.req.group
    const inGroup = (row: Row) => keys.every((k, i) => sameKey(cell(row, by[i]!), k, type(by[i]!)))
    const scope = this.rows.filter(
      row => this.matches(row) && inGroup(row) && (!tree || tree.inLevel(row)),
    )

    const items: SortItem[] = [...this.req.sort]
    if (keyColumn) items.push({ column: keyColumn, dir: 'asc' })
    const sort = items.map(s => sortKey(type, s.column, s))
    const tuple = (r: Row) => items.map(s => cell(r, s.column))
    const rows = scope
      .map(row => ({ row, t: tuple(row) }))
      .sort((a, b) => compareTuples(a.t, b.t, sort))
      .map(x => x.row)
    return { rows, sort, tuple }
  }

  /** The rows of the level: group rows, one pivot row, or leaf rows. */
  private level(leaves: Omit<Level, 'project'>, pivot: Pivot | undefined): Level {
    const { by, keys } = this.req.group
    if (keys.length < by.length) return this.groups(leaves.rows, by[keys.length]!, pivot)
    if (!pivot) return { ...leaves, project: this.projection() }
    const rows = [this.summary([], leaves.rows, pivot)]
    return { rows, sort: [], tuple: () => [], project: r => r }
  }

  private groups(scope: Row[], column: string, pivot: Pivot | undefined): Level {
    const sort = [
      sortKey(
        this.type,
        column,
        this.req.sort.find(x => x.column === column),
      ),
    ]
    const tuple = (r: Row): Value[] => [r[column]]
    const rows = groupRows(scope, [column])
      .map(g => this.summary([[column, g.keys[0]]], g.rows, pivot))
      .sort((a, b) => compareTuples(tuple(a), tuple(b), sort))
    return { rows, sort, tuple, project: r => r }
  }

  /**
   * One row for many: the aggregates, the count and the pivot values. Object.fromEntries never
   * calls a `__proto__` setter, so a data value cannot change a prototype.
   */
  private summary(keys: [string, Value][], rows: Row[], pivot: Pivot | undefined): Row {
    return Object.fromEntries([
      ...keys,
      ...aggregates(rows, this.req.aggregate, this.type),
      [GROUP_COUNT_KEY, rows.length],
      ...(pivot ? pivot.cells(rows) : []),
    ])
  }

  /** The columns of a leaf row. Only the page has it: the cursor needs the sort values of the full row. */
  private projection(): (row: Row) => Row {
    const { req, keyColumn } = this
    const names = req.columns
      ? [...new Set([...(keyColumn ? [keyColumn] : []), ...req.columns])]
      : this.allowList.map(c => c.name)
    const children = this.tree?.childCounts(this.rows.filter(this.matches))
    return r =>
      Object.fromEntries([
        ...names.map(n => [n, cell(r, n)]),
        ...(children ? [[GROUP_COUNT_KEY, children(r)]] : []),
      ])
  }
}

function sortKey(type: TypeOf, column: string, item: SortItem | undefined): SortKey {
  return { type: type(column), dir: item?.dir ?? 'asc', nulls: item?.nulls ?? 'last' }
}

function rowTest(req: RowsRequest, allowList: AllowList): (row: Row) => boolean {
  const { filter } = req
  const search = req.search?.toLowerCase()
  const names = allowList.filter(c => c.search === true && c.type === 'string').map(c => c.name)
  const found = (v: Value) => isString(v) && v.toLowerCase().includes(search!)
  return row =>
    (filter === null || matchesFilter(filter, row, allowList)) &&
    (!search || names.some(c => found(row[c])))
}
