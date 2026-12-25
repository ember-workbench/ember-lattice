// A Lattice DataSource over an AG Grid server-side row model backend (plan 5.5). The migration
// path: the protocol translator reads AG Grid requests on a server; this adapter writes them.
import is from '@sindresorhus/is'
import type { DataSource, DataSourceCapabilities } from '@ember-lattice/data'
import {
  AgGridTranslationError,
  type AdvancedFilterModel,
  type Aggregate,
  type AllowList,
  type ColumnType,
  type ColumnVO,
  type FilterLeaf,
  type FilterModel,
  type FilterNode,
  type IServerSideGetRowsRequest,
  type LoadSuccessParams,
  type OffsetRange,
  type PivotColumn,
  type RowsRequest,
  type RowsResponse,
  type Scalar,
} from '@ember-lattice/protocol'

export interface ToAgGridOptions {
  /** The allow-list. With it, a filter on a date column becomes an AG Grid date filter. */
  columns?: AllowList
}

type Rec = Record<string, unknown>
const fail = (message: string): never => {
  throw new AgGridTranslationError(message)
}
const col = (id: string): ColumnVO => ({ id, displayName: id, field: id })
const valueCol = (a: Aggregate): ColumnVO => {
  // AG Grid gives each value under its column id. The row models ask for `as: column` (ADR 0010).
  if (a.as !== a.column) fail(`aggregate on "${a.column}" must have as: "${a.column}"`)
  return { ...col(a.column), aggFunc: a.fn }
}

/** The offset range of a request that AG Grid can express. */
function offsetRange(request: RowsRequest): OffsetRange {
  const { range } = request
  if (!('start' in range)) return fail('AG Grid has no cursor ranges: use an offset range')
  if (request.search !== undefined) fail('AG Grid has no quick search in the request')
  return range
}

function valueCols(request: RowsRequest): ColumnVO[] {
  const values = [...request.aggregate, ...(request.pivot?.values ?? [])].map(valueCol)
  if (new Set(values.map(v => v.id)).size !== values.length)
    fail('AG Grid has one aggregate for each column')
  return values
}

/** Tree data (ADR 0022): the tree path is the AG Grid `groupKeys`, with no row group columns. */
const groupKeys = (request: RowsRequest) =>
  (request.tree?.keys ?? request.group.keys).map(k =>
    is.null(k) ? fail('AG Grid group keys are strings: a null key has no mapping') : String(k),
  )

const sortItem = (s: RowsRequest['sort'][number]) => {
  if (s.nulls === 'first') fail('AG Grid has no nulls: "first" sort')
  return { colId: s.column, sort: s.dir }
}

/**
 * Translate a Lattice `RowsRequest` into an AG Grid `IServerSideGetRowsRequest`. This is the
 * reverse of `fromAgGrid`. It throws `AgGridTranslationError` for a request that AG Grid cannot
 * express: a cursor range, quick search, `nulls: 'first'`, a null group key, or a filter node with
 * no AG Grid mapping.
 */
export function toAgGridRequest(
  request: RowsRequest,
  options: ToAgGridOptions = {},
): IServerSideGetRowsRequest {
  const offset = offsetRange(request)
  const values = valueCols(request)
  const types = new Map<string, ColumnType>((options.columns ?? []).map(c => [c.name, c.type]))
  return {
    startRow: offset.start,
    endRow: offset.end,
    rowGroupCols: request.group.by.map(col),
    valueCols: values,
    pivotCols: (request.pivot?.by ?? []).map(col),
    pivotMode: request.pivot !== undefined,
    groupKeys: groupKeys(request),
    filterModel: request.filter ? filterModel(request.filter, types) : null,
    sortModel: request.sort.map(sortItem),
  }
}

// --- filters ---

