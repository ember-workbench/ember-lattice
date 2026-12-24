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

const isPair = (value: unknown): value is [Scalar, Scalar] =>
  is.array(value) && value.length === 2 && value.every(isScalar)

const isOp = (value: unknown): value is FilterOp =>
  is.string(value) && (FILTER_OPS as readonly string[]).includes(value)

/** One op and its value to a leaf, or null when the value does not fit the op. */
function leafOf(column: string, op: FilterOp, value: unknown): FilterNode | null {
  switch (op) {
    case 'blank':
    case 'notBlank':
      return { column, op }
    case 'in':
    case 'notIn':
      return is.array(value) ? { column, op, value: value.filter(isScalar) } : null
    case 'between':
    case 'inRange':
      return isPair(value) ? { column, op, value: [...value] } : null
    default:
      return isScalar(value) ? { column, op, value } : null
  }
}

/** The nodes of `and` and `or`, and the node of `not`. A node that is no filter goes away. */
function joinOf(column: string, value: Record<PropertyKey, unknown>): FilterNode | null {
  const op = value['op']
  if (op === 'not') {
    const node = treeNode(column, value['node'])
    return node && { op, node }
  }
  if (op !== 'and' && op !== 'or') return null
  const nodes = is.array(value['nodes']) ? value['nodes'] : []
  const kept = nodes.map(node => treeNode(column, node)).filter(is.truthy)
  return kept.length === 0 ? null : { op, nodes: kept }
}

/**
 * One column filter value to a filter node. The convention (ADR 0010):
 * a string is `contains`, a number or a boolean is `eq`, an array is `in`, and
 * `{ op, value? }` is that op. An empty value is no filter. The filter UI also writes trees, for
 * example a set filter with the blanks: `and`, `or` and `not` keep their nodes that are filters.
 */
export function columnFilterNode(column: string, value: unknown): FilterNode | null {
  if (is.string(value)) return value === '' ? null : { column, op: 'contains', value }
  if (isScalar(value)) return { column, op: 'eq', value }
  if (is.array(value)) {
    const list = value.filter(isScalar)
    return list.length === 0 ? null : { column, op: 'in', value: list }
  }
  if (!is.plainObject(value)) return null
  const op = value['op']
  return isOp(op) ? leafOf(column, op, value['value']) : joinOf(column, value)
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

/** The rows to ask for: `options.range`, else the page of the state, else the first 100 rows. */
function rangeOf({ pagination }: QueryState, { range }: RequestOptions) {
  if (range) return range
  if (!pagination) return { start: 0, end: 100 }
  const { pageIndex, pageSize } = pagination
  return { start: pageIndex * pageSize, end: (pageIndex + 1) * pageSize }
}

/** One node for all the filters: null for none, the filter itself for one. */
function allOf(nodes: FilterNode[]): FilterNode | null {
  return nodes.length > 1 ? { op: 'and', nodes } : (nodes[0] ?? null)
}

/** The optional keys. The parser rejects a key with no value, so each one has a value. */
function optionalKeys(options: RequestOptions, search: string | undefined): Partial<RowsRequest> {
  return {
    ...(search && { search }),
    ...(options.pivot && { pivot: options.pivot }),
    ...(options.columns && { columns: options.columns }),
    ...(options.count && { count: true }),
    ...(options.tree && { tree: { keys: options.tree } }),
  }
}

export function toRowsRequest(state: QueryState, options: RequestOptions): RowsRequest {
  const { search, advanced } = globalFilterParts(state.globalFilter)
  const columnNodes = (state.columnFilters ?? []).map(f => columnFilterNode(f.id, f.value))
  return {
    v: 1,
    range: rangeOf(state, options),
    sort: (state.sorting ?? []).map(s => ({ column: s.id, dir: s.desc ? 'desc' : 'asc' })),
    filter: allOf([...columnNodes, advanced].filter(is.truthy)),
    group: options.tree
      ? { by: [], keys: [] }
      : { by: [...(state.grouping ?? [])], keys: options.keys ?? [] },
    aggregate: (options.aggregate ?? []).map(a => ({ ...a, as: a.column })),
    ...optionalKeys(options, search),
  }
}
