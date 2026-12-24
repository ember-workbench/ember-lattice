// The server copy of the sheet model. It applies the same op rules as `Workbook` in
// `@ember-lattice/sheet` (the convergence test compares the two), and it keeps tombstones: the
// full row and column order with the deleted IDs, so a late op can find where a deleted row was.
import { createRefContext, shrinkDeleted } from '@ember-lattice/formula'
import type {
  CellChange,
  CellStyle,
  CellValue,
  RangeRef,
  Deletion,
  RefContext,
  SheetDoc,
} from '@ember-lattice/formula'
import type { CollabArea, CollabCell, CollabDoc, CollabOp } from './wire'

type OpOf<T extends CollabOp['type']> = Extract<CollabOp, { type: T }>
type CellOp = OpOf<'setCell' | 'setNote'>
type ResizeOp = OpOf<'resizeCols' | 'resizeRows'>
type InsertOp = OpOf<'insertRows' | 'insertCols'>
type DeleteOp = OpOf<'deleteRows' | 'deleteCols'>
type AxisOp = ResizeOp | InsertOp | DeleteOp
type RangeOp = Extract<CollabOp, { range: RangeRef }>
/** The ops on a sheet or on the names. */
type BookOp = Exclude<CollabOp, CellOp | AxisOp | RangeOp>
/** The last value that the engine read, for each cell that a batch sets. */
type ReadValues = Map<string, CellValue | undefined>

const isCell = (op: CollabOp): op is CellOp => op.type === 'setCell' || op.type === 'setNote'
const isResize = (op: CollabOp): op is ResizeOp =>
  op.type === 'resizeCols' || op.type === 'resizeRows'
const isInsert = (op: CollabOp): op is InsertOp =>
  op.type === 'insertRows' || op.type === 'insertCols'
const isDelete = (op: CollabOp): op is DeleteOp =>
  op.type === 'deleteRows' || op.type === 'deleteCols'
const isOnCols = (op: AxisOp) => op.type.endsWith('Cols')
const isUnique = (ids: string[]) => new Set(ids).size === ids.length

interface CellState {
  value?: CellValue
  formula?: string
  computed?: CellValue
  format?: string
  style?: CellStyle
  note?: string
}

/** One axis: the live order, and the full order with the deleted IDs in their old places. */
class Axis {
  live: string[]
  all: string[]
  dead = new Set<string>()
  #known: Set<string>
  constructor(live: string[], all = live) {
    this.live = [...live]
    this.all = [...all]
    this.#known = new Set(this.all)
    const alive = new Set(live)
    for (const id of this.all) if (!alive.has(id)) this.dead.add(id)
  }
  has(id: string) {
    return this.#known.has(id) && !this.dead.has(id)
  }
  known(id: string) {
    return this.#known.has(id)
  }
  /** The first live ID at or after `id` in the full order, or null for the end. */
  nextLive(id: string): string | null {
    const all = this.all
    for (let i = all.indexOf(id); i < all.length; i++) if (!this.dead.has(all[i]!)) return all[i]!
    return null
  }
  insert(ids: string[], before: string | null) {
    const at = (list: string[]) => (before === null ? list.length : list.indexOf(before))
    this.live.splice(at(this.live), 0, ...ids)
    this.all.splice(at(this.all), 0, ...ids)
    for (const id of ids) this.#known.add(id)
  }
  remove(ids: Set<string>) {
    this.live = this.live.filter(id => !ids.has(id))
    for (const id of ids) this.dead.add(id)
  }
}

/**
 * The limits of a column width and a row height in px: `SIZE_LIMITS` of `@ember-lattice/sheet`.
 * Keep them in step, and in step with the Python and Ruby servers.
 */
const SIZE_LIMITS = { col: { min: 20, max: 2000 }, row: { min: 16, max: 400 } } as const

type Sizes = Record<string, number | null>

/** Clamps and rounds a size, as `fitSize` of `@ember-lattice/sheet` does. */
const fitSize = (axis: 'col' | 'row', size: number) =>
  Math.round(Math.min(SIZE_LIMITS[axis].max, Math.max(SIZE_LIMITS[axis].min, size)))

/** The sizes for live IDs only, clamped and rounded; null when no live ID is left. */
function fitSizes(axis: 'col' | 'row', sizes: Sizes, live: Axis): Sizes | null {
  const out = Object.entries(sizes)
    .filter(([id]) => live.has(id))
    .map(([id, size]) => [id, size === null ? null : fitSize(axis, size)] as const)
  return out.length ? Object.fromEntries(out) : null
}