const SIMPLE = {
  eq: 'equals',
  ne: 'notEqual',
  lt: 'lessThan',
  lte: 'lessThanOrEqual',
  gt: 'greaterThan',
  gte: 'greaterThanOrEqual',
  contains: 'contains',
  startsWith: 'startsWith',
  endsWith: 'endsWith',
  blank: 'blank',
  notBlank: 'notBlank',
} as const

/** The first value in a node: a range or a set gives its first item, and `blank` gives none. */
function firstValue(node: FilterNode): Scalar | undefined {
  if ('column' in node) {
    if (!('value' in node)) return undefined
    return is.array(node.value) ? node.value[0] : node.value
  }
  const nodes = node.op === 'not' ? [node.node] : node.nodes
  for (const inner of nodes) {
    const value = firstValue(inner)
    if (!is.nullOrUndefined(value)) return value
  }
  return undefined
}

/**
 * The AG Grid filter type of a node on one column: from the allow-list, else from its values. A
 * number can come from a later condition. A boolean comes only from the first condition, because a
 * boolean filter has no `ne` and no column model.
 */
function filterType(column: string, node: FilterNode, types: Map<string, ColumnType>): string {
  const type = types.get(column)
  if (type) return type === 'string' ? 'text' : type
  if (is.number(firstValue(node))) return 'number'
  const leaf = firstLeaf(node)!
  return 'value' in leaf && is.boolean(leaf.value) ? 'boolean' : 'text'
}

/** The column of a node, when the whole node is on one column. */
function columnOf(node: FilterNode): string | undefined {
  if ('column' in node) return node.column
  const nodes = node.op === 'not' ? [node.node] : node.nodes
  const names = new Set(nodes.map(columnOf))
  return names.size === 1 ? [...names][0] : undefined
}

type NotNode = Extract<FilterNode, { op: 'not' }>
type JoinNode = Extract<FilterNode, { op: 'and' | 'or' }>
type SetLeaf = Extract<FilterLeaf, { op: 'in' | 'notIn' }>

type RangeLeaf = Extract<FilterLeaf, { op: 'between' | 'inRange' }>

const isRangeLeaf = (node: FilterNode): node is RangeLeaf =>
  node.op === 'between' || node.op === 'inRange'
const isJoin = (node: FilterNode): node is JoinNode => node.op === 'and' || node.op === 'or'
const isSetLeaf = (node: FilterNode): node is SetLeaf => node.op === 'in' || node.op === 'notIn'

/** One condition: `{ type, filter, filterTo }`, without the filter type and colId. */
function condition(node: FilterNode, ft: string): Rec[] {
  if (node.op === 'not') return notCondition(node)
  if (!('column' in node)) return fail('a nested and/or has no AG Grid condition')
  if (isRangeLeaf(node)) {
    // AG Grid inRange is exclusive by default, so a range is two conditions.
    const [lo, hi] = node.value
    return [
      cond(ft, 'greaterThanOrEqual', lo),
      cond(ft, node.op === 'between' ? 'lessThanOrEqual' : 'lessThan', hi),
    ]
  }
  if (isSetLeaf(node)) return fail('a set filter is not a condition')
  return [scalarCondition(node, ft)]
}

function notCondition({ node }: NotNode): Rec[] {
  if ('column' in node && node.op === 'contains')
    return [{ type: 'notContains', filter: node.value }]
  return fail('a "not" node has an AG Grid mapping only around "contains"')
}

/** The condition of a leaf that has no value, or one scalar. */
function scalarCondition(node: Exclude<FilterLeaf, SetLeaf | RangeLeaf>, ft: string): Rec {
  if (!('value' in node)) return { type: node.op }
  if (ft === 'boolean') {
    if (node.op === 'eq') return { type: String(node.value) }
    return fail(`a boolean filter has no "${node.op}"`)
  }
  const value = is.array(node.value) ? fail('a list value is not a condition') : node.value
  return cond(ft, SIMPLE[node.op], value)
}

function cond(ft: string, type: string, value: Scalar | undefined): Rec {
  if (value === undefined) return { type }
  return ft === 'date' ? { type, dateFrom: value } : { type, filter: value }
}

