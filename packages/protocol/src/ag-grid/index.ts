import { isNumber, isSafeInteger } from '@sindresorhus/is'
import { LIMITS } from '../limits'
import { GROUP_COUNT_KEY } from '../types'
import type {
  Aggregate,
  AggregateFn,
  AllowList,
  ColumnType,
  PivotColumn,
  Row,
  RowsRequest,
  RowsResponse,
  SortItem,
} from '../types'
import { Translator } from './filter'
import { arr, fail, get, rec, str, type Rec } from './read'
import type { IServerSideGetRowsRequest, LoadSuccessParams } from './types'

export { AgGridTranslationError } from './read'

export interface FromAgGridOptions {
  /** The allow-list. With it, string group keys and set values become numbers or booleans by column type. */
  columns?: AllowList
  /** Match the AG Grid `inRangeInclusive` filter param. Default false: `inRange` excludes both ends. */
  inRangeInclusive?: boolean
  /**
   * The AG Grid `treeData` option (ADR 0022). `groupKeys` become `tree.keys`, typed by the key
   * column of `columns`. `rowGroupCols` must be empty.
   */
  treeData?: boolean
}

/** A list of the request. An absent list is empty. */
const items = (r: Rec, k: string) => arr(get(r, k) ?? [], k)

const integer = (v: unknown, what: string): number =>
  isSafeInteger(v) ? v : fail(`${what} must be an integer`)

const columnIds = (r: Rec, k: string) =>
  items(r, k).map((c, i) => str(rec(c, `${k}[${i}]`)['id'], `${k}[${i}].id`))

function valueColumn(input: unknown, path: string): Aggregate {
  const o = rec(input, path)
  const id = str(get(o, 'id'), `${path}.id`)
  const fn = str(get(o, 'aggFunc') ?? fail(`${path} has no aggFunc`), `${path}.aggFunc`)
  return { column: id, fn: fn as AggregateFn, as: id }
}

function sortItem(input: unknown, path: string): SortItem {
  const o = rec(input, path)
  if (get(o, 'type') === 'absolute') fail('sort type "absolute" has no Lattice mapping')
  const dir = get(o, 'sort')
  if (dir !== 'asc' && dir !== 'desc') return fail(`${path}.sort must be "asc" or "desc"`)
  return { column: str(get(o, 'colId'), `${path}.colId`), dir }
}

type RequestLevel = Pick<RowsRequest, 'group' | 'tree'>

/** The group keys, as values of the column that `columnOf` gives for each level. */
const groupKeys = (r: Rec, t: Translator, columnOf: (level: number) => string | undefined) =>
  items(r, 'groupKeys').map((k, i) => t.coerce(columnOf(i) ?? '', str(k, `groupKeys[${i}]`)))

function groupLevel(r: Rec, t: Translator): RequestLevel {
  const by = columnIds(r, 'rowGroupCols')
  return { group: { by, keys: groupKeys(r, t, i => by[i]) } }
}

function treeLevel(r: Rec, t: Translator, columns: AllowList): RequestLevel {
  if (columnIds(r, 'rowGroupCols').length > 0) fail('tree data has no row group columns')
  const key = columns.find(c => c.key === true)?.name
  return { group: { by: [], keys: [] }, tree: { keys: groupKeys(r, t, () => key) } }
}

function pivotOrAggregate(r: Rec, values: Aggregate[]): Pick<RowsRequest, 'aggregate' | 'pivot'> {
  const by = columnIds(r, 'pivotCols')
  const pivots = get(r, 'pivotMode') === true && by.length > 0
  return pivots ? { aggregate: [], pivot: { by, values } } : { aggregate: values }
}

/**
 * Translate an AG Grid server-side row model request (`IServerSideGetRowsRequest`) into a Lattice
 * `RowsRequest`. Both filter grammars map into the one Lattice filter tree. The result is not yet
 * trusted: the server must still call `parseRowsRequest` with its allow-list.
 */
export function fromAgGrid(
  request: IServerSideGetRowsRequest,
  options: FromAgGridOptions = {},
): RowsRequest {
  const r = rec(request, 'request')
  const columns = options.columns ?? []
  const types = new Map<string, ColumnType>(columns.map(c => [c.name, c.type]))
  const t = new Translator(types, options.inRangeInclusive === true)

  const start = integer(get(r, 'startRow') ?? 0, 'startRow')
  const end = integer(get(r, 'endRow') ?? start + LIMITS.maxPage, 'endRow')

  const level = options.treeData === true ? treeLevel(r, t, columns) : groupLevel(r, t)
  const values = items(r, 'valueCols').map((c, i) => valueColumn(c, `valueCols[${i}]`))
  const sort = items(r, 'sortModel').map((s, i) => sortItem(s, `sortModel[${i}]`))
  const summary = pivotOrAggregate(r, values)

  const out: RowsRequest = {
    v: 1,
    range: { start, end },
    sort,
    filter: t.filterModel(get(r, 'filterModel')),
    group: level.group,
    ...summary,
  }
  if (level.tree) out.tree = level.tree
  return out
}

/**
 * The AG Grid grid options for server-side tree data over a Lattice server (ADR 0022). A row
 * with `$count > 0` has children. Its group key is the row key, as a string.
 */
export function agGridTree(key: string) {
  const count = (row: Record<string, unknown>) => {
    const n = row[GROUP_COUNT_KEY]
    return isNumber(n) ? n : 0
  }
  return {
    treeData: true as const,
    isServerSideGroup: (row: Record<string, unknown>) => count(row) > 0,
    getServerSideGroupKey: (row: Record<string, unknown>) => String(row[key]),
    getChildCount: count,
  }
}

/** The rows with the AG Grid names of the pivot fields, and those names. */
function pivotResult(rows: Row[], columns: PivotColumn[]) {
  const rename = new Map(
    columns.map(p => [p.field, [...p.keys.map(k => String(k)), p.value].join('_')]),
  )
  return {
    rowData: rows.map(row =>
      Object.fromEntries(Object.entries(row).map(([k, v]) => [rename.get(k) ?? k, v])),
    ),
    pivotResultFields: [...rename.values()],
  }
}

/**
 * Translate a Lattice `RowsResponse` into AG Grid `LoadSuccessParams`. Pivot fields become AG Grid
 * pivot result fields: the pivot keys and the value key, joined with `_` (the default
 * `serverSidePivotResultFieldSeparator`).
 *
 * Pass the AG Grid request to get `grandTotalData`. AG Grid replaces its grand total row with any
 * `grandTotalData`, so it is sent only for a root request (no group keys).
 */
export function toAgGrid(
  response: RowsResponse,
  request?: IServerSideGetRowsRequest,
): LoadSuccessParams<Record<string, unknown>> {
  const out: LoadSuccessParams<Record<string, unknown>> = { rowData: response.rows }
  if (response.pivotColumns) Object.assign(out, pivotResult(response.rows, response.pivotColumns))
  if (response.count !== undefined) out.rowCount = response.count
  if (response.total !== undefined && request && (request.groupKeys ?? []).length === 0) {
    out.grandTotalData = response.total
  }
  return out
}