/** Applies fitted sizes to a size map: a number sets the size, null removes it. */
function applySizes(old: Map<string, number>, sizes: Sizes) {
  for (const [id, size] of Object.entries(sizes)) {
    if (size === null) old.delete(id)
    else old.set(id, size)
  }
}

/** Sets the sizes of a doc on an empty size map. */
function loadSizes(axis: 'col' | 'row', map: Map<string, number>, sizes: Sizes = {}, live: Axis) {
  applySizes(map, fitSizes(axis, sizes, live) ?? {})
}

/** The state of a cell of a doc. As `Workbook.load`: a plain value is its own computed value. */
function cellState(
  { row: _row, col: _col, style, ...rest }: CollabCell,
  styles: Map<string, CellStyle>,
): CellState {
  const cell: CellState = { ...rest }
  if (!cell.formula && cell.computed === undefined) cell.computed = cell.value
  const look = style === undefined ? undefined : styles.get(style)
  if (look) cell.style = look
  return cell
}

interface ModelSheet {
  id: string
  name: string
  rows: Axis
  cols: Axis
  cells: Map<string, Map<string, CellState>>
  merges: CollabArea[]
  frozen: { rows: number; cols: number }
  colSizes: Map<string, number>
  rowSizes: Map<string, number>
}

/** The full row and column order of each sheet, with the deleted IDs. */
export type Axes = Record<string, { rows: string[]; cols: string[] }>

const emptySheet = (id: string, name: string, rows: Axis, cols: Axis): ModelSheet => ({
  id,
  name,
  rows,
  cols,
  cells: new Map(),
  merges: [],
  frozen: { rows: 0, cols: 0 },
  colSizes: new Map(),
  rowSizes: new Map(),
})

const isEmpty = (cell: CellState) => Object.values(cell).every(v => v === undefined)
const sameArea = (a: CollabArea, b: CollabArea) =>
  a.start.row === b.start.row &&
  a.start.col === b.start.col &&
  a.end.row === b.end.row &&
  a.end.col === b.end.col

/** The cell for the clients: only the keys with a value. */
function cellToDoc(
  row: string,
  col: string,
  { style, ...rest }: CellState,
  styleId: (style: CellStyle) => string,
): CollabCell {
  const filled = Object.entries(rest).filter(([, v]) => v !== undefined)
  return { row, col, ...Object.fromEntries(filled), ...(style && { style: styleId(style) }) }
}

function sheetToDoc(
  s: ModelSheet,
  styleId: (style: CellStyle) => string,
): CollabDoc['sheets'][number] {
  const cells: CollabCell[] = []
  for (const [row, cols] of s.cells) {
    for (const [col, cell] of cols) cells.push(cellToDoc(row, col, cell, styleId))
  }
  return {
    id: s.id,
    name: s.name,
    rows: [...s.rows.live],
    cols: [...s.cols.live],
    cells,
    merges: s.merges.map(m => structuredClone(m)),
    // Only when set, so a doc without panes keeps the form of wire version 1.
    ...((s.frozen.rows || s.frozen.cols) && { frozen: { ...s.frozen } }),
    ...(s.colSizes.size && { colSizes: Object.fromEntries(s.colSizes) }),
    ...(s.rowSizes.size && { rowSizes: Object.fromEntries(s.rowSizes) }),
  }
}

/** The merges after a delete: the ends move inward, and a merge with no row or column goes away. */
function shrinkMerges(
  merges: CollabArea[],
  key: 'row' | 'col',
  ids: string[],
  gone: Set<string>,
): CollabArea[] {
  return merges.flatMap(area => {
    const from = ids.indexOf(area.start[key])
    const to = ids.indexOf(area.end[key])
    const keep = ids.slice(from, to + 1).filter(id => !gone.has(id))
    if (keep.length === 0) return []
    return [
      {
        start: { ...area.start, [key]: keep[0] },
        end: { ...area.end, [key]: keep[keep.length - 1] },
      },
    ]
  })
}

export class DocModel {
  sheets: ModelSheet[] = []
  names = new Map<string, string>()
  #removedSheets = new Set<string>()

