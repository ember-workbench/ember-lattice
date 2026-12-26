// The part of the active sheet that the engine watches: the rows and columns near the view.
import type { SheetModel } from './model.ts'
import type { SheetSurface } from './surface.ts'

/** The rows before and after the first row in view that the engine watches. */
const WATCH_BEFORE = 40
const WATCH_AFTER = 120
/** The px before and after the first column in view that the engine watches. */
const WATCH_LEFT = 1000
const WATCH_RIGHT = 4000

export class ViewportWatch {
  readonly #surface: SheetSurface
  #watching = false
  #again = false
  #key = ''
  #stopped = false

  constructor(surface: SheetSurface) {
    this.#surface = surface
  }

  stop(): void {
    this.#stopped = true
  }

  /** The next `sync` watches again, also with the same view. */
  reset(): void {
    this.#key = ''
  }

  /** Watches the cells in view, when the view moved or the sheet changed. */
  sync(): void {
    const { sheet, sheetId } = this.#surface
    const { rows, cols } = sheet.frozen
    const view = [this.#firstRow(sheet), this.#firstCol(sheet)]
    const key = [sheetId, ...view, sheet.rows.length, sheet.cols.length, rows, cols].join(':')
    if (key === this.#key) return
    this.#key = key
    this.#request()
  }

  get #scroll() {
    const { top = 0, left = 0 } = this.#surface.stateHost.read().scroll ?? {}
    return { top, left }
  }

  /** The index of the first row in view, from the scroll offset and the row heights. */
  #firstRow(sheet: SheetModel): number {
    const { top } = this.#scroll
    const { rowHeight } = this.#surface
    const { rows, rowSizes } = sheet
    if (Object.keys(rowSizes).length === 0) return Math.floor(top / rowHeight)
    // shortcut: a walk from the first row, O(first row) for each scroll sync. Keep a prefix sum
    // of the heights when sheets with row sizes and many rows scroll slowly.
    let at = 0
    for (let i = 0; i < rows.length; i++) {
      at += rowSizes[rows[i]!] ?? rowHeight
      if (at > top) return i
    }
    return rows.length
  }

  /** The index of the first center column in view, from the scroll offset and the column sizes. */
  #firstCol(sheet: SheetModel): number {
    const { left } = this.#scroll
    const cols = sheet.cols
    let at = 0
    for (let i = sheet.frozen.cols; i < cols.length; i++) {
      at += this.#surface.columnSize(cols[i]!)
      if (at > left) return i
    }
    return cols.length
  }

  /** The frozen rows, and the center rows from `WATCH_BEFORE` rows before the view. */
  #rows(sheet: SheetModel): string[] {
    const first = this.#firstRow(sheet)
    const frozen = sheet.frozen.rows
    const from = Math.max(frozen, first - WATCH_BEFORE)
    return [...sheet.rows.slice(0, frozen), ...sheet.rows.slice(from, first + WATCH_AFTER)]
  }

  /** The frozen columns, and the center columns from `WATCH_LEFT` px before the view. */
  #cols(sheet: SheetModel): string[] {
    const cols = sheet.cols
    const frozen = sheet.frozen.cols
    const { left } = this.#scroll
    const out = cols.slice(0, frozen)
    let at = 0
    for (let i = frozen; i < cols.length && at < left + WATCH_RIGHT; i++) {
      const size = this.#surface.columnSize(cols[i]!)
      if (at + size > left - WATCH_LEFT) out.push(cols[i]!)
      at += size
    }
    return out
  }

  /** One watch call in flight; the newest range wins (ADR 0015: the engine diffs only these). */
  #request() {
    if (this.#watching) {
      this.#again = true
      return
    }
    this.#watching = true
    void this.#run()
  }

  async #run() {
    const { workbook } = this.#surface
    const engine = workbook.engine
    try {
      do {
        this.#again = false
        if (!engine.watch || this.#stopped) return
        const sheet = this.#surface.sheet
        const range = { sheet: sheet.id, rows: this.#rows(sheet), cols: this.#cols(sheet) }
        const changes = await engine.watch([range])
        if (this.#stopped) return
        for (const { sheet: id, row, col, value } of changes) {
          workbook.sheets.find(s => s.id === id)?.updateCell(row, col, { computed: value })
        }
      } while (this.#again)
    } finally {
      this.#watching = false
    }
  }
}
