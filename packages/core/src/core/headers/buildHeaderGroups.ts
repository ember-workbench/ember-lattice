// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/core/headers/buildHeaderGroups.ts @ 9.3.1.
import { getIsColumnVisible } from '../featureStubs.ts'
import { constructHeader } from './constructHeader.ts'
import type { Table_Internal } from '../../types/Table.ts'
import type { CellData, RowData } from '../../types/type-utils.ts'
import type { TableFeatures } from '../../types/TableFeatures.ts'
import type { Header } from '../../types/Header.ts'
import type { HeaderGroup } from '../../types/HeaderGroup.ts'
import type { Column } from '../../types/Column.ts'

type HeaderFamily = 'center' | 'start' | 'end' | undefined

function getMaxHeaderDepth<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData,
>(columns: Array<Column<TFeatures, TData, TValue>>, depth = 1): number {
  let maxDepth = depth

  for (let i = 0; i < columns.length; i++) {
    const column = columns[i]!
    if (getIsColumnVisible(column) && column.columns.length) {
      maxDepth = Math.max(maxDepth, getMaxHeaderDepth(column.columns, depth + 1))
    }
  }

  return maxDepth
}

function formatHeaderGroupId(headerFamily: HeaderFamily, depth: number) {
  return headerFamily ? `${headerFamily}_${depth}` : String(depth)
}

function formatHeaderId(
  headerFamily: HeaderFamily,
  depth: number,
  columnId: string,
  childHeaderId: string,
) {
  let id = headerFamily ?? ''

  if (depth) {
    id = id ? `${id}_${depth}` : String(depth)
  }
  if (columnId) {
    id = id ? `${id}_${columnId}` : columnId
  }
  if (childHeaderId) {
    id = id ? `${id}_${childHeaderId}` : childHeaderId
  }

  return id
}

function countPendingHeadersForColumn<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData,
>(headers: Array<Header<TFeatures, TData, TValue>>, column: Column<TFeatures, TData, TValue>) {
  let count = 0

  for (let i = 0; i < headers.length; i++) {
    if (headers[i]!.column === column) {
      count++
    }
  }

  return count
}

/** The column of the header above: the parent column, or a placeholder of the same column. */
function getParentHeaderSource<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData,
>(header: Header<TFeatures, TData, TValue>, depth: number) {
  const { column } = header
  const parent = column.depth === depth ? column.parent : undefined
  return parent ? { column: parent, isPlaceholder: false } : { column, isPlaceholder: true }
}

/** What is the same for each header group of one build. The groups are in order from the bottom. */
interface HeaderGroupsBuild<TFeatures extends TableFeatures, TData extends RowData> {
  table: Table_Internal<TFeatures, TData>
  headerFamily: HeaderFamily
  headerGroups: Array<HeaderGroup<TFeatures, TData>>
}

function constructHeaderGroup<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData,
>(
  headersToGroup: Array<Header<TFeatures, TData, TValue>>,
  depth: number,
  build: HeaderGroupsBuild<TFeatures, TData>,
): void {
  const headerGroup: HeaderGroup<TFeatures, TData> = {
    depth,
    id: formatHeaderGroupId(build.headerFamily, depth),
    headers: [],
  }
  const pendingParentHeaders: Array<Header<TFeatures, TData, TValue>> = []

  for (let i = 0; i < headersToGroup.length; i++) {
    if (!(i in headersToGroup)) {
      continue
    }

    const headerToGroup = headersToGroup[i]!
    const latestPendingParentHeader = pendingParentHeaders[pendingParentHeaders.length - 1]
    const { column, isPlaceholder } = getParentHeaderSource(headerToGroup, depth)

    if (latestPendingParentHeader && latestPendingParentHeader.column === column) {
      latestPendingParentHeader.subHeaders.push(headerToGroup)
    } else {
      const header = constructHeader(build.table, column, {
        id: formatHeaderId(build.headerFamily, depth, column.id, headerToGroup.id),
        isPlaceholder,
        placeholderId: isPlaceholder
          ? String(countPendingHeadersForColumn(pendingParentHeaders, column))
          : undefined,
        depth,
        index: pendingParentHeaders.length,
      })

      header.subHeaders.push(headerToGroup)
      pendingParentHeaders.push(header)
    }

    headerGroup.headers.push(headerToGroup as Header<TFeatures, TData, unknown>)
    headerToGroup.headerGroup = headerGroup
  }

  const headerGroupInitFns = build.table._headerGroupInstanceInitFns
  for (let i = 0; i < headerGroupInitFns.length; i++) {
    headerGroupInitFns[i]!(headerGroup)
  }

  build.headerGroups.push(headerGroup)

  if (depth > 0) {
    constructHeaderGroup(pendingParentHeaders, depth - 1, build)
  }
}

