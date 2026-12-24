import { createAtom, latticeLocale } from '@ember-lattice/core'
import type { LatticeLocale } from '@ember-lattice/core'
import { isBoolean, isNumber, isString } from '@sindresorhus/is'
import {
  createRefContext,
  fromR1C1,
  printStored,
  scanStored,
  shrinkDeleted,
  toA1,
  toR1C1,
  toStored,
} from '@ember-lattice/formula'
import type {
  CellChange,
  CellRef,
  CellStyle,
  CellValue,
  FormulaEngine,
  IdRef,
  RefContext,
  SheetOp,
} from '@ember-lattice/formula'
import { formatValue } from './format/index.ts'
import type { Formatted } from './format/index.ts'
import { Sheet } from './sheet.ts'
import { applySizes } from './sizes.ts'
import type {
  Area,
  ConditionalResult,
  ConditionalRule,
  InputResult,
  Validation,
  WorkbookDoc,
  WorkbookOp,
} from './types.ts'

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

/** The most cells of one range that a formula rule reads for tracking. */
const READ_LIMIT = 1000

const isEngineOp = (op: WorkbookOp): op is SheetOp => ENGINE_OPS.has(op.type)

const sameArea = (a: Area, b: Area) =>
  a.start.row === b.start.row &&
  a.start.col === b.start.col &&
  a.end.row === b.end.row &&
  a.end.col === b.end.col

/** The cells of a ref. A ref to whole columns or rows has no row or no column. */
function areaOf(sheet: Sheet, ref: IdRef): Area {
  const end = ref.end ?? ref.start
  return {
    start: { row: ref.start.row ?? sheet.rows[0] ?? '', col: ref.start.col ?? sheet.cols[0] ?? '' },
    end: { row: end.row ?? sheet.rows.at(-1) ?? '', col: end.col ?? sheet.cols.at(-1) ?? '' },
  }
}

/** Reads typed text: a formula, a number, a boolean or text. */
function parseInput(text: string): { value?: CellValue; formula?: string } {
  if (text === '') return {}
  if (text.startsWith('=') && text.length > 1) return { formula: text }
  const n = Number(text.trim())
  if (text.trim() !== '' && Number.isFinite(n)) return { value: n }
  const upper = text.toUpperCase()
  if (upper === 'TRUE' || upper === 'FALSE') return { value: upper === 'TRUE' }
  return { value: text }
}

function literal(value: CellValue): string {
  if (isNumber(value)) return String(value)
  if (isBoolean(value)) return value ? 'TRUE' : 'FALSE'
  if (isString(value)) return `"${value.replace(/"/g, '""')}"`
  return value === null ? '""' : value.error
}

