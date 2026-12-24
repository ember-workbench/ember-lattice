// The engine state to a protocol RowsRequest. The server row models run the engine in manual
// mode (manualSorting, manualFiltering, manualGrouping, manualPagination): the engine keeps the
// state, and the server does the work.
import is from '@sindresorhus/is'
import {
  FILTER_OPS,
  type Aggregate,
  type CursorRange,
  type FilterNode,
  type FilterOp,
  type GroupKey,
  type OffsetRange,
  type RowsRequest,
  type Scalar,
} from '@ember-lattice/protocol'

/** The parts of the engine state (`table.store.state`) that change the rows of the server. */
export interface QueryState {
  sorting?: ReadonlyArray<{ id: string; desc: boolean }>
  columnFilters?: ReadonlyArray<{ id: string; value: unknown }>
  globalFilter?: unknown
  grouping?: ReadonlyArray<string>
  pagination?: { pageIndex: number; pageSize: number }
}

export interface RequestOptions {
  /** Default: the page of the pagination state, else the first 100 rows. */
  range?: OffsetRange | CursorRange
  /** The group path: `keys.length` is the level. */
  keys?: GroupKey[]
  /** The aggregates. Each value comes back under the column id (`as`), so cells read it. */
  aggregate?: ReadonlyArray<Omit<Aggregate, 'as'>>
  pivot?: RowsRequest['pivot']
  columns?: string[]
  count?: boolean
  /** Tree data (ADR 0022): the path of row keys to the parent row. It replaces the group levels. */
  tree?: Scalar[]
}

const isScalar = (value: unknown): value is Scalar =>
  is.string(value) || is.number(value) || is.boolean(value)

const isOp = (value: unknown): value is FilterOp =>
  is.string(value) && (FILTER_OPS as readonly string[]).includes(value)

/**
 * One column filter value to a filter node. The convention (ADR 0010):
 * a string is `contains`, a number or a boolean is `eq`, an array is `in`, and
 * `{ op, value? }` is that op. An empty value is no filter. The filter UI also writes trees, for
 * example a set filter with the blanks: `and`, `or` and `not` keep their nodes that are filters.
 */
export function columnFilterNode(column: string, value: unknown): FilterNode | null {
  if (is.string(value)) return value === '' ? null : { column, op: 'contains', value }
  if (is.number(value) || is.boolean(value)) return { column, op: 'eq', value }
  if (is.array(value)) {
    const list = value.filter(isScalar)
    return list.length === 0 ? null : { column, op: 'in', value: list }
  }
  if (is.plainObject(value) && (value['op'] === 'and' || value['op'] === 'or')) {
    const nodes = is.array(value['nodes']) ? value['nodes'] : []
    const kept = nodes.map(node => treeNode(column, node)).filter(is.truthy)
    return kept.length === 0 ? null : { op: value['op'], nodes: kept }
  }
  if (is.plainObject(value) && value['op'] === 'not') {
    const node = treeNode(column, value['node'])
    return node && { op: 'not', node }
  }
  if (is.plainObject(value) && isOp(value['op'])) {
    const op = value['op']
    const v = value['value']
    if (op === 'blank' || op === 'notBlank') return { column, op }
    if (op === 'in' || op === 'notIn')
      return is.array(v) ? { column, op, value: v.filter(isScalar) } : null
    if (op === 'between' || op === 'inRange') {
      return is.array(v) && v.length === 2 && isScalar(v[0]) && isScalar(v[1])
        ? { column, op, value: [v[0], v[1]] }
        : null
    }
    return isScalar(v) ? { column, op, value: v } : null
  }
  return null
}

/** A node of a filter tree. A leaf names its own column, else it is on the filtered column. */
function treeNode(column: string, node: unknown): FilterNode | null {
  if (!is.plainObject(node)) return null
  return columnFilterNode(is.string(node['column']) ? node['column'] : column, node)
}

/** The global filter: a text, or the quick filter text and the advanced filter tree of the UI. */
function globalFilterParts(value: unknown): { search?: string; advanced?: FilterNode | null } {
  if (is.string(value)) return { search: value }
  if (!is.plainObject(value)) return {}
  const quick = value['quick']
  return { search: is.string(quick) ? quick : '', advanced: treeNode('', value['advanced']) }
}

export function toRowsRequest(state: QueryState, options: RequestOptions): RowsRequest {
  const page = state.pagination
  const range =
    options.range ??
    (page
      ? { start: page.pageIndex * page.pageSize, end: (page.pageIndex + 1) * page.pageSize }
      : { start: 0, end: 100 })
  const { search, advanced } = globalFilterParts(state.globalFilter)
  const leaves = [
    ...(state.columnFilters ?? []).map(f => columnFilterNode(f.id, f.value)),
    advanced,
  ].filter(is.truthy)
  const request: RowsRequest = {
    v: 1,
    range,
    sort: (state.sorting ?? []).map(s => ({ column: s.id, dir: s.desc ? 'desc' : 'asc' })),
    filter:
      leaves.length === 0 ? null : leaves.length === 1 ? leaves[0]! : { op: 'and', nodes: leaves },
    group: options.tree
      ? { by: [], keys: [] }
      : { by: [...(state.grouping ?? [])], keys: options.keys ?? [] },
    aggregate: (options.aggregate ?? []).map(a => ({ ...a, as: a.column })),
  }
  // The parser rejects a key with no value, so an optional key is set only with a value.
  if (search) request.search = search
  if (options.pivot) request.pivot = options.pivot
  if (options.columns) request.columns = options.columns
  if (options.count) request.count = true
  if (options.tree) request.tree = { keys: options.tree }
  return request
}
