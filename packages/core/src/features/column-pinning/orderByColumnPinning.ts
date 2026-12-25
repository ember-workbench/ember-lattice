// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/features/column-pinning/orderByColumnPinning.ts @ 9.3.1.
import { makeObjectMap } from '../../utils.ts'
import type { Table_Internal } from '../../types/Table.ts'
import type { TableFeatures } from '../../types/TableFeatures.ts'
import type { RowData } from '../../types/type-utils.ts'

/**
 * Display order for column pinning, shared through the `orderByColumnPinning`
 * feature stub so that the core headers, row visible cells, and cell selection
 * don't bundle it when the column pinning feature is not registered.
 *
 * Internal: not exported from any package entry point.
 */

function indexByColumnId<TItem>(
  items: Array<TItem>,
  getColumnId: (item: TItem) => string,
): Record<string, TItem | undefined> {
  const itemsByColumnId = makeObjectMap<TItem>()
  for (let i = 0; i < items.length; i++) {
    itemsByColumnId[getColumnId(items[i]!)] = items[i]!
  }
  return itemsByColumnId
}

function pushPinned<TItem>(
  ordered: Array<TItem>,
  pinnedIds: ReadonlyArray<string>,
  itemsByColumnId: Record<string, TItem | undefined>,
): void {
  for (let i = 0; i < pinnedIds.length; i++) {
    const item = itemsByColumnId[pinnedIds[i]!]
    if (item) ordered.push(item)
  }
}

/**
 * Orders items that each belong to a leaf column, such as visible leaf
 * columns or a row's visible cells: start-pinned items in pinning order, then
 * unpinned items in their given order, then end-pinned items in pinning order.
 * Pinned ids that match no item are skipped.
 *
 * `getItemsByColumnId` can return an existing lookup of the same items, which
 * is only read when something is pinned.
 */
export function orderByColumnPinning<TFeatures extends TableFeatures, TData extends RowData, TItem>(
  table: Table_Internal<TFeatures, TData>,
  items: Array<TItem>,
  getColumnId: (item: TItem) => string,
  getItemsByColumnId?: () => Record<string, TItem | undefined>,
): Array<TItem> {
  const columnPinning = table.atoms.columnPinning?.get()
  if (!columnPinning || (!columnPinning.start.length && !columnPinning.end.length)) {
    return items
  }
  const { start, end } = columnPinning

  const itemsByColumnId = getItemsByColumnId?.() ?? indexByColumnId(items, getColumnId)

  const ordered: Array<TItem> = []
  pushPinned(ordered, start, itemsByColumnId)
  for (let i = 0; i < items.length; i++) {
    const columnId = getColumnId(items[i]!)
    if (!start.includes(columnId) && !end.includes(columnId)) {
      ordered.push(items[i]!)
    }
  }
  pushPinned(ordered, end, itemsByColumnId)
  return ordered
}