function updateHeaderSpans<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData,
>(headers: Array<Header<TFeatures, TData, TValue>>): void {
  for (let i = 0; i < headers.length; i++) {
    const header = headers[i]!
    if (!getIsColumnVisible(header.column)) {
      continue
    }

    if (header.subHeaders.length) {
      updateHeaderSpans(header.subHeaders)
    }

    header.colSpan = getColSpan(header)
    // Chain members are visited before their chain top, so this default is
    // overwritten with 0 when the chain top claims them.
    header.rowSpan = header.isPlaceholder ? claimHeaderChain(header) : 1
  }
}

function getColSpan<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData,
>(header: Header<TFeatures, TData, TValue>): number {
  if (!header.subHeaders.length) return 1

  let colSpan = 0
  for (let i = 0; i < header.subHeaders.length; i++) {
    const child = header.subHeaders[i]!
    if (getIsColumnVisible(child.column)) {
      colSpan += child.colSpan
    }
  }
  return colSpan
}

/** The only sub-header, when it is a header of the same column. */
function getChainChild<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData,
>(
  header: Header<TFeatures, TData, TValue>,
  column: Column<TFeatures, TData, TValue>,
): Header<TFeatures, TData, TValue> | undefined {
  return header.subHeaders.length === 1 && header.subHeaders[0]!.column === column
    ? header.subHeaders[0]
    : undefined
}

/**
 * A shallow leaf column produces a chain of same-column headers: the
 * placeholder at the column's own depth, more placeholders below it, and
 * the real leaf header in the bottom row. The top of the chain carries the
 * full rowSpan and renders the column's header content when merging
 * vertically; every header it covers gets a rowSpan of 0 so rowSpan-aware
 * renderers can skip it. All other headers span a single row.
 */
function claimHeaderChain<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData,
>(header: Header<TFeatures, TData, TValue>): number {
  let rowSpan = 1
  let chainChild = getChainChild(header, header.column)
  while (chainChild) {
    chainChild.rowSpan = 0
    rowSpan++
    chainChild = getChainChild(chainChild, header.column)
  }
  return rowSpan
}

/**
 * Builds the nested header group structure for a table.
 *
 * The result accounts for visible leaf columns, pinned column groups, and placeholder headers needed to render multi-level headers.
 */
export function buildHeaderGroups<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(
  allColumns: Array<Column<TFeatures, TData, TValue>>,
  columnsToGroup: Array<Column<TFeatures, TData, TValue>>,
  table: Table_Internal<TFeatures, TData>,
  headerFamily?: 'center' | 'start' | 'end',
) {
  // Find the max depth of the columns:
  // build the leaf column row
  // build each buffer row going up
  //    placeholder for non-existent level
  //    real column for existing level

  const maxDepth = getMaxHeaderDepth(allColumns)
  const headerGroups: Array<HeaderGroup<TFeatures, TData>> = []
  const bottomHeaders = new Array<Header<TFeatures, TData, TValue>>(columnsToGroup.length)

  for (let i = 0; i < columnsToGroup.length; i++) {
    if (!(i in columnsToGroup)) {
      continue
    }

    bottomHeaders[i] = constructHeader(table, columnsToGroup[i]!, {
      depth: maxDepth,
      index: i,
    })
  }

  constructHeaderGroup(bottomHeaders, maxDepth - 1, { table, headerFamily, headerGroups })

  headerGroups.reverse()
  updateHeaderSpans((headerGroups[0]?.headers ?? []) as Array<Header<TFeatures, TData, TValue>>)

  return headerGroups
}