const setValues = (values: Scalar[]) => values.map(v => String(v))

/** The column model of one column, or undefined when the column model cannot express it. */
function columnModel(node: FilterNode, ft: string): Rec | undefined {
  if (node.op === 'in') return { filterType: 'set', values: setValues(node.value) }
  if (ft === 'boolean' || node.op === 'notIn') return undefined
  const join = node.op === 'and' || node.op === 'or' ? node : undefined
  const parts = join ? join.nodes : [node]
  if (parts.some(p => isJoin(p) || isSetLeaf(p))) return undefined
  const conditions = parts.flatMap(p => condition(p, ft)).map(c => ({ filterType: ft, ...c }))
  if (conditions.length === 1) return conditions[0]
  // A range in an OR is an AND inside an OR: the column model has one level.
  const operator = join?.op === 'or' ? 'OR' : 'AND'
  if (operator === 'OR' && conditions.length !== parts.length) return undefined
  return { filterType: ft, operator, conditions }
}

function filterModel(
  node: FilterNode,
  types: Map<string, ColumnType>,
): FilterModel | AdvancedFilterModel {
  const top = node.op === 'and' ? node.nodes : [node]
  const model: FilterModel = {}
  for (const part of top) {
    const column = columnOf(part)
    if (column === undefined || Object.hasOwn(model, column)) return advanced(node, types)
    const m = columnModel(part, filterType(column, part, types))
    if (!m) return advanced(node, types)
    model[column] = m
  }
  return model
}

function firstLeaf(node: FilterNode): FilterLeaf | undefined {
  if ('column' in node) return node
  return firstLeaf(node.op === 'not' ? node.node : node.nodes[0]!)
}

function advanced(node: FilterNode, types: Map<string, ColumnType>): AdvancedFilterModel {
  if (isJoin(node)) {
    return {
      filterType: 'join',
      type: node.op === 'and' ? 'AND' : 'OR',
      conditions: node.nodes.map(n => advanced(n, types)),
    }
  }
  const leaf = firstLeaf(node)!
  if (isSetLeaf(node)) {
    return {
      filterType: 'set',
      colId: leaf.column,
      type: node.op === 'in' ? 'isAnyOf' : 'isNoneOf',
      values: setValues(node.value),
    }
  }
  const ft = filterType(leaf.column, node, types)
  const conditions = condition(node, ft).map(
    c =>
      ({
        filterType: ft,
        colId: leaf.column,
        type: c['type'],
        ...('filter' in c && { filter: c['filter'] }),
        ...('dateFrom' in c && { filter: c['dateFrom'] }),
      }) as AdvancedFilterModel,
  )
  return conditions.length === 1 ? conditions[0]! : { filterType: 'join', type: 'AND', conditions }
}

// --- responses ---

/**
 * Translate AG Grid `LoadSuccessParams` into a Lattice `RowsResponse`. This is the reverse of
 * `toAgGrid`. Give the AG Grid request: a pivot result field splits into its keys and the value
 * column id from the request (`west_eng_salary` is keys `west`, `eng` and value `salary`).
 */
export function fromLoadSuccess<Row>(
  params: LoadSuccessParams<Row>,
  request: IServerSideGetRowsRequest,
): RowsResponse<Row> {
  const out: RowsResponse<Row> = { rows: params.rowData }
  if (params.rowCount !== undefined) out.count = params.rowCount
  if (params.pivotResultFields) {
    out.pivotColumns = params.pivotResultFields.map(field => pivotColumn(field, request))
  }
  if (params.grandTotalData) out.total = params.grandTotalData as Record<string, unknown>
  return out
}

