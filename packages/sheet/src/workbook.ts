import { createAtom, latticeLocale } from '@ember-lattice/core'
import type { LatticeLocale } from '@ember-lattice/core'
import { isNumber } from '@sindresorhus/is'
import { createRefContext, toA1, toStored } from '@ember-lattice/formula'
import type {
  CellChange,
  CellRef,
  CellStyle,
  CellValue,
  FormulaEngine,
  RefContext,
  SheetOp,
} from '@ember-lattice/formula'
import { applyOp, setCell } from './apply-op.ts'
import { conditionalFormat } from './conditional.ts'
import { formatValue } from './format/index.ts'
import type { Formatted } from './format/index.ts'
import { parseInput, setCellOp } from './input.ts'
import { find, replaceOps } from './search.ts'
import type { SearchOptions } from './search.ts'
import { Sheet } from './sheet.ts'
import { applySizes } from './sizes.ts'
import type {
  ConditionalResult,
  InputResult,
  WorkbookDoc,
  WorkbookOp,
  WorkbookSheetData,
} from './types.ts'
import { validateCell } from './validation.ts'

const ENGINE_OPS = new Set<string>([
  'setCell',
  'insertRows',
  'deleteRows',
  'insertCols',
  'deleteCols',
  'setFormat',
  'setStyle',
  'merge',
  'unmerge',
  'setName',
  'addSheet',
  'removeSheet',
  'renameSheet',
])

const isEngineOp = (op: WorkbookOp): op is SheetOp => ENGINE_OPS.has(op.type)

function loadSheet(data: WorkbookSheetData): Sheet {
  const sheet = new Sheet(data.id, data.name, [...data.rows], [...data.cols])
  for (const { row, col, ...cell } of data.cells) {
    sheet.setCell(row, col, { ...cell, computed: cell.formula ? undefined : cell.value })
  }
  if (data.frozen) sheet.frozen = data.frozen
  sheet.colSizes = applySizes('col', {}, data.colSizes ?? {})
  sheet.rowSizes = applySizes('row', {}, data.rowSizes ?? {})
  sheet.merges = data.merges ?? []
  sheet.rules = data.rules ?? []
  sheet.validations = data.validations ?? []
  return sheet
}

/**
 * The sheet model: the sheets, named ranges and styles of one document. `apply` changes the
 * model at once (optimistic), then sends the engine ops and sets the computed values from the
 * `CellChange[]` that the engine gives back.
 */
export class Workbook {
  readonly engine: FormulaEngine
  readonly locale: string
  #sheets = createAtom<Sheet[]>([])
  #names = createAtom<Record<string, string>>({})
  /** Style ID to style. Cells with the same style share one ID. */
  styles = new Map<string, CellStyle>()
  #styleIds = new Map<string, string>()

  constructor(engine: FormulaEngine, options: { locale?: string } = {}) {
    this.engine = engine
    this.locale = options.locale ?? 'en-US'
  }

  get sheets(): Sheet[] {
    return this.#sheets.get()
  }
  set sheets(sheets: Sheet[]) {
    this.#sheets.set(sheets)
  }

  /** Name to the stored ref, without `=`. */
  get names(): Record<string, string> {
    return this.#names.get()
  }
  set names(names: Record<string, string>) {
    this.#names.set(names)
  }

  sheet(id: string): Sheet {
    const sheet = this.sheets.find(s => s.id === id)
    if (!sheet) throw new Error(`Lattice: no sheet with the ID "${id}"`)
    return sheet
  }

  /** A `RefContext` on the current row and column order. */
  refs(): RefContext {
    return createRefContext({ sheets: this.sheets })
  }

  async load(doc: WorkbookDoc): Promise<void> {
    this.styles = new Map(Object.entries(doc.styles ?? {}))
    this.#styleIds = new Map([...this.styles].map(([id, style]) => [JSON.stringify(style), id]))
    this.sheets = doc.sheets.map(loadSheet)
    this.names = Object.fromEntries((doc.names ?? []).map(n => [n.name, n.ref]))
    await this.engine.load({
      sheets: doc.sheets.map(({ id, name, rows, cols, cells }) => ({
        id,
        name,
        rows,
        cols,
        cells: cells.map(({ row, col, value, formula }) => ({ row, col, value, formula })),
      })),
      names: doc.names ?? [],
    })
    if (this.engine.watch) this.#take(await this.engine.watch(null))
  }