function mix(a: string, b: string, t: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16)
  return (
    '#' +
    [0, 1, 2]
      .map(i => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t))
      .map(v => v.toString(16).padStart(2, '0'))
      .join('')
  )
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
    this.sheets = doc.sheets.map(data => {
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
    })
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
        this.#apply(op, read.get(at))
      } else this.#apply(op)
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

  #apply(op: WorkbookOp, read?: CellValue) {
    switch (op.type) {
      case 'setCell': {
        const sheet = this.sheet(op.sheet)
        sheet.updateCell(op.row, op.col, {
          value: op.formula ? undefined : op.value,
          formula: op.formula,
          computed: op.formula ? read : op.value,
        })
        return
      }
      case 'insertRows':
      case 'insertCols': {
        const sheet = this.sheet(op.sheet)
        const key = op.type === 'insertRows' ? 'rows' : 'cols'
        const ids = [...sheet[key]]
        const at = op.before === null ? ids.length : ids.indexOf(op.before)
        if (at < 0) throw new Error(`Lattice: no row or column "${op.before}"`)
        ids.splice(at, 0, ...op.ids)
        sheet[key] = ids
        return
      }
      case 'deleteRows':
      case 'deleteCols':
        return this.#delete(op)
      case 'setFormat':
      case 'setStyle': {
        const sheet = this.sheet(op.range.sheet)
        const change =
          op.type === 'setFormat'
            ? { format: op.format ?? undefined }
            : { style: op.style ? this.styleId(op.style) : undefined }
        for (const [row, col] of sheet.cellsOf(op.range)) sheet.updateCell(row, col, change)
        return
      }
      case 'merge': {
        const sheet = this.sheet(op.range.sheet)
        sheet.merges = [...sheet.merges, { start: op.range.start, end: op.range.end }]
        return
      }
      case 'unmerge': {
        const sheet = this.sheet(op.range.sheet)
        sheet.merges = sheet.merges.filter(m => !sameArea(m, op.range))
        return
      }
      case 'setName': {
        // A map, so a name such as `__proto__` is a plain key.
        const names = new Map(Object.entries(this.names))
        if (op.ref === null) names.delete(op.name)
        else names.set(op.name, op.ref)
        this.names = Object.fromEntries(names)
        return
      }
      case 'addSheet':
        this.sheets = [...this.sheets, new Sheet(op.id, op.name, [...op.rows], [...op.cols])]
        return
      case 'removeSheet':
        this.sheets = this.sheets.filter(s => s.id !== op.id)
        return
      case 'renameSheet':
        this.sheet(op.id).name = op.name
        return
      case 'setNote':
        this.sheet(op.sheet).updateCell(op.row, op.col, { note: op.note ?? undefined })
        return
      case 'freeze':
        this.sheet(op.sheet).frozen = { rows: op.rows, cols: op.cols }
        return
      case 'resizeCols': {
        const sheet = this.sheet(op.sheet)
        sheet.colSizes = applySizes('col', sheet.colSizes, op.sizes)
        return
      }
      case 'resizeRows': {
        const sheet = this.sheet(op.sheet)
        sheet.rowSizes = applySizes('row', sheet.rowSizes, op.sizes)
        return
      }
      case 'addRule': {
        const sheet = this.sheet(op.sheet)
        sheet.rules = [...sheet.rules, op.rule]
        return
      }
      case 'removeRule': {
        const sheet = this.sheet(op.sheet)
        sheet.rules = sheet.rules.filter(r => r.id !== op.id)
        return
      }
      case 'addValidation': {
        const sheet = this.sheet(op.sheet)
        sheet.validations = [...sheet.validations, op.validation]
        return
      }
      case 'removeValidation': {
        const sheet = this.sheet(op.sheet)
        sheet.validations = sheet.validations.filter(v => v.id !== op.id)
      }
    }
  }

  #delete(op: Extract<SheetOp, { type: 'deleteRows' | 'deleteCols' }>) {
    const sheet = this.sheet(op.sheet)
    const rows = op.type === 'deleteRows'
    const deletion = { sheet: op.sheet, [rows ? 'rows' : 'cols']: op.ids }
    const ctx = this.refs()
    // Move range ends inward, as Excel does, with the order from before the delete.
    for (const s of this.sheets) {
      for (const [row, col, cell] of [...s.entries()]) {
        if (!cell.formula) continue
        const formula = shrinkDeleted(cell.formula, s.id, ctx, deletion)
        if (formula !== cell.formula) s.updateCell(row, col, { formula })
      }
    }
    this.names = Object.fromEntries(
      Object.entries(this.names).map(([name, ref]) => [
        name,
        shrinkDeleted(ref, op.sheet, ctx, deletion),
      ]),
    )
    const gone = new Set(op.ids)
    const shrink = (area: Area): Area | undefined => {
      const key = rows ? 'row' : 'col'
      const ids = rows ? sheet.rows : sheet.cols
      const from = ids.indexOf(area.start[key])
      const to = ids.indexOf(area.end[key])
      const keep = ids.slice(from, to + 1).filter(id => !gone.has(id))
      if (keep.length === 0) return undefined
      return {
        start: { ...area.start, [key]: keep[0] },
        end: { ...area.end, [key]: keep[keep.length - 1] },
      }
    }
    const shrinkAll = <T extends { range: Area }>(items: T[]) =>
      items.flatMap(item => {
        const range = shrink(item.range)
        return range ? [{ ...item, range }] : []
      })
    // The formula of a rule is for the top-left cell of its range, so it moves with that cell.
    const moved = (range: Area, formula: string) => {
      const start = shrink(range)?.start ?? range.start
      return this.#formulaAt(sheet, range, formula, start.row, start.col)
    }
    for (const s of this.sheets) {
      const text = (range: Area, formula: string) =>
        shrinkDeleted(s === sheet ? moved(range, formula) : formula, s.id, ctx, deletion)
      if (s.rules.some(r => r.kind === 'formula')) {
        s.rules = s.rules.map(r =>
          r.kind === 'formula' ? { ...r, formula: text(r.range, r.formula) } : r,
        )
      }
      if (s.validations.some(v => v.rule.kind === 'formula')) {
        s.validations = s.validations.map(v =>
          v.rule.kind === 'formula'
            ? { ...v, rule: { ...v.rule, formula: text(v.range, v.rule.formula) } }
            : v,
        )
      }
    }
    sheet.merges = sheet.merges.flatMap(m => shrink(m) ?? [])
    sheet.rules = shrinkAll(sheet.rules)
    sheet.validations = shrinkAll(sheet.validations)
    sheet.dropCells(rows ? gone : new Set(), rows ? new Set() : gone)
    const drop = Object.fromEntries(op.ids.map(id => [id, null]))
    if (rows) sheet.rowSizes = applySizes('row', sheet.rowSizes, drop)
    else sheet.colSizes = applySizes('col', sheet.colSizes, drop)
    if (rows) sheet.rows = sheet.rows.filter(id => !gone.has(id))
    else sheet.cols = sheet.cols.filter(id => !gone.has(id))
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
    const formula = input.formula && toStored(input.formula, sheet, this.refs())
    await this.apply([
      formula
        ? { type: 'setCell', sheet, row, col, formula }
        : { type: 'setCell', sheet, row, col, value: input.value ?? null },
    ])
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

  /** A stored formula for the top-left cell of `area`, moved to the cell at `row`, `col`. */
  #formulaAt(sheet: Sheet, area: Area, formula: string, row: string, col: string): string {
    const ctx = this.refs()
    const from = {
      row: sheet.rows.indexOf(area.start.row),
      col: sheet.cols.indexOf(area.start.col),
    }
    const to = { row: sheet.rows.indexOf(row), col: sheet.cols.indexOf(col) }
    const moved = fromR1C1(toR1C1(toA1(formula, sheet.id, ctx), from), to)
    return toStored(moved, sheet.id, ctx)
  }

  /** The conditional format of a cell: styles, a color scale fill and a data bar. */
  async conditionalFormat(sheetId: string, row: string, col: string): Promise<ConditionalResult> {
    const sheet = this.sheet(sheetId)
    const value = sheet.cell(row, col)?.computed
    const out: ConditionalResult = {}
    const rules = sheet.rules.filter(rule => sheet.contains(rule.range, row, col))
    // All the tracked reads are before the first `await`: a read after it does not count.
    const formulas = new Map<ConditionalRule, string>()
    for (const rule of rules) {
      if (rule.kind !== 'formula') continue
      const formula = this.#formulaAt(sheet, rule.range, rule.formula, row, col)
      this.#readRefs(sheet, formula)
      formulas.set(rule, formula)
    }
    for (const rule of rules) {
      if (rule.kind === 'colorScale' || rule.kind === 'dataBar') {
        if (!isNumber(value)) continue
        const t = this.#position(sheet, rule, value)
        if (rule.kind === 'dataBar') out.bar = { length: t, color: rule.color }
        else if (rule.mid) {
          out.fill = t < 0.5 ? mix(rule.min, rule.mid, t * 2) : mix(rule.mid, rule.max, t * 2 - 1)
        } else out.fill = mix(rule.min, rule.max, t)
        continue
      }
      if (await this.#ruleMatches(sheet, rule, value, formulas.get(rule))) {
        out.style = { ...out.style, ...rule.style }
      }
    }
    return out
  }

  /**
   * Reads the cells of a formula, so a tracked reader runs again when one of them changes.
   * shortcut: only the first `READ_LIMIT` cells of a range. Each visible cell reads its own refs.
   */
  #readRefs(sheet: Sheet, formula: string) {
    for (const t of scanStored(formula)) {
      if (t.kind !== 'ref') continue
      const target = this.sheets.find(s => s.id === (t.ref.sheet ?? sheet.id))
      if (!target) continue
      let left = READ_LIMIT
      for (const [row, col] of target.cellsOf(areaOf(target, t.ref))) {
        if (left-- === 0) break
        void target.cell(row, col)?.computed
      }
    }
  }

  /** Where a value is between the minimum and the maximum of the rule range, from 0 to 1. */
  #position(sheet: Sheet, rule: ConditionalRule, value: number): number {
    const values = [...sheet.cellsOf(rule.range)]
      .map(([r, c]) => sheet.cell(r, c)?.computed)
      .filter(isNumber)
    // Not `Math.min(...values)`: a large range has more values than a call can have arguments.
    const min = values.reduce((a, b) => Math.min(a, b))
    const max = values.reduce((a, b) => Math.max(a, b))
    return max === min ? 1 : (value - min) / (max - min)
  }

  async #ruleMatches(
    sheet: Sheet,
    rule: Extract<ConditionalRule, { style: CellStyle }>,
    value: CellValue | undefined,
    formula = '',
  ): Promise<boolean> {
    if (rule.kind === 'formula') {
      return (await this.engine.evaluate(sheet.id, formula)) === true
    }
    if (!isNumber(value) && !isString(value)) return false
    if (rule.kind === 'between') return isNumber(value) && value >= rule.min && value <= rule.max
    const v = rule.value
    switch (rule.op) {
      case '>':
        return value > v
      case '<':
        return value < v
      case '>=':
        return value >= v
      case '<=':
        return value <= v
      case '=':
        return value === v
      case '<>':
        return value !== v
    }
  }

  /** Checks a value against the data validation of a cell. `locale` gives the default notes. */
  async validate(
    sheetId: string,
    row: string,
    col: string,
    value: CellValue,
    locale: LatticeLocale = latticeLocale(undefined, undefined, this.locale),
  ): Promise<InputResult> {
    const sheet = this.sheet(sheetId)
    for (const validation of sheet.validations) {
      if (!sheet.contains(validation.range, row, col)) continue
      if (!(await this.#valid(sheet, validation, value, row, col))) {
        return { ok: false, message: validation.message ?? this.#message(validation, locale) }
      }
    }
    return { ok: true }
  }

  #message(validation: Validation, l: LatticeLocale): string {
    const rule = validation.rule
    if (rule.kind === 'list')
      return l.t('sheet.validation.oneOf', { values: rule.values.join(', ') })
    if (rule.kind === 'range') {
      return l.t('sheet.validation.range', { min: rule.min ?? '-∞', max: rule.max ?? '∞' })
    }
    return l.t('sheet.validation.invalid')
  }

  async #valid(sheet: Sheet, v: Validation, value: CellValue, row: string, col: string) {
    const rule = v.rule
    if (rule.kind === 'list') {
      // The typed option `TRUE` is the value `true`, and `1.0` is 1.
      return rule.values.some(v => v === String(value) || parseInput(v).value === value)
    }
    if (rule.kind === 'range') {
      return (
        isNumber(value) &&
        (rule.min === undefined || value >= rule.min) &&
        (rule.max === undefined || value <= rule.max)
      )
    }
    const formula = scanStored(this.#formulaAt(sheet, v.range, rule.formula, row, col))
      .map(t => {
        if (t.kind === 'text') return t.text
        const self = !t.ref.end && (t.ref.sheet ?? sheet.id) === sheet.id && t.ref.start.row === row
        return self && t.ref.start.col === col ? literal(value) : printStored(t.ref)
      })
      .join('')
    return (await this.engine.evaluate(sheet.id, formula)) === true
  }

  #searchText(sheet: Sheet, row: string, col: string, formulas: boolean): string {
    const cell = sheet.cell(row, col)
    return formulas && cell?.formula
      ? this.formulaText(sheet.id, row, col)
      : this.display(sheet.id, row, col).text
  }

  /**
   * Finds cells whose shown text holds `query`. With `formulas`, a formula cell is searched by
   * its A1 text. Results are in sheet, row and column order.
   */
  find(query: string, options: { matchCase?: boolean; formulas?: boolean } = {}): CellRef[] {
    const norm = (s: string) => (options.matchCase ? s : s.toLowerCase())
    const q = norm(query)
    const out: CellRef[] = []
    for (const sheet of this.sheets) {
      const rowIndex = new Map(sheet.rows.map((id, i) => [id, i]))
      const colIndex = new Map(sheet.cols.map((id, i) => [id, i]))
      const hits = [...sheet.entries()]
        // The engine can report a value for a cell that is gone in the meantime.
        .filter(([row, col]) => rowIndex.has(row) && colIndex.has(col))
        .filter(([row, col]) =>
          norm(this.#searchText(sheet, row, col, !!options.formulas)).includes(q),
        )
        .map(([row, col]) => ({ row, col }))
        .sort(
          (a, b) =>
            rowIndex.get(a.row)! - rowIndex.get(b.row)! ||
            colIndex.get(a.col)! - colIndex.get(b.col)!,
        )
      out.push(...hits.map(h => ({ sheet: sheet.id, ...h })))
    }
    return out
  }

  /**
   * Replaces `query` in the raw text of values and, with `formulas`, in the A1 text of formulas.
   * The stored ID form is never searched. Gives the count of changed cells.
   */
  async replace(
    query: string,
    replacement: string,
    options: { matchCase?: boolean; formulas?: boolean } = {},
  ): Promise<number> {
    if (query === '') return 0
    const flags = options.matchCase ? 'g' : 'gi'
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags)
    const ops: SheetOp[] = []
    for (const ref of this.find(query, options)) {
      const sheet = this.sheet(ref.sheet)
      const cell = sheet.cell(ref.row, ref.col)
      if (cell?.formula && !options.formulas) continue
      const text = this.formulaText(ref.sheet, ref.row, ref.col)
      // A function, so `$$` and `$&` in the replacement are plain text.
      const next = text.replace(pattern, () => replacement)
      // The query can be only in the shown text, for example the comma of `1,234`.
      if (next === text) continue
      const input = parseInput(next)
      const formula = input.formula && toStored(input.formula, ref.sheet, this.refs())
      ops.push(
        formula
          ? { type: 'setCell', ...ref, formula }
          : { type: 'setCell', ...ref, value: input.value ?? null },
      )
    }
    if (ops.length) await this.apply(ops)
    return ops.length
  }
}
