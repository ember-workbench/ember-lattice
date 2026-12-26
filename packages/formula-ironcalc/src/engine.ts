import is from '@sindresorhus/is'
import init, { initSync, Model } from '@ironcalc/wasm'
import {
  createRefContext,
  printStored,
  scanStored,
  shrinkDeleted,
  storedRefs,
  toA1,
} from '@ember-lattice/formula'
import type {
  CellChange,
  CellData,
  Deletion,
  CellValue,
  FormulaEngine,
  FunctionInfo,
  RefContext,
  SheetData,
  SheetDoc,
  SheetOp,
  WatchRange,
} from '@ember-lattice/formula'
import { FUNCTION_NAMES, signatureOf } from './functions'

export interface IronCalcOptions {
  /** The `.wasm` bytes or a compiled module. Without it, the browser fetches the file by URL. */
  wasm?: BufferSource | WebAssembly.Module
  locale?: string
  timezone?: string
}

// Lattice owns the display formats; IronCalc only computes. This format makes IronCalc print
// each number in a form `Number()` reads: dates as serials, 15 significant digits. The
// one-digit exponent avoids an IronCalc bug with 3-digit exponents (`E+30300` for `E+300`).
const READ_FORMAT = '0.00000000000000E+0'
const EVAL_SHEET = '__lattice_eval__'

// `getCellType` codes in IronCalc 0.9.1.
const TEXT = 2
const BOOLEAN = 4
const ERROR = 16

/** A cell on a sheet, with its new value or its new stored formula. */
interface CellInput extends CellData {
  sheet: string
}

interface SheetState {
  id: string
  name: string
  rows: string[]
  cols: string[]
  rowIndex: Map<string, number>
  colIndex: Map<string, number>
}

type Grid<T> = Map<string, Map<string, Map<string, T>>>

function gridSet<T>(grid: Grid<T>, sheet: string, row: string, col: string, value: T) {
  let rows = grid.get(sheet)
  if (!rows) grid.set(sheet, (rows = new Map()))
  let cols = rows.get(row)
  if (!cols) rows.set(row, (cols = new Map()))
  cols.set(col, value)
}

function eachCell<T>(
  grid: Grid<T>,
  fn: (sheet: string, row: string, col: string, value: T) => void,
) {
  for (const [sheet, rows] of grid) {
    for (const [row, cols] of rows) {
      for (const [col, value] of cols) fn(sheet, row, col, value)
    }
  }
}

function eachInRange(
  { sheet, rows, cols }: WatchRange,
  fn: (sheet: string, row: string, col: string) => void,
) {
  for (const row of rows) for (const col of cols) fn(sheet, row, col)
}

/** Removes rows or columns of one sheet from a grid. */
function dropIds(grid: Grid<unknown>, sheet: string, axis: 'rows' | 'cols', ids: Set<string>) {
  const rows = grid.get(sheet)
  if (!rows) return
  if (axis === 'rows') for (const id of ids) rows.delete(id)
  else for (const cols of rows.values()) for (const id of ids) cols.delete(id)
}

const indexOf = (ids: string[]) => new Map(ids.map((id, i) => [id, i]))

let loaded: Promise<void> | undefined

function loadWasm(wasm: IronCalcOptions['wasm']): Promise<void> {
  if (wasm) {
    initSync({ module: wasm })
    return Promise.resolve()
  }
  loaded ??= init().then(
    () => undefined,
    (error: unknown) => {
      // The next engine can try again, for example when the network is back.
      loaded = undefined
      throw error
    },
  )
  return loaded
}

/** Loads the IronCalc WASM module and gives a new engine. */
export async function createIronCalcEngine(options: IronCalcOptions = {}) {
  await loadWasm(options.wasm)
  return new IronCalcEngine(options)
}

/**
 * A `FormulaEngine` on IronCalc. IronCalc stores A1 formulas, so the engine converts the
 * stored ID refs to A1 when a formula is set. IronCalc moves its own refs on insert and
 * delete. IronCalc recalculates the full workbook and does not list the changed cells, so
 * `apply` reads the watched cells again and gives the values that changed.
 */
export class IronCalcEngine implements FormulaEngine {
  #options: IronCalcOptions
  #model: Model | undefined
  #sheets: SheetState[] = []
  #ctx: RefContext | undefined
  /** The cells with content. */
  #content: Grid<true> = new Map()
  /** The stored formulas that hold a range, for the range shrink on delete. */
  #ranges: Grid<string> = new Map()
  /** The last values read for the watched cells. */
  #values: Grid<CellValue> = new Map()
  #watch: WatchRange[] | null = null

  constructor(options: IronCalcOptions = {}) {
    this.#options = options
  }

