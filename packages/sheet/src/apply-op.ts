// One op on the sheet model.
import type { CellValue } from '@ember-lattice/formula'
import { deleteLines } from './delete-lines.ts'
import { Sheet } from './sheet.ts'
import { applySizes } from './sizes.ts'
import type { Area, WorkbookOp } from './types.ts'
import type { Workbook } from './workbook.ts'

type OpOf<K extends WorkbookOp['type']> = Extract<WorkbookOp, { type: K }>
type Writers = { [K in WorkbookOp['type']]: (book: Workbook, op: OpOf<K>) => void }

const sameArea = (a: Area, b: Area) =>
  a.start.row === b.start.row &&
  a.start.col === b.start.col &&
  a.end.row === b.end.row &&
  a.end.col === b.end.col

function insertLines(book: Workbook, op: OpOf<'insertRows' | 'insertCols'>) {
  const sheet = book.sheet(op.sheet)
  const key = op.type === 'insertRows' ? 'rows' : 'cols'
  const ids = sheet[key]
  const at = op.before === null ? ids.length : ids.indexOf(op.before)
  if (at < 0) throw new Error(`Lattice: no row or column "${op.before}"`)
  sheet[key] = [...ids.slice(0, at), ...op.ids, ...ids.slice(at)]
}

function updateRange(
  book: Workbook,
  range: OpOf<'setFormat'>['range'],
  change: { format: string | undefined } | { style: string | undefined },
) {
  const sheet = book.sheet(range.sheet)
  for (const [row, col] of sheet.cellsOf(range)) sheet.updateCell(row, col, change)
}

const WRITERS: Writers = {
  setCell: (book, op) => setCell(book, op),
  insertRows: insertLines,
  insertCols: insertLines,
  deleteRows: deleteLines,
  deleteCols: deleteLines,
  setFormat: (book, op) => updateRange(book, op.range, { format: op.format ?? undefined }),
  setStyle: (book, op) => {
    const style = op.style ? book.styleId(op.style) : undefined
    updateRange(book, op.range, { style })
  },
  merge: (book, { range }) => {
    const sheet = book.sheet(range.sheet)
    sheet.merges = [...sheet.merges, { start: range.start, end: range.end }]
  },
  unmerge: (book, { range }) => {
    const sheet = book.sheet(range.sheet)
    sheet.merges = sheet.merges.filter(m => !sameArea(m, range))
  },
  setName: (book, op) => {
    // A map, so a name such as `__proto__` is a plain key.
    const names = new Map(Object.entries(book.names))
    if (op.ref === null) names.delete(op.name)
    else names.set(op.name, op.ref)
    book.names = Object.fromEntries(names)
  },
  addSheet: (book, op) => {
    book.sheets = [...book.sheets, new Sheet(op.id, op.name, [...op.rows], [...op.cols])]
  },
  removeSheet: (book, op) => {
    book.sheets = book.sheets.filter(s => s.id !== op.id)
  },
  renameSheet: (book, op) => {
    book.sheet(op.id).name = op.name
  },
  setNote: (book, op) => {
    book.sheet(op.sheet).updateCell(op.row, op.col, { note: op.note ?? undefined })
  },
  freeze: (book, op) => {
    book.sheet(op.sheet).frozen = { rows: op.rows, cols: op.cols }
  },
  resizeCols: (book, op) => {
    const sheet = book.sheet(op.sheet)
    sheet.colSizes = applySizes('col', sheet.colSizes, op.sizes)
  },
  resizeRows: (book, op) => {
    const sheet = book.sheet(op.sheet)
    sheet.rowSizes = applySizes('row', sheet.rowSizes, op.sizes)
  },
  addRule: (book, op) => {
    const sheet = book.sheet(op.sheet)
    sheet.rules = [...sheet.rules, op.rule]
  },
  removeRule: (book, op) => {
    const sheet = book.sheet(op.sheet)
    sheet.rules = sheet.rules.filter(r => r.id !== op.id)
  },
  addValidation: (book, op) => {
    const sheet = book.sheet(op.sheet)
    sheet.validations = [...sheet.validations, op.validation]
  },
  removeValidation: (book, op) => {
    const sheet = book.sheet(op.sheet)
    sheet.validations = sheet.validations.filter(v => v.id !== op.id)
  },
}

const WRITER_OF = new Map(Object.entries(WRITERS))

/** Writes a cell. A formula shows `computed` until the engine reports its value. */
export function setCell(book: Workbook, op: OpOf<'setCell'>, computed?: CellValue) {
  book.sheet(op.sheet).updateCell(op.row, op.col, {
    value: op.formula ? undefined : op.value,
    formula: op.formula,
    computed: op.formula ? computed : op.value,
  })
}

/** Changes the model. An op that the model does not have changes nothing. */
export function applyOp(book: Workbook, op: WorkbookOp) {
  // The map loses the link between the type and its writer: `Writers` has it.
  const write = WRITER_OF.get(op.type) as ((book: Workbook, op: WorkbookOp) => void) | undefined
  write?.(book, op)
}
