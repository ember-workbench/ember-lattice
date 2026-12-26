// The stored form of a formula: refs by row and column ID, so they stay valid when rows and
// columns move. See docs/adr/0015-sheet-model/index.html.
//
//   {{c7,r42}}             one cell (A1: a relative cell)
//   {{$c7,$r42}}           one cell with both `$` flags
//   {{s2!c1,r1:c3,r9}}     a range on the sheet with ID `s2`
//   {{c1,:c3,}}            whole columns (A1: `A:C`)
//   {{,r1:,r3}}            whole rows (A1: `1:3`)
//
// `{{` cannot occur in an Excel formula outside a string, so the form is unambiguous.
import { printA1 } from './a1'
import type { A1Part, A1Ref } from './a1'
import { scanFormula, scanWith } from './scan'

export interface IdPart {
  row?: string
  col?: string
  rowAbs: boolean
  colAbs: boolean
}

export interface IdRef {
  sheet?: string
  start: IdPart
  end?: IdPart
}

/** The order of the rows or the columns of one sheet. */
export interface Axis {
  id(index: number): string | undefined
  /** The index of an ID, or -1 when the ID is not on the axis (for example, deleted). */
  index(id: string): number
}

export interface RefContext {
  sheetId(name: string): string | undefined
  sheetName(id: string): string | undefined
  rows(sheetId: string): Axis | undefined
  cols(sheetId: string): Axis | undefined
}

export interface SheetAxes {
  id: string
  name: string
  rows: readonly string[]
  cols: readonly string[]
}

export function createAxis(ids: readonly string[]): Axis {
  let map: Map<string, number> | undefined
  return {
    id: index => ids[index],
    index: id => (map ??= new Map(ids.map((v, i) => [v, i]))).get(id) ?? -1,
  }
}

/** A `RefContext` on a snapshot of the sheet axes. Make a new one after the axes change. */
export function createRefContext(doc: { sheets: readonly SheetAxes[] }): RefContext {
  const byId = new Map(doc.sheets.map(s => [s.id, s]))
  const byName = new Map(doc.sheets.map(s => [s.name.toUpperCase(), s.id]))
  const axes = new Map<string, { rows: Axis; cols: Axis }>()
  const get = (id: string) => {
    const sheet = byId.get(id)
    if (!sheet) return undefined
    let a = axes.get(id)
    if (!a) axes.set(id, (a = { rows: createAxis(sheet.rows), cols: createAxis(sheet.cols) }))
    return a
  }
  return {
    sheetId: name => byName.get(name.toUpperCase()),
    sheetName: id => byId.get(id)?.name,
    rows: id => get(id)?.rows,
    cols: id => get(id)?.cols,
  }
}

const ID = /^[\w.-]+$/
const ID_SRC = String.raw`(\$?)([\w.-]*),(\$?)([\w.-]*)`
const STORED = new RegExp(String.raw`\{\{(?:([\w.-]+)!)?${ID_SRC}(?::${ID_SRC})?\}\}`, 'y')

function idPart(colAbs: string, col: string, rowAbs: string, row: string): IdPart {
  const part: IdPart = { rowAbs: rowAbs === '$', colAbs: colAbs === '$' }
  if (row) part.row = row
  if (col) part.col = col
  return part
}

function readStored(m: RegExpExecArray): IdRef {
  const g = m.slice(1).map(v => v ?? '')
  const ref: IdRef = { start: idPart(g[1]!, g[2]!, g[3]!, g[4]!) }
  if (g[0]) ref.sheet = g[0]
  if (m[6] !== undefined) ref.end = idPart(g[5]!, g[6]!, g[7]!, g[8]!)
  return ref
}

function checkId(id: string): string {
  if (!ID.test(id)) throw new Error(`Lattice: the ID "${id}" must match ${ID}`)
  return id
}

export function printStored(ref: IdRef): string {
  const part = (p: IdPart) =>
    (p.col === undefined ? '' : (p.colAbs ? '$' : '') + checkId(p.col)) +
    ',' +
    (p.row === undefined ? '' : (p.rowAbs ? '$' : '') + checkId(p.row))
  const sheet = ref.sheet === undefined ? '' : `${checkId(ref.sheet)}!`
  return `{{${sheet}${part(ref.start)}${ref.end ? `:${part(ref.end)}` : ''}}}`
}

/** Splits a stored formula into text and ID-ref tokens. */
export function scanStored(stored: string) {
  return scanWith(stored, STORED, readStored)
}

/** The ID refs in a stored formula, in order. */
export function storedRefs(stored: string): IdRef[] {
  return scanStored(stored).flatMap(t => (t.kind === 'ref' ? [t.ref] : []))
}

const REF_ERROR = '#REF!'

function toIdPart(part: A1Part, rows: Axis, cols: Axis): IdPart | undefined {
  const out: IdPart = { rowAbs: part.rowAbs, colAbs: part.colAbs }
  if (part.row !== undefined) {
    const id = rows.id(part.row)
    if (id === undefined) return undefined
    out.row = id
  }
  if (part.col !== undefined) {
    const id = cols.id(part.col)
    if (id === undefined) return undefined
    out.col = id
  }
  return out
}