  constructor(doc: CollabDoc, axes: Axes = {}) {
    const styles = new Map(Object.entries(doc.styles ?? {}))
    for (const s of doc.sheets) this.sheets.push(this.#load(s, axes[s.id], styles))
    for (const { name, ref } of doc.names ?? []) this.names.set(name, ref)
  }

  #load(
    s: CollabDoc['sheets'][number],
    axes: Axes[string] | undefined,
    styles: Map<string, CellStyle>,
  ): ModelSheet {
    const sheet = emptySheet(
      s.id,
      s.name,
      new Axis(s.rows, axes?.rows),
      new Axis(s.cols, axes?.cols),
    )
    sheet.merges = (s.merges ?? []).map(m => structuredClone(m))
    const { rows = 0, cols = 0 } = s.frozen ?? {}
    sheet.frozen = { rows, cols }
    loadSizes('col', sheet.colSizes, s.colSizes, sheet.cols)
    loadSizes('row', sheet.rowSizes, s.rowSizes, sheet.rows)
    for (const cell of s.cells) this.#put(sheet, cell.row, cell.col, cellState(cell, styles))
    return sheet
  }

  sheet(id: string) {
    return this.sheets.find(s => s.id === id)
  }

  cell(sheetId: string, row: string, col: string): Readonly<CellState> | undefined {
    const sheet = this.sheet(sheetId)
    return sheet && this.#cell(sheet, row, col)
  }

