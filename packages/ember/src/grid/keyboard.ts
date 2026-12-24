// The APG grid keys that move the active cell (docs/prd/2026-12-01-m2-grid-contract/index.html, section 3).

/** A cell position, as 1-based `aria-rowindex` and `aria-colindex`. */
export interface CellPosition {
  row: number
  col: number
}

export interface GridBounds {
  /** The first row that the keys can go to: the leaf header row. */
  firstRow: number
  /** The last row: the header rows plus the data rows. */
  lastRow: number
  colCount: number
  /** The number of data rows in view, for PageUp and PageDown. */
  pageRows: number
  rtl: boolean
}

interface Keys {
  key: string
  ctrlKey: boolean
  metaKey: boolean
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

/**
 * The next active cell for a key, or null when the key does not move the active cell. A step past
 * an edge stays at the edge.
 */
export function moveCell(event: Keys, from: CellPosition, bounds: GridBounds): CellPosition | null {
  const to = stepCell(event.key, from, bounds) ?? edgeCell(event, from, bounds)
  return (
    to && {
      row: clamp(to.row, bounds.firstRow, bounds.lastRow),
      col: clamp(to.col, 1, bounds.colCount),
    }
  )
}

/** The arrow keys, PageUp and PageDown. */
function stepCell(key: string, { row, col }: CellPosition, bounds: GridBounds) {
  // In RTL, the inline start is on the right: Left and Right swap.
  const forward = bounds.rtl ? -1 : 1
  const page = Math.max(bounds.pageRows, 1)
  switch (key) {
    case 'ArrowUp':
      return { row: row - 1, col }
    case 'ArrowDown':
      return { row: row + 1, col }
    case 'ArrowLeft':
      return { row, col: col - forward }
    case 'ArrowRight':
      return { row, col: col + forward }
    case 'PageUp':
      return { row: row - page, col }
    case 'PageDown':
      return { row: row + page, col }
    default:
      return null
  }
}

/** Home and End: the ends of the row, or with Ctrl, the first and the last cell of the grid. */
function edgeCell(event: Keys, from: CellPosition, bounds: GridBounds) {
  const ctrl = event.ctrlKey || event.metaKey
  if (event.key === 'Home') return { row: ctrl ? bounds.firstRow : from.row, col: 1 }
  if (event.key === 'End') {
    return { row: ctrl ? bounds.lastRow : from.row, col: bounds.colCount }
  }
  return null
}
