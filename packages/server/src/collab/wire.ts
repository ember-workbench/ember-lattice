// The collab wire format, version 1. Every message is plain JSON with `v: 1`. The client
// package `@ember-lattice/collab` keeps a copy of these types in `src/wire.ts`; keep the two
// in step (the convergence test sends client messages through this parser).
import is from '@sindresorhus/is'
import type {
  CellChange,
  CellRef,
  CellStyle,
  CellValue,
  RangeRef,
  SheetOp,
} from '@ember-lattice/formula'

export const COLLAB_VERSION = 1

export const COLLAB_LIMITS = {
  /** Ops in one submit. */
  maxOps: 1000,
  /** IDs in one insert or delete. */
  maxIds: 10_000,
  /** Characters in a text value, a formula or a name ref (the Excel cell limit). */
  maxText: 32_767,
  /** Characters in a number format, a style color or a user name. */
  maxShort: 256,
  /** Characters in an ID (doc, client, op, sheet, row or column). */
  maxId: 64,
}

/**
 * An op on the wire: a `SheetOp` (the engine ops), or a model op that the engine does not see.
 * `freeze` keeps the counts of frozen rows and columns; 0 and 0 removes the panes.
 * `resizeCols` and `resizeRows` set sizes in px by ID; null goes back to the default size.
 */
export type CollabOp =
  | SheetOp
  | { type: 'setNote'; sheet: string; row: string; col: string; note: string | null }
  | { type: 'freeze'; sheet: string; rows: number; cols: number }
  | { type: 'resizeCols'; sheet: string; sizes: Record<string, number | null> }
  | { type: 'resizeRows'; sheet: string; sizes: Record<string, number | null> }

/** A cell, a selection or a cell in edit mode, as presence. */
export interface Presence {
  cursor: CellRef | null
  selection: RangeRef | null
  /** The cell that the user edits now: a soft lock hint for the other users. */
  editing: CellRef | null
}

export type ClientMessage =
  /** Opens a doc. `sinceSeq` null asks for a snapshot; a number asks for the ops after it. */
  | {
      v: 1
      type: 'join'
      docId: string
      clientId: string
      sinceSeq: number | null
      name?: string
    }
  | {
      v: 1
      type: 'submit'
      docId: string
      clientId: string
      opId: string
      baseSeq: number
      ops: CollabOp[]
    }
  | ({ v: 1; type: 'presence'; docId: string } & Presence)

/** A doc as the server sends it: the `WorkbookDoc` form, with the computed values. */
export interface CollabCell {
  row: string
  col: string
  value?: CellValue
  formula?: string
  computed?: CellValue
  format?: string
  style?: string
  note?: string
}

export interface CollabArea {
  start: { row: string; col: string }
  end: { row: string; col: string }
}

export interface CollabDoc {
  sheets: {
    id: string
    name: string
    rows: string[]
    cols: string[]
    cells: CollabCell[]
    merges?: CollabArea[]
    /** Not there when no row and no column is frozen. */
    frozen?: { rows: number; cols: number }
    /** The column widths that are not the default. Not there when there is none. */
    colSizes?: Record<string, number>
    /** The row heights that are not the default. Not there when there is none. */
    rowSizes?: Record<string, number>
  }[]
  names?: { name: string; ref: string }[]
  styles?: Record<string, CellStyle>
}

export type ServerMessage =
  | { v: 1; type: 'snapshot'; docId: string; seq: number; doc: CollabDoc }
  /** The ops as the server applied them, to every client (the sender too). */
  | {
      v: 1
      type: 'ops'
      docId: string
      seq: number
      clientId: string
      opId: string
      ops: CollabOp[]
      changes: CellChange[]
    }
  /** A submit that the server sequenced before (a resend after a reconnect). */
  | { v: 1; type: 'ack'; docId: string; opId: string; seq: number }
  /** The server applied no op of the submit. `opId` is null when the message did not parse. */
  | { v: 1; type: 'reject'; docId: string; opId: string | null; reason: string }
  | ({ v: 1; type: 'presence'; docId: string; clientId: string; name: string } & Presence)
  | { v: 1; type: 'leave'; docId: string; clientId: string }

export type ParseResult = { ok: true; message: ClientMessage } | { ok: false; error: string }

