// The rules of the ops on the sheet model: which ops fit it, and which ops undo an op.
import { fitSize } from '@ember-lattice/sheet'
import type { Workbook } from '@ember-lattice/sheet'
import type { RangeRef, SheetOp } from '@ember-lattice/formula'
import type { CollabOp } from './wire.ts'

type OpOf<T extends CollabOp['type']> = Extract<CollabOp, { type: T }>
type CellOp = OpOf<'setCell' | 'setNote'>
type ResizeOp = OpOf<'resizeCols' | 'resizeRows'>
type InsertOp = OpOf<'insertRows' | 'insertCols'>
type DeleteOp = OpOf<'deleteRows' | 'deleteCols'>
type RangeOp = Extract<CollabOp, { range: RangeRef }>
type OtherOp = Exclude<CollabOp, CellOp | ResizeOp | InsertOp | DeleteOp | RangeOp>

export const isResize = (op: CollabOp): op is ResizeOp =>
  op.type === 'resizeCols' || op.type === 'resizeRows'
const isCell = (op: CollabOp): op is CellOp => op.type === 'setCell' || op.type === 'setNote'

const isMerge = (op: RangeOp): op is OpOf<'merge' | 'unmerge'> =>
  op.type === 'merge' || op.type === 'unmerge'
const isInsert = (op: CollabOp): op is InsertOp =>
  op.type === 'insertRows' || op.type === 'insertCols'
const isDelete = (op: CollabOp): op is DeleteOp =>
  op.type === 'deleteRows' || op.type === 'deleteCols'

const find = (book: Workbook, id: string) => book.sheets.find(s => s.id === id)

/** The row or the column IDs that the op names, or undefined when the sheet is not there. */
function axisIds(book: Workbook, op: ResizeOp | InsertOp | DeleteOp): string[] | undefined {
  const sheet = find(book, op.sheet)
  return op.type.endsWith('Cols') ? sheet?.cols : sheet?.rows
}

function hasCell(book: Workbook, { sheet, row, col }: CellOp): boolean {
  const s = find(book, sheet)
  return s !== undefined && s.rows.includes(row) && s.cols.includes(col)
}

const hasRange = (book: Workbook, range: RangeRef) =>
  Boolean(find(book, range.sheet)?.bounds(range))

/** The op if it fits the model now, else null. The server uses the same rules. */
export function fits(book: Workbook, op: CollabOp): CollabOp | null {
  if (isCell(op)) return hasCell(book, op) ? op : null
  if (isResize(op)) return fitResize(book, op)
  if (isInsert(op)) return fitInsert(book, op)
  if (isDelete(op)) return fitDelete(book, op)
  const fit = 'range' in op ? hasRange(book, op.range) : fitsBook(book, op)
  return fit ? op : null
}

/** Only live IDs, clamped and rounded, as the server applies it: the echo is then equal. */
function fitResize(book: Workbook, op: ResizeOp): ResizeOp | null {
  const axis = op.type === 'resizeCols' ? 'col' : 'row'
  const ids = axisIds(book, op)
  const sizes = Object.entries(op.sizes)
    .filter(([id]) => ids?.includes(id))
    .map(([id, size]) => [id, size === null ? null : fitSize(axis, size)])
  return sizes.length ? { ...op, sizes: Object.fromEntries(sizes) } : null
}

function fitInsert(book: Workbook, op: InsertOp): InsertOp | null {
  const ids = axisIds(book, op)
  if (!ids || op.ids.some(id => ids.includes(id))) return null
  return op.before === null || ids.includes(op.before) ? op : null
}

function fitDelete(book: Workbook, op: DeleteOp): DeleteOp | null {
  const ids = axisIds(book, op)
  const keep = [...new Set(op.ids)].filter(id => ids?.includes(id))
  if (keep.length === 0) return null
  return keep.length === op.ids.length ? op : { ...op, ids: keep }
}

/** True when a sheet other than `id` has the name, in any case. */
const nameUsed = (book: Workbook, { id, name }: { id: string; name: string }) =>
  book.sheets.some(s => s.id !== id && s.name.toLowerCase() === name.toLowerCase())

