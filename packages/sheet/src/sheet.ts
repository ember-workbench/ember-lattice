import { createAtom } from '@ember-lattice/core'
import type { Area, Cell, ConditionalRule, Validation } from './types.ts'

// One tracked slot for each cell that is read or written. A change to one cell dirties only its
// slot, so only the readers of that cell run again. A read of an empty cell makes an empty slot,
// so the reader runs again when a value appears there.
class Slot {
  #cell = createAtom<Cell | undefined>(undefined)
  get cell(): Cell | undefined {
    return this.#cell.get()
  }
  set cell(cell: Cell | undefined) {
    this.#cell.set(cell)
  }
}

const isEmpty = (cell: Cell) => Object.values(cell).every(v => v === undefined)

/**
 * One sheet of the model: sparse cells `Map<rowId, Map<colId, Cell>>`, the row and column order,
 * frozen panes, column widths and row heights, merges, conditional formats and data validation. Change it through
 * `Workbook.apply`, so the engine and the op log see each change.
 */
export class Sheet {
  readonly id: string
  #name = createAtom<string>('')
  #rows = createAtom<string[]>([])
  #cols = createAtom<string[]>([])
  #frozen = createAtom<{ rows: number; cols: number }>({ rows: 0, cols: 0 })
  #colSizes = createAtom<Readonly<Record<string, number>>>({})
  #rowSizes = createAtom<Readonly<Record<string, number>>>({})
  #merges = createAtom<Area[]>([])
  #rules = createAtom<ConditionalRule[]>([])
  #validations = createAtom<Validation[]>([])
  #cells = new Map<string, Map<string, Slot>>()

  constructor(id: string, name: string, rows: string[], cols: string[]) {
    this.id = id
    this.name = name
    this.rows = rows
    this.cols = cols
  }

  get name(): string {
    return this.#name.get()
  }
  set name(value: string) {
    this.#name.set(value)
  }

  get rows(): string[] {
    return this.#rows.get()
  }
  set rows(value: string[]) {
    this.#rows.set(value)
  }

  get cols(): string[] {
    return this.#cols.get()
  }
  set cols(value: string[]) {
    this.#cols.set(value)
  }

  get frozen(): { rows: number; cols: number } {
    return this.#frozen.get()
  }
  set frozen(value: { rows: number; cols: number }) {
    this.#frozen.set(value)
  }

  /** The column widths in px that are not the default, by column ID. */
  get colSizes(): Readonly<Record<string, number>> {
    return this.#colSizes.get()
  }
  set colSizes(value: Readonly<Record<string, number>>) {
    this.#colSizes.set(value)
  }

  /** The row heights in px that are not the default, by row ID. */
  get rowSizes(): Readonly<Record<string, number>> {
    return this.#rowSizes.get()
  }
  set rowSizes(value: Readonly<Record<string, number>>) {
    this.#rowSizes.set(value)
  }

  get merges(): Area[] {
    return this.#merges.get()
  }
  set merges(value: Area[]) {
    this.#merges.set(value)
  }

  get rules(): ConditionalRule[] {
    return this.#rules.get()
  }
  set rules(value: ConditionalRule[]) {
    this.#rules.set(value)
  }

  get validations(): Validation[] {
    return this.#validations.get()
  }
  set validations(value: Validation[]) {
    this.#validations.set(value)
  }

  #slot(row: string, col: string): Slot {
    let cols = this.#cells.get(row)
    if (!cols) this.#cells.set(row, (cols = new Map()))
    let slot = cols.get(col)
    if (!slot) cols.set(col, (slot = new Slot()))
    return slot
  }

  cell(row: string, col: string): Cell | undefined {
    return this.#slot(row, col).cell
  }

  /** Replaces a cell. An empty record clears it. */
  setCell(row: string, col: string, cell: Cell | undefined): void {
    this.#slot(row, col).cell = cell && !isEmpty(cell) ? cell : undefined
  }

  /** Changes some fields of a cell. */
  updateCell(row: string, col: string, change: Partial<Cell>): void {
    this.setCell(row, col, { ...this.cell(row, col), ...change })
  }

  /** The cells with content, in no order. */
  *entries(): Generator<[string, string, Cell]> {
    for (const [row, cols] of this.#cells) {
      for (const [col, slot] of cols) if (slot.cell) yield [row, col, slot.cell]
    }
  }

  get cellCount(): number {
    let n = 0
    for (const _ of this.entries()) n++
    return n
  }

  /** Removes the cells of deleted rows or columns. */
  dropCells(rows: Set<string>, cols: Set<string>): void {
    for (const [row, map] of this.#cells) {
      for (const [col, slot] of map) {
        if (rows.has(row) || cols.has(col)) slot.cell = undefined
      }
      if (rows.has(row)) this.#cells.delete(row)
      else for (const col of cols) map.delete(col)
    }
  }

  // shortcut: `indexOf` on each lookup, O(rows) for each merge and rule check. Cache an index
  // map for each order array when the surface reads merges for every visible cell.
  /** The row and column indices of an area, or undefined when an end is gone. */
  bounds(area: Area) {
    const r0 = this.rows.indexOf(area.start.row)
    const r1 = this.rows.indexOf(area.end.row)
    const c0 = this.cols.indexOf(area.start.col)
    const c1 = this.cols.indexOf(area.end.col)
    if (r0 < 0 || r1 < 0 || c0 < 0 || c1 < 0) return undefined
    return { r0, r1, c0, c1 }
  }

  contains(area: Area, row: string, col: string): boolean {
    const b = this.bounds(area)
    const r = this.rows.indexOf(row)
    const c = this.cols.indexOf(col)
    return !!b && r >= b.r0 && r <= b.r1 && c >= b.c0 && c <= b.c1
  }

  /** The cells of an area, row by row. */
  *cellsOf(area: Area): Generator<[string, string]> {
    const b = this.bounds(area)
    if (!b) return
    for (let r = b.r0; r <= b.r1; r++) {
      for (let c = b.c0; c <= b.c1; c++) yield [this.rows[r]!, this.cols[c]!]
    }
  }

  /** The merge that holds the cell, if there is one. */
  mergeAt(row: string, col: string): Area | undefined {
    return this.merges.find(m => this.contains(m, row, col))
  }
}