const ID = /^[\w.-]+$/
// Excel sheet names: no `[ ] : * ? / \` and no quote, 31 characters at most.
const SHEET_NAME = /^[^[\]:*?/\\']{1,31}$/
const NAME = /^[A-Za-z_\\][\w.]{0,254}$/
const ERRORS = new Set(['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A'])
const STYLE_FLAGS = ['bold', 'italic', 'underline', 'strike', 'wrap'] as const
const ALIGN: ReadonlySet<unknown> = new Set(['left', 'center', 'right'])
const VALIGN: ReadonlySet<unknown> = new Set(['top', 'middle', 'bottom'])
const SIDES = new Set(['top', 'right', 'bottom', 'left'])

const badString = (s: string) => s.includes('\u0000') || /\p{Cs}/u.test(s)

class Bad extends Error {}

type Rec = Record<string, unknown>

function fail(message: string): never {
  throw new Bad(message)
}

/** A plain object with only the keys in `required` and `optional`. */
function obj(input: unknown, path: string, required: string[], optional: string[] = []): Rec {
  if (!is.plainObject(input)) fail(`${path} must be an object`)
  const known = new Set([...required, ...optional])
  for (const key of Object.keys(input)) if (!known.has(key)) fail(`${path}.${key} is not known`)
  for (const key of required) if (!Object.hasOwn(input, key)) fail(`${path}.${key} is missing`)
  return input
}

function text(input: unknown, path: string, max: number): string {
  if (!is.string(input)) fail(`${path} must be a string`)
  if (input.length > max) fail(`${path} has more than ${max} characters`)
  if (badString(input)) fail(`${path} has U+0000 or a lone surrogate`)
  return input
}

function id(input: unknown, path: string): string {
  const s = text(input, path, COLLAB_LIMITS.maxId)
  if (!ID.test(s)) fail(`${path} must match ${ID}`)
  return s
}

function ids(input: unknown, path: string): string[] {
  if (!is.array(input)) fail(`${path} must be a list`)
  if (input.length === 0 || input.length > COLLAB_LIMITS.maxIds) {
    fail(`${path} must have 1 to ${COLLAB_LIMITS.maxIds} IDs`)
  }
  return input.map((x, i) => id(x, `${path}[${i}]`))
}

function seq(input: unknown, path: string): number {
  if (!is.safeInteger(input) || input < 0) fail(`${path} must be an integer >= 0`)
  return input
}

function value(input: unknown, path: string): CellValue {
  if (input === null || is.boolean(input)) return input
  if (is.number(input)) {
    if (!Number.isFinite(input)) fail(`${path} must be finite`)
    return input
  }
  if (is.string(input)) return text(input, path, COLLAB_LIMITS.maxText)
  const o = obj(input, path, ['error'])
  if (!is.string(o['error']) || !ERRORS.has(o['error'])) fail(`${path}.error is not known`)
  return { error: o['error'] }
}

function cell(input: unknown, path: string): CellRef {
  const o = obj(input, path, ['sheet', 'row', 'col'])
  return {
    sheet: id(o['sheet'], `${path}.sheet`),
    row: id(o['row'], `${path}.row`),
    col: id(o['col'], `${path}.col`),
  }
}

function corner(input: unknown, path: string) {
  const o = obj(input, path, ['row', 'col'])
  return { row: id(o['row'], `${path}.row`), col: id(o['col'], `${path}.col`) }
}

function range(input: unknown, path: string): RangeRef {
  const o = obj(input, path, ['sheet', 'start', 'end'])
  return {
    sheet: id(o['sheet'], `${path}.sheet`),
    start: corner(o['start'], `${path}.start`),
    end: corner(o['end'], `${path}.end`),
  }
}

function longText(input: unknown, path: string): string {
  return text(input, path, COLLAB_LIMITS.maxText)
}

function short(input: unknown, path: string): string {
  return text(input, path, COLLAB_LIMITS.maxShort)
}

/** One value of a closed list. */
function choice<T>(input: unknown, path: string, known: ReadonlySet<unknown>): T {
  if (!known.has(input)) fail(`${path} is not known`)
  return input as T
}

function border(input: unknown, path: string): NonNullable<CellStyle['border']> {
  const o = obj(input, path, [], [...SIDES])
  return Object.fromEntries(
    Object.entries(o).map(([side, v]) => [side, short(v, `${path}.${side}`)]),
  )
}

function style(input: unknown, path: string): CellStyle {
  const keys = [...STYLE_FLAGS, 'color', 'fill', 'align', 'valign', 'border']
  const o = obj(input, path, [], keys)
  const p = (key: string) => `${path}.${key}`
  const has = (key: string) => Object.hasOwn(o, key)
  const out: CellStyle = {}
  for (const flag of STYLE_FLAGS) {
    if (!has(flag)) continue
    if (!is.boolean(o[flag])) fail(`${p(flag)} must be a boolean`)
    out[flag] = o[flag]
  }
  if (has('color')) out.color = short(o['color'], p('color'))
  if (has('fill')) out.fill = short(o['fill'], p('fill'))
  if (has('align')) out.align = choice(o['align'], p('align'), ALIGN)
  if (has('valign')) out.valign = choice(o['valign'], p('valign'), VALIGN)
  if (has('border')) out.border = border(o['border'], p('border'))
  return out
}

function sheetName(input: unknown, path: string): string {
  const s = text(input, path, 31)
  if (!SHEET_NAME.test(s)) fail(`${path} is not a valid sheet name`)
  return s
}

function count(input: unknown, path: string): number {
  if (!is.safeInteger(input) || input < 0 || input > COLLAB_LIMITS.maxIds) {
    fail(`${path} must be an integer from 0 to ${COLLAB_LIMITS.maxIds}`)
  }
  return input
}

/** ID to a size in px, or null. The model clamps and rounds the size. */
function sizes(input: unknown, path: string): Record<string, number | null> {
  if (!is.plainObject(input)) fail(`${path} must be an object`)
  const entries = Object.entries(input)
  if (entries.length === 0 || entries.length > COLLAB_LIMITS.maxIds) {
    fail(`${path} must have 1 to ${COLLAB_LIMITS.maxIds} sizes`)
  }
  return Object.fromEntries(
    entries.map(([key, size]) => {
      id(key, `${path} key`)
      if (size !== null && (!is.number(size) || !Number.isFinite(size))) {
        fail(`${path}.${key} must be a finite number or null`)
      }
      return [key, size]
    }),
  )
}

function nullable<T>(input: unknown, path: string, read: (x: unknown, path: string) => T) {
  return input === null ? null : read(input, path)
}

/** Reads an op of the type `type`: its keys, then the value of each key. */
type ReadOp = (input: unknown, path: string, type: string) => CollabOp

function formula(input: unknown, path: string): string {
  const f = text(input, path, COLLAB_LIMITS.maxText)
  if (!f.startsWith('=') || f.length < 2) fail(`${path} must start with =`)
  return f
}

/** The cell of an op: the keys `sheet`, `row` and `col` of the op itself. */
const opCell = (o: Rec, path: string) =>
  cell({ sheet: o['sheet'], row: o['row'], col: o['col'] }, path)

const setCell: ReadOp = (input, path) => {
  const o = obj(input, path, ['type', 'sheet', 'row', 'col'], ['value', 'formula'])
  const out: SheetOp = { type: 'setCell', ...opCell(o, path) }
  if (Object.hasOwn(o, 'value')) out.value = value(o['value'], `${path}.value`)
  if (Object.hasOwn(o, 'formula')) out.formula = formula(o['formula'], `${path}.formula`)
  return out
}

const setNote: ReadOp = (input, path) => {
  const o = obj(input, path, ['type', 'sheet', 'row', 'col', 'note'])
  const note = nullable(o['note'], `${path}.note`, longText)
  return { type: 'setNote', ...opCell(o, path), note }
}

const insert: ReadOp = (input, path, type) => {
  const o = obj(input, path, ['type', 'sheet', 'ids', 'before'])
  return {
    type: type as 'insertRows' | 'insertCols',
    sheet: id(o['sheet'], `${path}.sheet`),
    ids: ids(o['ids'], `${path}.ids`),
    before: nullable(o['before'], `${path}.before`, id),
  }
}

const remove: ReadOp = (input, path, type) => {
  const o = obj(input, path, ['type', 'sheet', 'ids'])
  return {
    type: type as 'deleteRows' | 'deleteCols',
    sheet: id(o['sheet'], `${path}.sheet`),
    ids: ids(o['ids'], `${path}.ids`),
  }
}

const setFormat: ReadOp = (input, path) => {
  const o = obj(input, path, ['type', 'range', 'format'])
  const format = nullable(o['format'], `${path}.format`, short)
  return { type: 'setFormat', range: range(o['range'], `${path}.range`), format }
}

const setStyle: ReadOp = (input, path) => {
  const o = obj(input, path, ['type', 'range', 'style'])
  const s = nullable(o['style'], `${path}.style`, style)
  return { type: 'setStyle', range: range(o['range'], `${path}.range`), style: s }
}

const merge: ReadOp = (input, path, type) => {
  const o = obj(input, path, ['type', 'range'])
  return { type: type as 'merge' | 'unmerge', range: range(o['range'], `${path}.range`) }
}

const setName: ReadOp = (input, path) => {
  const o = obj(input, path, ['type', 'name', 'ref'])
  const name = text(o['name'], `${path}.name`, 255)
  if (!NAME.test(name)) fail(`${path}.name is not a valid name`)
  return { type: 'setName', name, ref: nullable(o['ref'], `${path}.ref`, longText) }
}

const addSheet: ReadOp = (input, path) => {
  const o = obj(input, path, ['type', 'id', 'name', 'rows', 'cols'])
  return {
    type: 'addSheet',
    id: id(o['id'], `${path}.id`),
    name: sheetName(o['name'], `${path}.name`),
    rows: ids(o['rows'], `${path}.rows`),
    cols: ids(o['cols'], `${path}.cols`),
  }
}

const removeSheet: ReadOp = (input, path) => {
  const o = obj(input, path, ['type', 'id'])
  return { type: 'removeSheet', id: id(o['id'], `${path}.id`) }
}

const renameSheet: ReadOp = (input, path) => {
  const o = obj(input, path, ['type', 'id', 'name'])
  return {
    type: 'renameSheet',
    id: id(o['id'], `${path}.id`),
    name: sheetName(o['name'], `${path}.name`),
  }
}

const freeze: ReadOp = (input, path) => {
  const o = obj(input, path, ['type', 'sheet', 'rows', 'cols'])
  return {
    type: 'freeze',
    sheet: id(o['sheet'], `${path}.sheet`),
    rows: count(o['rows'], `${path}.rows`),
    cols: count(o['cols'], `${path}.cols`),
  }
}

const resize: ReadOp = (input, path, type) => {
  const o = obj(input, path, ['type', 'sheet', 'sizes'])
  return {
    type: type as 'resizeCols' | 'resizeRows',
    sheet: id(o['sheet'], `${path}.sheet`),
    sizes: sizes(o['sizes'], `${path}.sizes`),
  }
}

// A `Map`, not an object: the type comes from the client, and an object has `constructor`.
const OPS = new Map<unknown, ReadOp>(
  Object.entries({
    setCell,
    insertRows: insert,
    insertCols: insert,
    deleteRows: remove,
    deleteCols: remove,
    setFormat,
    setStyle,
    merge,
    unmerge: merge,
    setName,
    addSheet,
    removeSheet,
    renameSheet,
    setNote,
    freeze,
    resizeCols: resize,
    resizeRows: resize,
  } satisfies Record<CollabOp['type'], ReadOp>),
)

function op(input: unknown, path: string): CollabOp {
  if (!is.plainObject(input)) fail(`${path} must be an object`)
  const type = input['type']
  const read = OPS.get(type)
  if (!read) fail(`${path}.type is not a known op`)
  return read(input, path, type as string)
}

function join(input: Rec): ClientMessage {
  const o = obj(input, 'join', ['v', 'type', 'docId', 'clientId', 'sinceSeq'], ['name'])
  const out: ClientMessage = {
    v: 1,
    type: 'join',
    docId: id(o['docId'], 'docId'),
    clientId: id(o['clientId'], 'clientId'),
    sinceSeq: nullable(o['sinceSeq'], 'sinceSeq', seq),
  }
  if (Object.hasOwn(o, 'name')) out.name = short(o['name'], 'name')
  return out
}

function submit(input: Rec): ClientMessage {
  const o = obj(input, 'submit', ['v', 'type', 'docId', 'clientId', 'opId', 'baseSeq', 'ops'])
  if (!is.array(o['ops'])) fail('ops must be a list')
  if (o['ops'].length > COLLAB_LIMITS.maxOps)
    fail(`ops has more than ${COLLAB_LIMITS.maxOps} items`)
  return {
    v: 1,
    type: 'submit',
    docId: id(o['docId'], 'docId'),
    clientId: id(o['clientId'], 'clientId'),
    opId: id(o['opId'], 'opId'),
    baseSeq: seq(o['baseSeq'], 'baseSeq'),
    ops: o['ops'].map((x, i) => op(x, `ops[${i}]`)),
  }
}

function presence(input: Rec): ClientMessage {
  const o = obj(input, 'presence', ['v', 'type', 'docId', 'cursor', 'selection', 'editing'])
  return {
    v: 1,
    type: 'presence',
    docId: id(o['docId'], 'docId'),
    cursor: nullable(o['cursor'], 'cursor', cell),
    selection: nullable(o['selection'], 'selection', range),
    editing: nullable(o['editing'], 'editing', cell),
  }
}

function message(input: unknown): ClientMessage {
  if (!is.plainObject(input)) fail('the message must be an object')
  if (input['v'] !== COLLAB_VERSION) fail(`v must be ${COLLAB_VERSION}`)
  switch (input['type']) {
    case 'join':
      return join(input)
    case 'submit':
      return submit(input)
    case 'presence':
      return presence(input)
    default:
      fail('type is not a known message type')
  }
}

/**
 * Checks a client message. This is the trust boundary of the collab server. It never throws.
 * On success it gives a fresh copy that holds only known keys.
 */
export function parseClientMessage(input: unknown): ParseResult {
  try {
    return { ok: true, message: message(input) }
  } catch (e) {
    if (e instanceof Bad) return { ok: false, error: e.message }
    // A getter or a deep value can throw something else; it is still a bad message.
    return { ok: false, error: 'the message is not valid' }
  }
}