  #cell(sheet: ModelSheet, row: string, col: string) {
    return sheet.cells.get(row)?.get(col)
  }

  #put(sheet: ModelSheet, row: string, col: string, cell: CellState) {
    let cols = sheet.cells.get(row)
    if (isEmpty(cell)) {
      cols?.delete(col)
      return
    }
    if (!cols) sheet.cells.set(row, (cols = new Map()))
    cols.set(col, cell)
  }

  #update(sheet: ModelSheet, row: string, col: string, change: Partial<CellState>) {
    this.#put(sheet, row, col, { ...this.#cell(sheet, row, col), ...change })
  }

  #ctx(full: boolean): RefContext {
    return createRefContext({
      sheets: this.sheets.map(s => ({
        id: s.id,
        name: s.name,
        rows: full ? s.rows.all : s.rows.live,
        cols: full ? s.cols.all : s.cols.live,
      })),
    })
  }

  /** Moves the range ends of a late formula off deleted rows and columns. */
  #lateFormula(formula: string, sheetId: string): string {
    const withDead = this.sheets.filter(s => s.rows.dead.size || s.cols.dead.size)
    if (withDead.length === 0) return formula
    const ctx = this.#ctx(true)
    for (const s of withDead) {
      formula = shrinkDeleted(formula, sheetId, ctx, {
        sheet: s.id,
        rows: [...s.rows.dead],
        cols: [...s.cols.dead],
      })
    }
    return formula
  }

  /** Moves dead range ends inward in the full order; null when no live row or column is left. */
  #lateArea(sheet: ModelSheet, range: RangeRef): RangeRef | null {
    const out = structuredClone(range)
    for (const [key, axis] of [
      ['row', sheet.rows],
      ['col', sheet.cols],
    ] as const) {
      const from = axis.all.indexOf(range.start[key])
      const to = axis.all.indexOf(range.end[key])
      if (from < 0 || to < 0) return null
      const live = axis.all.slice(from, to + 1).filter(id => !axis.dead.has(id))
      if (live.length === 0) return null
      if (axis.dead.has(range.start[key])) out.start[key] = live[0]!
      if (axis.dead.has(range.end[key])) out.end[key] = live[live.length - 1]!
    }
    return out
  }

  #nameUsed(name: string, except?: string) {
    const n = name.toLowerCase()
    return this.sheets.some(s => s.id !== except && s.name.toLowerCase() === n)
  }

  /**
   * The op as the server applies it now, or null when it must drop. This is the only
   * transform: every op names IDs, so the server checks it against the current state.
   */
  normalize(op: CollabOp): CollabOp | null {
    if (isCell(op)) return this.#fitCell(op)
    if (isResize(op)) return this.#fitResize(op)
    if (isInsert(op)) return this.#fitInsert(op)
    if (isDelete(op)) return this.#fitDelete(op)
    if ('range' in op) {
      const sheet = this.sheet(op.range.sheet)
      const range = sheet && this.#lateArea(sheet, op.range)
      return range ? { ...op, range } : null
    }
    return this.#fits(op) ? op : null
  }

  /** The rows or the columns that the op names, or undefined when the sheet is not there. */
  #axisOf(op: AxisOp): Axis | undefined {
    const sheet = this.sheet(op.sheet)
    return isOnCols(op) ? sheet?.cols : sheet?.rows
  }

  #fitCell(op: CellOp): CellOp | null {
    const sheet = this.sheet(op.sheet)
    if (!sheet?.rows.has(op.row) || !sheet.cols.has(op.col)) return null
    if (op.type === 'setNote' || !op.formula) return op
    return { ...op, formula: this.#lateFormula(op.formula, op.sheet) }
  }

  #fitResize(op: ResizeOp): ResizeOp | null {
    const axis = this.#axisOf(op)
    const sizes = axis && fitSizes(isOnCols(op) ? 'col' : 'row', op.sizes, axis)
    return sizes ? { ...op, sizes } : null
  }

  #fitInsert(op: InsertOp): InsertOp | null {
    const axis = this.#axisOf(op)
    if (!axis || !isUnique(op.ids) || op.ids.some(id => axis.known(id))) return null
    if (op.before === null) return op
    return axis.known(op.before) ? { ...op, before: axis.nextLive(op.before) } : null
  }

  #fitDelete(op: DeleteOp): DeleteOp | null {
    const axis = this.#axisOf(op)
    const ids = [...new Set(op.ids)].filter(id => axis?.has(id))
    if (ids.length === 0) return null
    return ids.length === op.ids.length ? op : { ...op, ids }
  }

  /** True when an op on a sheet or on the names fits. */
  #fits(op: BookOp): boolean {
    switch (op.type) {
      case 'setName':
        return true
      case 'freeze':
        return Boolean(this.sheet(op.sheet))
      case 'addSheet':
        return this.#canAdd(op)
      case 'removeSheet':
        return this.sheets.length > 1 && Boolean(this.sheet(op.id))
      case 'renameSheet':
        return Boolean(this.sheet(op.id)) && !this.#nameUsed(op.name, op.id)
    }
  }

  #canAdd({ id, name, rows, cols }: OpOf<'addSheet'>): boolean {
    if (this.sheet(id) || this.#removedSheets.has(id) || this.#nameUsed(name)) return false
    return isUnique(rows) && isUnique(cols)
  }

  /**
   * Applies a normalized op, with the same rules as `Workbook.apply`. Give one `read` map to all
   * ops of a batch: it keeps the computed value of each cell before the batch, the last value the
   * engine read, and a formula keeps that value until the engine reports a change.
   */
  apply(op: CollabOp, read: ReadValues = new Map()): void {
    if (isCell(op)) this.#applyCell(op, read)
    else if (isResize(op)) {
      const sheet = this.sheet(op.sheet)!
      applySizes(isOnCols(op) ? sheet.colSizes : sheet.rowSizes, op.sizes)
    } else if (isInsert(op)) this.#axisOf(op)!.insert(op.ids, op.before)
    else if (isDelete(op)) this.#delete(op)
    else if ('range' in op) this.#applyRange(op)
    else this.#applyBook(op)
  }

  #applyCell(op: CellOp, read: ReadValues) {
    const sheet = this.sheet(op.sheet)!
    if (op.type === 'setNote') {
      this.#update(sheet, op.row, op.col, { note: op.note ?? undefined })
      return
    }
    const at = `${op.sheet} ${op.row} ${op.col}`
    if (!read.has(at)) read.set(at, this.#cell(sheet, op.row, op.col)?.computed)
    this.#update(sheet, op.row, op.col, {
      value: op.formula ? undefined : op.value,
      formula: op.formula,
      computed: op.formula ? read.get(at) : op.value,
    })
  }

  #applyRange(op: RangeOp) {
    const sheet = this.sheet(op.range.sheet)!
    if (op.type === 'merge') {
      sheet.merges = [...sheet.merges, { start: op.range.start, end: op.range.end }]
      return
    }
    if (op.type === 'unmerge') {
      sheet.merges = sheet.merges.filter(m => !sameArea(m, op.range))
      return
    }
    const change =
      op.type === 'setFormat'
        ? { format: op.format ?? undefined }
        : { style: op.style ?? undefined }
    for (const [row, col] of this.#cellsOf(sheet, op.range)) this.#update(sheet, row, col, change)
  }

  #applyBook(op: BookOp) {
    switch (op.type) {
      case 'freeze':
        this.sheet(op.sheet)!.frozen = { rows: op.rows, cols: op.cols }
        return
      case 'setName':
        if (op.ref === null) this.names.delete(op.name)
        else this.names.set(op.name, op.ref)
        return
      case 'addSheet':
        this.sheets.push(emptySheet(op.id, op.name, new Axis(op.rows), new Axis(op.cols)))
        return
      case 'removeSheet':
        this.sheets = this.sheets.filter(s => s.id !== op.id)
        this.#removedSheets.add(op.id)
        return
      case 'renameSheet':
        this.sheet(op.id)!.name = op.name
    }
  }

  *#cellsOf(sheet: ModelSheet, area: CollabArea): Generator<[string, string]> {
    const rows = sheet.rows.live
    const cols = sheet.cols.live
    const r0 = rows.indexOf(area.start.row)
    const r1 = rows.indexOf(area.end.row)
    const c0 = cols.indexOf(area.start.col)
    const c1 = cols.indexOf(area.end.col)
    if (r0 < 0 || r1 < 0 || c0 < 0 || c1 < 0) return
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) yield [rows[r]!, cols[c]!]
  }

  #delete(op: DeleteOp) {
    const sheet = this.sheet(op.sheet)!
    const rows = op.type === 'deleteRows'
    this.#shrinkFormulas({ sheet: op.sheet, [rows ? 'rows' : 'cols']: op.ids })
    const gone = new Set(op.ids)
    const axis = rows ? sheet.rows : sheet.cols
    sheet.merges = shrinkMerges(sheet.merges, rows ? 'row' : 'col', axis.live, gone)
    const sizes = rows ? sheet.rowSizes : sheet.colSizes
    // A row is one entry of the cells; a column is an entry of each row.
    const maps = rows ? [sizes, sheet.cells] : [sizes, ...sheet.cells.values()]
    for (const map of maps) for (const id of gone) map.delete(id)
    axis.remove(gone)
  }

  /** Moves the range ends of all the formulas and the names off the rows or columns to delete. */
  #shrinkFormulas(deletion: Deletion) {
    const ctx = this.#ctx(false)
    for (const s of this.sheets) {
      for (const cols of s.cells.values()) {
        for (const [col, cell] of cols) {
          if (!cell.formula) continue
          const formula = shrinkDeleted(cell.formula, s.id, ctx, deletion)
          if (formula !== cell.formula) cols.set(col, { ...cell, formula })
        }
      }
    }
    for (const [name, ref] of this.names) {
      this.names.set(name, shrinkDeleted(ref, deletion.sheet, ctx, deletion))
    }
  }

  /** Sets the computed values that the engine gives. A change for an empty cell is skipped. */
  take(changes: CellChange[]): void {
    for (const { sheet: id, row, col, value } of changes) {
      const sheet = this.sheet(id)
      const cell = sheet && this.#cell(sheet, row, col)
      if (sheet && cell) this.#put(sheet, row, col, { ...cell, computed: value })
    }
  }

  /** The doc for the engine. */
  sheetDoc(): SheetDoc {
    const doc = this.toDoc()
    return {
      sheets: doc.sheets.map(({ id, name, rows, cols, cells }) => ({
        id,
        name,
        rows,
        cols,
        cells: cells.flatMap(({ row, col, value, formula }) =>
          value === undefined && formula === undefined ? [] : [{ row, col, value, formula }],
        ),
      })),
      names: doc.names ?? [],
    }
  }

  /** The doc for the clients, with the computed values. Equal styles share one ID. */
  toDoc(): CollabDoc {
    const styles: Record<string, CellStyle> = {}
    const styleIds = new Map<string, string>()
    const styleId = (style: CellStyle) => {
      const key = JSON.stringify(style)
      let sid = styleIds.get(key)
      if (!sid) {
        sid = `st${styleIds.size + 1}`
        styleIds.set(key, sid)
        styles[sid] = style
      }
      return sid
    }
    const sheets = this.sheets.map(s => sheetToDoc(s, styleId))
    const names = [...this.names].map(([name, ref]) => ({ name, ref }))
    return { sheets, names, styles }
  }

  axes(): Axes {
    return Object.fromEntries(
      this.sheets.map(s => [s.id, { rows: [...s.rows.all], cols: [...s.cols.all] }]),
    )
  }
}