  get #m(): Model {
    if (!this.#model) throw new Error('Lattice: call load() before you use the engine')
    return this.#model
  }

  async load(doc: SheetDoc): Promise<void> {
    this.#model?.free()
    const { locale = 'en', timezone = 'UTC' } = this.#options
    const m = (this.#model = new Model('lattice', locale, timezone, 'en'))
    this.#sheets = []
    this.#content = new Map()
    this.#ranges = new Map()
    this.#values = new Map()
    this.#ctx = undefined
    m.pauseEvaluation()
    doc.sheets.forEach((sheet, i) => this.#addSheet(sheet, i))
    this.#addNames(m, doc.names ?? [])
    for (const sheet of doc.sheets) {
      for (const cell of sheet.cells) {
        this.#setCell({ sheet: sheet.id, ...cell })
      }
    }
    m.resumeEvaluation()
    m.evaluate()
    this.#diff()
  }

  async apply(ops: SheetOp[]): Promise<CellChange[]> {
    const m = this.#m
    const touched: Grid<true> = new Map()
    m.pauseEvaluation()
    try {
      for (const op of ops) this.#apply(op, touched)
    } finally {
      m.resumeEvaluation()
    }
    m.evaluate()
    const changes = this.#diff(touched)
    // A cleared cell has no content after its change is out. A cell that a later op in the
    // batch deleted has no value here, so it is skipped.
    eachCell(touched, (sheet, row, col) => {
      if (this.#values.get(sheet)?.get(row)?.get(col) === null) {
        this.#content.get(sheet)?.get(row)?.delete(col)
      }
    })
    return changes
  }

  async evaluate(sheet: string, formula: string): Promise<CellValue> {
    const m = this.#m
    this.#sheetState(sheet)
    // A ref with no sheet is on `sheet`, not on the scratch sheet.
    const qualified = scanStored(formula)
      .map(t => (t.kind === 'ref' ? printStored({ sheet, ...t.ref }) : t.text))
      .join('')
    const a1 = toA1(qualified, sheet, this.#refs())
    m.newSheet()
    const index = this.#sheets.length
    m.renameSheet(index, EVAL_SHEET)
    try {
      m.setUserInput(index, 1, 1, a1)
      this.#readFormat(index, 1, 1)
      m.evaluate()
      return readCell(m, index, 1, 1)
    } finally {
      m.deleteSheet(index)
    }
  }

  functions(): FunctionInfo[] {
    return FUNCTION_NAMES.map(name => ({ name, signature: signatureOf(name) }))
  }

  async watch(ranges: WatchRange[] | null): Promise<CellChange[]> {
    this.#watch = ranges
    this.#values = new Map()
    this.#diff()
    const out: CellChange[] = []
    this.#eachWatched(new Map(), (sheet, row, col) => {
      const value = this.#values.get(sheet)?.get(row)?.get(col)
      if (value !== undefined) out.push({ sheet, row, col, value })
    })
    return out
  }

  dispose(): void {
    this.#model?.free()
    this.#model = undefined
  }

  #refs(): RefContext {
    return (this.#ctx ??= createRefContext({ sheets: this.#sheets }))
  }

  #sheetState(id: string): SheetState {
    const sheet = this.#sheets.find(s => s.id === id)
    if (!sheet) throw new Error(`Lattice: no sheet with the ID "${id}"`)
    return sheet
  }

