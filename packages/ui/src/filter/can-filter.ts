import type { UiColumn } from '../types.ts'

/** True when the column has a filter: not an action column, and not `enableColumnFilter: false`. */
export const canFilter = (column: UiColumn): boolean =>
  !!column.setFilterValue && (column.getCanFilter?.() ?? true)
