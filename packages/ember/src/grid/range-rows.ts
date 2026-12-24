// The cell ranges of the engine on the rows that the grid shows.
import type { GridRange, GridRow, GridTable } from './types.ts'

/** The rows of the engine in the order of its range indexes, or undefined for another table. */
export function engineRows(table: GridTable): ReadonlyArray<GridRow> | undefined {
  const engine: GridTable & { getRowsInDisplayOrder?: () => ReadonlyArray<GridRow> } = table
  return engine.getRowsInDisplayOrder?.()
}

/**
 * The ranges of grid rows that show the engine rows of a range. A row that the grid does not show
 * is not in them. `shown` is the rows of the grid: undefined for a detail row, which does not
 * split a range.
 */
export function shownRanges(
  range: GridRange,
  order: ReadonlyArray<GridRow>,
  indexes: ReadonlyMap<string, number>,
  shown: ReadonlyArray<GridRow | undefined>,
): GridRange[] {
  const rows = order
    .slice(range.minRowIndex, range.maxRowIndex + 1)
    .flatMap(row => indexes.get(row.id) ?? [])
    .sort((a, b) => a - b)
  const ranges: GridRange[] = []
  for (const index of rows) {
    const last = ranges.at(-1)
    // The row before this one, past the detail rows.
    let before = index - 1
    while (before >= 0 && !shown[before]) before--
    if (last?.maxRowIndex === before) last.maxRowIndex = index
    else ranges.push({ ...range, minRowIndex: index, maxRowIndex: index })
  }
  return ranges
}