function pivotColumn(field: string, request: IServerSideGetRowsRequest): PivotColumn {
  const n = Math.max(request.pivotCols.length, 1)
  const partsOf = (id: string) => field.slice(0, -id.length - 1).split('_')
  // `salary` and `base_salary` both end `west_base_salary`: take the longest column that leaves a
  // key for each pivot column.
  const matches = request.valueCols
    .map(v => v.id)
    .filter(id => field.endsWith(`_${id}`))
    .sort((a, b) => b.length - a.length)
  const value = matches.find(id => partsOf(id).length >= n) ?? matches[0]
  if (value === undefined) return fail(`pivot field "${field}" ends with no value column`)
  const parts = partsOf(value)
  // shortcut: a key with `_` is only safe in the last pivot column; AG Grid's separator is ambiguous.
  const keys = [...parts.slice(0, n - 1), parts.slice(n - 1).join('_')]
  return { field, keys, value }
}

// --- the data source ---

/** AG Grid `IServerSideGetRowsParams`, the parts a server function uses. */
export interface AgGridGetRowsParams<Row> {
  request: IServerSideGetRowsRequest
  success(params: LoadSuccessParams<Row>): void
  fail(): void
}

interface Common<Row> extends ToAgGridOptions {
  getRowId(row: Row): string
  /** What the backend does. Default: an AG Grid SSRM backend, with no tree data. */
  capabilities?: Partial<DataSourceCapabilities>
  /**
   * Tree data (ADR 0022): the AG Grid `getChildCount` of the backend rows. It gives each row its
   * `$count`, and a row with `$count > 0` can expand (the AG Grid `isServerSideGroup`).
   */
  tree?: { getChildCount(row: Row): number }
}

export type AgGridDataSourceOptions<Row> = Common<Row> &
  (
    | { getRows(params: AgGridGetRowsParams<Row>): void }
    | {
        /** POST the AG Grid request as JSON. The body is `LoadSuccessParams`. */
        url: string
        headers?: HeadersInit
        /** Default: the global `fetch`. */
        fetch?: typeof fetch
      }
  )

const abortError = () => new DOMException('The request was aborted.', 'AbortError')

async function post<Row>(
  options: { url: string; headers?: HeadersInit; fetch?: typeof fetch },
  request: IServerSideGetRowsRequest,
  signal: AbortSignal,
): Promise<LoadSuccessParams<Row>> {
  const headers = new Headers(options.headers)
  headers.set('accept', 'application/json')
  headers.set('content-type', 'application/json')
  const doFetch = options.fetch ?? globalThis.fetch
  const response = await doFetch(options.url, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify(request),
  })
  if (!response.ok) fail(`HTTP ${response.status}`)
  // The body is server data: check the shape before the grid reads it.
  const body: unknown = await response.json()
  if (!is.plainObject(body) || !is.array(body['rowData']))
    fail('The response has no rowData array.')
  return body as unknown as LoadSuccessParams<Row>
}

export function agGridDataSource<Row>(options: AgGridDataSourceOptions<Row>): DataSource<Row> {
  const load = (request: IServerSideGetRowsRequest, signal: AbortSignal) => {
    if ('url' in options) return post<Row>(options, request, signal)
    const server = options.getRows
    return new Promise<LoadSuccessParams<Row>>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(abortError()), { once: true })
      server({
        request,
        success: resolve,
        fail: () => reject(new AgGridTranslationError('The AG Grid server function called fail.')),
      })
    })
  }
  return {
    capabilities: {
      sort: true,
      filter: true,
      group: true,
      aggregate: true,
      pivot: true,
      tree: options.tree !== undefined,
      count: true,
      transactions: false,
      push: false,
      ...options.capabilities,
    },
    getRowId: options.getRowId,
    async getRows(request: RowsRequest, signal: AbortSignal) {
      if (signal.aborted) throw abortError()
      const agRequest = toAgGridRequest(request, options)
      const response = fromLoadSuccess(await load(agRequest, signal), agRequest)
      const tree = options.tree
      if (!request.tree || !tree) return response
      const rows = response.rows.map(row => ({ ...row, $count: tree.getChildCount(row) }))
      return { ...response, rows }
    },
  }
}