/** The rows and the columns of a sheet, or undefined when the sheet is not there. */
function axesOf(ctx: RefContext, sheetId: string | undefined) {
  if (sheetId === undefined) return undefined
  const rows = ctx.rows(sheetId)
  const cols = ctx.cols(sheetId)
  return rows && cols ? { sheetId, rows, cols } : undefined
}

/** Converts the start and the end of a ref. Gives undefined when one of them has no result. */
function mapEnds<From, To>(
  ref: { start: From; end?: From },
  convert: (part: From) => To | undefined,
): { start: To; end?: To } | undefined {
  const start = convert(ref.start)
  if (!start) return undefined
  if (!ref.end) return { start }
  const end = convert(ref.end)
  return end && { start, end }
}

/** The ID ref of an A1 ref, or undefined when it is outside its sheet. */
function toIdRef(ref: A1Ref, sheetId: string, ctx: RefContext): IdRef | undefined {
  const axes = axesOf(ctx, ref.sheet === undefined ? sheetId : ctx.sheetId(ref.sheet))
  if (!axes) return undefined
  const out: IdRef | undefined = mapEnds(ref, part => toIdPart(part, axes.rows, axes.cols))
  if (out && ref.sheet !== undefined) out.sheet = axes.sheetId
  return out
}

/** Converts the A1 refs of a formula on sheet `sheetId` to the stored ID form. */
export function toStored(formula: string, sheetId: string, ctx: RefContext): string {
  return scanFormula(formula)
    .map(token => {
      if (token.kind === 'text') return token.text
      const ref = toIdRef(token.ref, sheetId, ctx)
      return ref ? printStored(ref) : REF_ERROR
    })
    .join('')
}

function toA1Part(part: IdPart, rows: Axis, cols: Axis): A1Part | undefined {
  const out: A1Part = { rowAbs: part.rowAbs, colAbs: part.colAbs }
  if (part.row !== undefined) {
    const i = rows.index(part.row)
    if (i < 0) return undefined
    out.row = i
  }
  if (part.col !== undefined) {
    const i = cols.index(part.col)
    if (i < 0) return undefined
    out.col = i
  }
  return out
}

/** Resolves a stored ref to A1 indices, or undefined when a row, column or sheet is gone. */
export function resolveRef(ref: IdRef, sheetId: string, ctx: RefContext): A1Ref | undefined {
  const sid = ref.sheet ?? sheetId
  const axes = axesOf(ctx, sid)
  const name = ctx.sheetName(sid)
  if (!axes || name === undefined) return undefined
  const out: A1Ref | undefined = mapEnds(ref, part => toA1Part(part, axes.rows, axes.cols))
  if (out && ref.sheet !== undefined) out.sheet = name
  return out
}

/** Converts a stored formula on sheet `sheetId` to A1 text. A lost ref prints as `#REF!`. */
export function toA1(stored: string, sheetId: string, ctx: RefContext): string {
  return scanStored(stored)
    .map(token => {
      if (token.kind === 'text') return token.text
      const ref = resolveRef(token.ref, sheetId, ctx)
      return ref ? printA1(ref) : REF_ERROR
    })
    .join('')
}

/** The first ID that stays, from `from` to `to`. A range can go from the bottom to the top. */
function nearest(axis: Axis, from: string, to: string, gone: ReadonlySet<string>) {
  if (!gone.has(from)) return from
  const last = axis.index(to)
  if (last < 0) return undefined
  let i = axis.index(from)
  const step = i <= last ? 1 : -1
  for (; step > 0 ? i <= last : i >= last; i += step) {
    const id = axis.id(i)
    if (id !== undefined && !gone.has(id)) return id
  }
  return undefined
}

export interface Deletion {
  sheet: string
  rows?: readonly string[]
  cols?: readonly string[]
}

type Range = IdRef & { end: IdPart }

/** Moves the ends of the range on one axis, when the delete removes them. */
function shrinkAxis(
  range: Range,
  key: 'row' | 'col',
  axis: Axis | undefined,
  ids: readonly string[],
) {
  const a = range.start[key]
  const b = range.end[key]
  if (!axis || a === undefined || b === undefined) return
  const gone = new Set(ids)
  range.start[key] = nearest(axis, a, b, gone) ?? a
  range.end[key] = nearest(axis, b, a, gone) ?? b
}

/**
 * Moves each range end that a delete removes to the nearest row or column that stays in the
 * range, as Excel does. Call it with the context from before the delete. A single-cell ref
 * and a range that loses all its rows stay as they are, and print as `#REF!` after the delete.
 */
export function shrinkDeleted(
  stored: string,
  sheetId: string,
  ctx: RefContext,
  deletion: Deletion,
): string {
  const { sheet, rows, cols } = deletion
  return scanStored(stored)
    .map(token => {
      if (token.kind === 'text') return token.text
      const ref = token.ref
      if ((ref.sheet ?? sheetId) !== sheet || !ref.end) return token.text
      const out: Range = { ...ref, start: { ...ref.start }, end: { ...ref.end } }
      if (rows) shrinkAxis(out, 'row', ctx.rows(sheet), rows)
      if (cols) shrinkAxis(out, 'col', ctx.cols(sheet), cols)
      return printStored(out)
    })
    .join('')
}