  /** Applies ops to the model at once, then gives the engine ops to the engine. */
  async apply(ops: WorkbookOp[]): Promise<CellChange[]> {
    // The computed value of each set cell before the batch: the last value the engine read. A
    // formula keeps it until the engine reports a change, also after a plain value in the batch.
    const read = new Map<string, CellValue | undefined>()
    for (const op of ops) {
      if (op.type === 'setCell') {
        const at = `${op.sheet} ${op.row} ${op.col}`
        if (!read.has(at)) read.set(at, this.sheet(op.sheet).cell(op.row, op.col)?.computed)
        setCell(this, op, read.get(at))
      } else applyOp(this, op)
    }
    const engineOps = ops.filter(isEngineOp)
    if (engineOps.length === 0) return []
    const changes = await this.engine.apply(engineOps)
    this.#take(changes)
    return changes
  }

  #take(changes: CellChange[]) {
    for (const { sheet, row, col, value } of changes) {
      const s = this.sheets.find(x => x.id === sheet)
      s?.updateCell(row, col, { computed: value })
    }
  }

  /** The ID of a style. Equal styles get the same ID. */
  styleId(style: CellStyle): string {
    const key = JSON.stringify(style)
    let id = this.#styleIds.get(key)
    if (!id) {
      let n = this.styles.size + 1
      // The IDs of a doc can have a gap.
      while (this.styles.has(`st${n}`)) n++
      id = `st${n}`
      this.#styleIds.set(key, id)
      this.styles.set(id, style)
    }
    return id
  }

  /** The text for the editor: the formula in A1, or the raw value. */
  formulaText(sheet: string, row: string, col: string): string {
    const cell = this.sheet(sheet).cell(row, col)
    if (cell?.formula) return toA1(cell.formula, sheet, this.refs())
    // All the digits, with a point: an edit with no change must give the same number.
    if (isNumber(cell?.value)) return String(cell.value)
    return formatValue(cell?.value, 'General', this.locale).text
  }

  /** The text to show: the computed value with the number format of the cell. */
  display(sheet: string, row: string, col: string): Formatted {
    const cell = this.sheet(sheet).cell(row, col)
    return formatValue(cell?.computed, cell?.format, this.locale)
  }

  /**
   * Sets a cell from typed text. A formula goes from A1 to the stored form. A value must pass
   * the data validation of the cell; if not, the cell keeps its value and the result has the
   * note to show. `locale` gives the default notes (ADR 0024). Without it, they are in English.
   */
  async setInput(
    sheet: string,
    row: string,
    col: string,
    text: string,
    locale?: LatticeLocale,
  ): Promise<InputResult> {
    const input = parseInput(text)
    if (!input.formula && input.value !== undefined) {
      const check = await this.validate(sheet, row, col, input.value, locale)
      if (!check.ok) return check
    }
    await this.apply([setCellOp({ sheet, row, col }, input, f => toStored(f, sheet, this.refs()))])
    return { ok: true }
  }

  /** Defines a named range from A1 text, for example `Data!$A$1:$B$9`. */
  async defineName(name: string, a1: string): Promise<void> {
    const ref = toStored(a1, this.sheets[0]?.id ?? '', this.refs())
    await this.apply([{ type: 'setName', name, ref }])
  }

  nameText(name: string): string | undefined {
    const ref = Object.hasOwn(this.names, name) ? this.names[name] : undefined
    return ref === undefined ? undefined : toA1(ref, this.sheets[0]?.id ?? '', this.refs())
  }

  /** The conditional format of a cell: styles, a color scale fill and a data bar. */
  async conditionalFormat(sheetId: string, row: string, col: string): Promise<ConditionalResult> {
    return conditionalFormat(this, this.sheet(sheetId), row, col)
  }

  /** Checks a value against the data validation of a cell. `locale` gives the default notes. */
  async validate(
    sheetId: string,
    row: string,
    col: string,
    value: CellValue,
    locale: LatticeLocale = latticeLocale(undefined, undefined, this.locale),
  ): Promise<InputResult> {
    return validateCell(this, { sheet: this.sheet(sheetId), row, col }, value, locale)
  }

  /**
   * Finds cells whose shown text holds `query`. With `formulas`, a formula cell is searched by
   * its A1 text. Results are in sheet, row and column order.
   */
  find(query: string, options: SearchOptions = {}): CellRef[] {
    return find(this, query, options)
  }

  /**
   * Replaces `query` in the raw text of values and, with `formulas`, in the A1 text of formulas.
   * The stored ID form is never searched. Gives the count of changed cells.
   */
  async replace(query: string, replacement: string, options: SearchOptions = {}): Promise<number> {
    if (query === '') return 0
    const ops = replaceOps(this, query, replacement, options)
    if (ops.length) await this.apply(ops)
    return ops.length
  }
}