/** True when an op on a sheet or on the names fits. */
function fitsBook(book: Workbook, op: OtherOp): boolean {
  switch (op.type) {
    case 'setName':
      return true
    case 'freeze':
      return Boolean(find(book, op.sheet))
    case 'addSheet':
      return !find(book, op.id) && !nameUsed(book, op)
    case 'removeSheet':
      // A workbook keeps one sheet or more.
      return book.sheets.length > 1 && Boolean(find(book, op.id))
    case 'renameSheet':
      return Boolean(find(book, op.id)) && !nameUsed(book, op)
  }
}

const sameRange = (a: RangeRef, b: Omit<RangeRef, 'sheet'>) =>
  a.start.row === b.start.row &&
  a.start.col === b.start.col &&
  a.end.row === b.end.row &&
  a.end.col === b.end.col

/** The ops that undo `op` on the model as it is now. A delete has no inverse in this part. */
export function inverseOf(book: Workbook, op: CollabOp): CollabOp[] {
  if (isCell(op)) return [undoCell(book, op)]
  if (isResize(op)) return [undoResize(book, op)]
  if (isInsert(op)) return [undoInsert(op)]
  if (isDelete(op)) return []
  if ('range' in op) return isMerge(op) ? undoMerge(book, op) : undoLook(book, op)
  return undoBook(book, op)
}

function undoCell(book: Workbook, op: CellOp): CellOp {
  const c = book.sheet(op.sheet).cell(op.row, op.col)
  if (op.type === 'setNote') return { ...op, note: c?.note ?? null }
  const back: CellOp = { type: 'setCell', sheet: op.sheet, row: op.row, col: op.col }
  if (c?.formula) back.formula = c.formula
  else if (c?.value !== undefined) back.value = c.value
  return back
}

function undoInsert({ type, sheet, ids }: InsertOp): DeleteOp {
  return { type: type === 'insertRows' ? 'deleteRows' : 'deleteCols', sheet, ids }
}

function undoResize(book: Workbook, op: ResizeOp): ResizeOp {
  const sheet = book.sheet(op.sheet)
  const old = op.type === 'resizeCols' ? sheet.colSizes : sheet.rowSizes
  const sizes = Object.keys(op.sizes).map(id => [id, Object.hasOwn(old, id) ? old[id]! : null])
  return { ...op, sizes: Object.fromEntries(sizes) }
}

function undoMerge(book: Workbook, op: OpOf<'merge' | 'unmerge'>): SheetOp[] {
  const same = book.sheet(op.range.sheet).merges.filter(m => sameRange(op.range, m)).length
  const remerge = Array.from({ length: same }, (): SheetOp => ({ type: 'merge', range: op.range }))
  return op.type === 'merge' ? [{ type: 'unmerge', range: op.range }, ...remerge] : remerge
}

/** One op for each cell of the range: each cell gets its own old format or style. */
function undoLook(book: Workbook, op: OpOf<'setFormat' | 'setStyle'>): SheetOp[] {
  const sheet = book.sheet(op.range.sheet)
  return [...sheet.cellsOf(op.range)].map(([row, col]): SheetOp => {
    const range = { sheet: sheet.id, start: { row, col }, end: { row, col } }
    const c = sheet.cell(row, col)
    if (op.type === 'setFormat') return { type: 'setFormat', range, format: c?.format ?? null }
    return { type: 'setStyle', range, style: (c?.style && book.styles.get(c.style)) || null }
  })
}

function undoBook(book: Workbook, op: OtherOp): CollabOp[] {
  switch (op.type) {
    case 'freeze':
      return [{ type: 'freeze', sheet: op.sheet, ...book.sheet(op.sheet).frozen }]
    case 'setName': {
      const ref = Object.hasOwn(book.names, op.name) ? book.names[op.name]! : null
      return [{ type: 'setName', name: op.name, ref }]
    }
    case 'addSheet':
      return [{ type: 'removeSheet', id: op.id }]
    case 'renameSheet':
      return [{ type: 'renameSheet', id: op.id, name: book.sheet(op.id).name }]
    case 'removeSheet':
      return []
  }
}