  #sheetIndex(id: string): number {
    return this.#sheets.indexOf(this.#sheetState(id))
  }

  #a1Name(ref: string): string {
    const first = this.#sheets[0]?.id ?? ''
    return toA1(ref, first, this.#refs())
  }

  #addSheet({ id, name, rows, cols }: Omit<SheetData, 'cells'>, index: number) {
    const m = this.#m
    if (index > 0) m.newSheet()
    m.renameSheet(index, name)
    this.#sheets.push({
      id,
      name,
      rows: [...rows],
      cols: [...cols],
      rowIndex: indexOf(rows),
      colIndex: indexOf(cols),
    })
    this.#ctx = undefined
  }

  #readFormat(sheet: number, row: number, column: number) {
    this.#m.updateRangeStyle({ sheet, row, column, width: 1, height: 1 }, 'num_fmt', READ_FORMAT)
  }

  #position(sheetId: string, row: string, col: string) {
    const sheet = this.#sheetState(sheetId)
    const r = sheet.rowIndex.get(row)
    const c = sheet.colIndex.get(col)
    if (r === undefined || c === undefined) {
      throw new Error(`Lattice: no cell at row "${row}", column "${col}" on sheet "${sheetId}"`)
    }
    return { sheet: this.#sheets.indexOf(sheet), row: r + 1, col: c + 1 }
  }

  #setCell({ sheet, row, col, value, formula }: CellInput) {
    const m = this.#m
    const at = this.#position(sheet, row, col)
    const input = formula ? toA1(formula, sheet, this.#refs()) : toInput(value)
    if (formula && storedRefs(formula).some(ref => ref.end)) {
      gridSet(this.#ranges, sheet, row, col, formula)
    } else this.#ranges.get(sheet)?.get(row)?.delete(col)
    if (input === '') m.rangeClearContents(at.sheet, at.row, at.col, at.row, at.col)
    else {
      m.setUserInput(at.sheet, at.row, at.col, input)
      // After the input: IronCalc gives a formula such as `=DATE()` its own format on input.
      this.#readFormat(at.sheet, at.row, at.col)
      gridSet(this.#content, sheet, row, col, true)
    }
  }

  #apply(op: SheetOp, touched: Grid<true>) {
    switch (op.type) {
      case 'setCell':
        this.#setCell(op)
        gridSet(touched, op.sheet, op.row, op.col, true)
        return
      case 'insertRows':
      case 'insertCols':
        this.#insert(op)
        return
      case 'deleteRows':
      case 'deleteCols':
        this.#delete(op)
        return
      case 'setName':
        this.#setName(op.name, op.ref)
        return
      default:
        this.#applyToSheets(op)
    }
  }

  #applyToSheets(op: SheetOp) {
    const m = this.#m
    switch (op.type) {
      case 'addSheet':
        this.#addSheet(op, this.#sheets.length)
        return
      case 'removeSheet': {
        m.deleteSheet(this.#sheetIndex(op.id))
        this.#sheets = this.#sheets.filter(s => s.id !== op.id)
        for (const grid of [this.#content, this.#ranges, this.#values]) grid.delete(op.id)
        this.#ctx = undefined
        return
      }
      case 'renameSheet':
        m.renameSheet(this.#sheetIndex(op.id), op.name)
        this.#sheetState(op.id).name = op.name
        this.#ctx = undefined
    }
    // Formats, styles and merges are Lattice state. They do not change a computed value.
  }

  #insert(op: Extract<SheetOp, { type: 'insertRows' | 'insertCols' }>) {
    const m = this.#m
    const sheet = this.#sheetState(op.sheet)
    const rows = op.type === 'insertRows'
    const ids = rows ? sheet.rows : sheet.cols
    const at =
      op.before === null ? ids.length : (rows ? sheet.rowIndex : sheet.colIndex).get(op.before)
    if (at === undefined) throw new Error(`Lattice: no row or column "${op.before}"`)
    const index = this.#sheets.indexOf(sheet)
    if (rows) m.insertRows(index, at + 1, op.ids.length)
    else m.insertColumns(index, at + 1, op.ids.length)
    ids.splice(at, 0, ...op.ids)
    this.#reindex(sheet)
  }

  #delete(op: Extract<SheetOp, { type: 'deleteRows' | 'deleteCols' }>) {
    const m = this.#m
    const sheet = this.#sheetState(op.sheet)
    const axis = op.type === 'deleteRows' ? 'rows' : 'cols'
    const map = axis === 'rows' ? sheet.rowIndex : sheet.colIndex
    const index = this.#sheets.indexOf(sheet)
    const positions = op.ids.map(id => map.get(id)).filter(i => i !== undefined)
    const shrunk = this.#shrink({ sheet: op.sheet, [axis]: op.ids })
    // Delete runs from the bottom, so the earlier positions stay correct.
    for (const [start, count] of runs(positions)) {
      if (axis === 'rows') m.deleteRows(index, start + 1, count)
      else m.deleteColumns(index, start + 1, count)
    }
    const gone = new Set(op.ids)
    sheet[axis] = sheet[axis].filter(id => !gone.has(id))
    for (const grid of [this.#content, this.#ranges, this.#values]) {
      dropIds(grid, op.sheet, axis, gone)
    }
    this.#reindex(sheet)
    for (const cell of shrunk) this.#setCell(cell)
  }

  /**
   * Adds the names of a doc. IronCalc refuses a name whose row, column or sheet is gone, and a name
   * that is not a ref, such as `=Data!$A$2`. A doc can have such a name. Without the name, the doc
   * loads, and a formula with the name gives `#NAME?`.
   */
  #addNames(m: Model, names: NonNullable<SheetDoc['names']>) {
    for (const { name, ref } of names) {
      try {
        m.newDefinedName(name, null, this.#a1Name(ref))
      } catch {
        // The other names and the cells of the doc still load.
      }
    }
  }

  #setName(name: string, ref: string | null) {
    const m = this.#m
    const exists = m.getDefinedNameList().some(n => n.name.toUpperCase() === name.toUpperCase())
    if (ref === null) {
      if (exists) m.deleteDefinedName(name, null)
    } else if (exists) m.updateDefinedName(name, null, name, null, this.#a1Name(ref))
    else m.newDefinedName(name, null, this.#a1Name(ref))
  }

  /**
   * IronCalc 0.9.1 turns a range end that a delete removes into `#REF!`. Excel moves the end
   * inward. Gives the range formulas to set again after the delete, with the ends moved. A range
   * that loses all its rows or columns is set again as it is: it prints as `#REF!`, as on a fresh
   * load (IronCalc gives `#VALUE!` for it after its own delete).
   */
  #shrink(deletion: Deletion) {
    const out: (CellInput & { formula: string })[] = []
    // Two sets: a row and a column can have the same ID.
    const goneRows = new Set(deletion.rows)
    const goneCols = new Set(deletion.cols)
    eachCell(this.#ranges, (sheet, row, col, formula) => {
      if (sheet === deletion.sheet && (goneRows.has(row) || goneCols.has(col))) return
      const next = shrinkDeleted(formula, sheet, this.#refs(), deletion)
      const isGone = (at: { row?: string; col?: string } | undefined) =>
        goneRows.has(at?.row ?? '') || goneCols.has(at?.col ?? '')
      const lost = storedRefs(next).some(
        ref => (ref.sheet ?? sheet) === deletion.sheet && (isGone(ref.start) || isGone(ref.end)),
      )
      if (next !== formula || lost) out.push({ sheet, row, col, formula: next })
    })
    return out
  }

  #reindex(sheet: SheetState) {
    sheet.rowIndex = indexOf(sheet.rows)
    sheet.colIndex = indexOf(sheet.cols)
    this.#ctx = undefined
  }

  #eachWatched(touched: Grid<true>, fn: (sheet: string, row: string, col: string) => void) {
    if (this.#watch) {
      for (const range of this.#watch) eachInRange(range, fn)
      return
    }
    eachCell(this.#content, fn)
    eachCell(touched, (sheet, row, col) => {
      if (!this.#content.get(sheet)?.get(row)?.has(col)) fn(sheet, row, col)
    })
  }

  /** Reads the watched cells and gives the values that differ from the last read. */
  #diff(touched: Grid<true> = new Map()): CellChange[] {
    const changes: CellChange[] = []
    const m = this.#m
    const sheets = new Map(this.#sheets.map((sheet, index) => [sheet.id, { sheet, index }]))
    this.#eachWatched(touched, (sheetId, row, col) => {
      const at = sheets.get(sheetId)
      const r = at?.sheet.rowIndex.get(row)
      const c = at?.sheet.colIndex.get(col)
      if (!at || r === undefined || c === undefined) return
      const value = readCell(m, at.index, r + 1, c + 1)
      const prev = this.#values.get(sheetId)?.get(row)?.get(col)
      if (prev === undefined ? value !== null : !sameValue(prev, value)) {
        changes.push({ sheet: sheetId, row, col, value })
      }
      gridSet(this.#values, sheetId, row, col, value)
    })
    return changes
  }
}

function sameValue(a: CellValue, b: CellValue): boolean {
  if (is.plainObject(a) && is.plainObject(b)) {
    return a.error === b.error
  }
  return a === b
}

/** Groups positions into runs of `[start, count]`, from the last run to the first. */
function runs(positions: number[]): [number, number][] {
  const sorted = [...new Set(positions)].sort((a, b) => b - a)
  const out: [number, number][] = []
  for (const p of sorted) {
    const last = out[out.length - 1]
    if (last && last[0] - 1 === p) {
      last[0] = p
      last[1]++
    } else out.push([p, 1])
  }
  return out
}

function toInput(value: CellValue | undefined): string {
  if (is.nullOrUndefined(value)) return ''
  if (is.boolean(value)) return value ? 'TRUE' : 'FALSE'
  if (is.number(value) || is.nan(value)) return Number.isFinite(value) ? String(value) : '#NUM!'
  if (is.string(value)) return value === '' ? '' : `'${value}`
  return value.error
}

function readCell(m: Model, sheet: number, row: number, col: number): CellValue {
  const type = m.getCellType(sheet, row, col)
  const text = m.getFormattedCellValue(sheet, row, col)
  if (type === TEXT) return text
  if (type === BOOLEAN) return text === 'TRUE'
  if (type === ERROR) return { error: text }
  if (text === '') return null
  const n = Number(text)
  return Number.isNaN(n) ? text : n
}
