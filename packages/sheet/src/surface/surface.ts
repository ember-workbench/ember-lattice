// The state of one `LatticeSheet`: the active sheet, the table for `LatticeGrid`, the input path
// (to the `Workbook` or to a `CollabSession`), the viewport watch and the peers (ADR 0017).
import { cached, tracked } from '@glimmer/tracking'
import is from '@sindresorhus/is'
import {
  cellSelectionFeature,
  cellSpanningFeature,
  columnPinningFeature,
  columnResizingFeature,
  columnSizingFeature,
  constructTable,
  emberReactivityBindings,
  rowPinningFeature,
  tableFeatures,
  untrack,
} from '@ember-lattice/core'
import { latticeLocale } from '@ember-lattice/core'
import type { ColumnDef, LatticeLocale } from '@ember-lattice/core'
import { GridStateHandle, rowNumberColumn } from '@ember-lattice/ember'
import type { GridCellRef, GridRow, LatticeColumnMeta } from '@ember-lattice/ember'
import { columnLabel, fromR1C1, toR1C1, toStored } from '@ember-lattice/formula'
import type { CellRef, RangeRef } from '@ember-lattice/formula'
import type { Area, InputResult, WorkbookOp } from '../types.ts'
import { parseInput, setCellOp } from '../input.ts'
import { closeBrackets } from './formula-text.ts'
import type { FormulaEntry } from './formula-entry.ts'
import type { SheetBook, SheetModel } from './model.ts'
import SheetCell from './sheet-cell.gts'
import { editorFor } from './sheet-editor.gts'
import { SheetCellValue, SheetRowRef } from './refs.ts'
import { Later } from './later.ts'
import { ViewportWatch } from './viewport-watch.ts'

export { SheetCellValue, SheetRowRef }

/** Another user on the doc: a `Peer` of `@ember-lattice/collab` fits it. */
export interface SheetPeer {
  clientId: string
  name: string
  color: string
  cursor: CellRef | null
  selection: RangeRef | null
  editing: CellRef | null
  seen: number
}

/** The ops that go over the wire (the `CollabOp` of `@ember-lattice/collab`). */
export type SheetWireOp = Exclude<
  WorkbookOp,
  { type: 'addRule' | 'removeRule' | 'addValidation' | 'removeValidation' }
>

/** The part of a `CollabSession` (`@ember-lattice/collab`) that the Sheet uses. */
export interface SheetCollab {
  readonly peers: SheetPeer[]
  onPresence: ((peers: SheetPeer[]) => void) | undefined
  /** The ops of another user are in the model now. */
  onRemote: ((ops: SheetWireOp[]) => void) | undefined
  /**
   * Applies local ops. Applies in a row with the same `group` are one undo step: the Sheet gives
   * each op of one resize drag the same group. A session without groups can ignore it.
   */
  apply(ops: SheetWireOp[], options?: { group?: string }): Promise<void>
  undo(): Promise<SheetWireOp[]>
  redo(): Promise<SheetWireOp[]>
  setPresence(state: { cursor: CellRef | null; selection: RangeRef | null }): void
  setEditing(cell: CellRef | null): void
}

/** The open cell editor: the surface tells it when another user changes its cell. */
export interface OpenEditor {
  remoteChange(): void
}

/** The row number column. A sheet column ID cannot have a colon. */
export const ROW_COLUMN = ':row'

const features = tableFeatures({
  coreReactivityFeature: emberReactivityBindings(),
  columnSizingFeature,
  columnResizingFeature,
  columnPinningFeature,
  rowPinningFeature,
  cellSpanningFeature,
  cellSelectionFeature,
})

/** The model ops that stay local with `@collab`: the wire has no op for them yet. */
const LOCAL_OPS = new Set<string>(['addRule', 'removeRule', 'addValidation', 'removeValidation'])
const COLUMN_SIZE = 100
/** The least time in ms between two resize ops of one drag: about 10 ops each second. */
const RESIZE_THROTTLE = 100
/** Removes the cached table value of a cell, so the next read gets the new editor text. */
function forget(row: unknown, col: string) {
  if (is.object(row) && '_valuesCache' in row && is.object(row._valuesCache)) {
    Reflect.deleteProperty(row._valuesCache, col)
  }
}

/** The ops of the inputs in flight together. The last input to finish sends them in one apply. */
class InputBatch {
  open = 0
  readonly ops: SheetWireOp[] = []
  #resolve!: () => void
  #reject!: (error: unknown) => void
  readonly sent = new Promise<void>((resolve, reject) => {
    this.#resolve = resolve
    this.#reject = reject
  })

  send(collab: SheetCollab): void {
    if (this.ops.length === 0) this.#resolve()
    else collab.apply(this.ops).then(this.#resolve, this.#reject)
  }
}

type Place = Area['start']

const isCell = (at: { [K in keyof Place]: string | undefined }): at is Place => !!at.row && !!at.col

/** What a validation check of a cell read. */
interface ValidityRead {
  value: unknown
  rules: unknown
  locale: string
}

const sameRead = (a: ValidityRead, b: ValidityRead) =>
  a.value === b.value && a.rules === b.rules && a.locale === b.locale

export class SheetSurface {
  readonly workbook: SheetBook
  readonly collab: SheetCollab | undefined
  readonly stateHost = new GridStateHandle()
  readonly rowHeight: number
  /** The locale text of the surface: the row header, new sheet names and messages. */
  readonly locale: () => LatticeLocale
  @tracked private selected: string
  @tracked active: GridCellRef | null = null
  @tracked peers: SheetPeer[] = []
  /** The last refused input, for the live region. */
  @tracked message = ''
  readonly Editor = editorFor(this)
  /** The open cell editor, if there is one. */
  editor: OpenEditor | null = null
  /** The open formula, for the cells and the cell editor. The view of the sheet sets it. */
  entry: FormulaEntry | null = null
  /** The inputs in flight that go to the session together. */
  #batch: InputBatch | null = null
  #unsubscribe: () => void
  #presence: SheetCollab['onPresence']
  #remote: SheetCollab['onRemote']
  readonly #watch = new ViewportWatch(this)
  #destroyed = false
  /** The resize drag in progress: its op, its undo group, its sizes and the time of the last op. */
  #drag: {
    type: 'resizeCols' | 'resizeRows'
    group: string
    sizes: Record<string, number | null>
    sent: number
  } | null = null
  #drags = 0

  constructor(
    workbook: SheetBook,
    options: { collab?: SheetCollab; rowHeight: number; locale?: () => LatticeLocale },
  ) {
    this.workbook = workbook
    this.locale = options.locale ?? (() => latticeLocale(undefined))
    this.collab = options.collab
    this.rowHeight = options.rowHeight
    this.selected = workbook.sheets[0]?.id ?? ''
    // The grid notifies during its own updates: read its state after them.
    this.#unsubscribe = this.stateHost.subscribe(() => queueMicrotask(this.#sync))
    const collab = this.collab
    if (collab) {
      this.peers = collab.peers
      this.#presence = collab.onPresence
      collab.onPresence = peers => {
        this.#presence?.(peers)
        if (!this.#destroyed) this.peers = peers
      }
      this.#remote = collab.onRemote
      collab.onRemote = ops => {
        this.#remote?.(ops)
        if (this.#destroyed) return
        this.#forgetOps(ops)
        this.#syncSizes(ops)
        this.editor?.remoteChange()
      }
    }
    queueMicrotask(this.#sync)
  }

  destroy(): void {
    this.#destroyed = true
    this.#watch.stop()
    this.#unsubscribe()
    if (this.collab) {
      this.collab.onPresence = this.#presence
      this.collab.onRemote = this.#remote
    }
  }

  /** The active sheet. The first sheet, when another user removed the selected one. */
  @cached get sheet(): SheetModel {
    return this.workbook.sheets.find(s => s.id === this.selected) ?? this.workbook.sheets[0]!
  }

  get sheetId(): string {
    return this.sheet?.id ?? ''
  }
  set sheetId(id: string) {
    this.selected = id
  }

  select(sheetId: string): void {
    if (sheetId === this.sheetId) return
    this.selected = sheetId
    this.active = null
    this.#watch.reset()
    queueMicrotask(this.#sync)
  }

  /** The 0-based index of each row ID of the active sheet. */
  @cached get rowIndex(): Map<string, number> {
    return new Map(this.sheet.rows.map((id, i) => [id, i]))
  }

  @cached get colIndex(): Map<string, number> {
    return new Map(this.sheet.cols.map((id, i) => [id, i]))
  }

  /** The indices of an area on the active sheet, or undefined when an end is gone. */
  bounds(area: Area) {
    const r0 = this.rowIndex.get(area.start.row)
    const r1 = this.rowIndex.get(area.end.row)
    const c0 = this.colIndex.get(area.start.col)
    const c1 = this.colIndex.get(area.end.col)
    if (r0 === undefined || r1 === undefined || c0 === undefined || c1 === undefined) return
    return { r0, r1, c0, c1 }
  }

  contains(area: Area, row: string, col: string): boolean {
    const b = this.bounds(area)
    const r = this.rowIndex.get(row) ?? -1
    const c = this.colIndex.get(col) ?? -1
    return !!b && r >= b.r0 && r <= b.r1 && c >= b.c0 && c <= b.c1
  }

  /** The A1 address of a cell, for example `B3`. */
  address(row: string, col: string): string {
    return `${columnLabel(this.colIndex.get(col) ?? 0)}${(this.rowIndex.get(row) ?? 0) + 1}`
  }

  /** The validation of each cell, with the value, the rules and the locale that it checked. */
  #validity = new Map<string, ValidityRead & { result: Later<InputResult> }>()

  /**
   * The validation result of the cell value. Undefined while the check runs, and for a cell with
   * no value or no validation. A check runs again when the value, the rules or the locale change.
   */
  validity(row: string, col: string): InputResult | undefined {
    const sheet = this.sheet
    const data = sheet.cell(row, col)
    const value = data?.computed ?? data?.value
    if (is.nullOrUndefined(value)) return undefined
    if (!sheet.validations.some(v => this.contains(v.range, row, col))) return undefined
    const l = this.locale()
    const read = {
      value,
      rules: sheet.validations,
      locale: [
        l.locale,
        l.t('sheet.validation.oneOf'),
        l.t('sheet.validation.range'),
        l.t('sheet.validation.invalid'),
      ].join('\n'),
    }
    const key = `${sheet.id}\n${row}\n${col}`
    let entry = this.#validity.get(key)
    if (!entry || !sameRead(entry, read)) {
      entry = { ...read, result: new Later(this.workbook.validate(sheet.id, row, col, value, l)) }
      this.#validity.set(key, entry)
    }
    return entry.result.value
  }

  /** True when the cell value breaks a validation of the cell. */
  cellInvalid(row: string, col: string): boolean {
    return this.validity(row, col)?.ok === false
  }

  /** The text that a reader gets for the cell: the validation message and the marks of others. */
  cellDescription(row: string, col: string): string {
    const parts: string[] = []
    const result = this.validity(row, col)
    if (result && !result.ok) parts.push(result.message)
    const peers = this.peersAt(row, col)
    const l = this.locale()
    if (peers.lock) parts.push(l.t('sheet.peerLock', { name: peers.lock.name }))
    else if (peers.cursor) parts.push(l.t('sheet.peerCursor', { name: peers.cursor.name }))
    else if (peers.selection) parts.push(l.t('sheet.peerSelection', { name: peers.selection.name }))
    return parts.join(' ')
  }

  /** The values of the list validation of a cell, if it has one. */
  listOptions(row: string, col: string): string[] | undefined {
    for (const v of this.sheet.validations) {
      if (v.rule.kind === 'list' && this.contains(v.range, row, col)) return v.rule.values
    }
    return undefined
  }

  /**
   * The merges by their start column, as indices on the active sheet. A merge is a grid span:
   * the start column spans the merge columns on each merge row, and the rows join one run.
   */
  @cached get mergesByCol(): Map<string, { r0: number; r1: number; cols: number }[]> {
    const out = new Map<string, { r0: number; r1: number; cols: number }[]>()
    for (const m of this.sheet.merges) {
      const b = this.bounds(m)
      if (!b) continue
      const list = out.get(m.start.col) ?? []
      list.push({ r0: b.r0, r1: b.r1, cols: b.c1 - b.c0 + 1 })
      out.set(m.start.col, list)
    }
    return out
  }

  /** The rows and columns that a cell spans: more than one for the first cell of a merge. */
  spanAt(row: string, col: string): { rows: number; cols: number } {
    const r = this.rowIndex.get(row) ?? -1
    const merge = this.mergesByCol.get(col)?.find(m => m.r0 === r)
    return merge ? { rows: merge.r1 - merge.r0 + 1, cols: merge.cols } : { rows: 1, cols: 1 }
  }

  /** The table for `LatticeGrid`. A new table when the rows, the columns, the panes or the merges change. */
  @cached get table() {
    const sheet = this.sheet
    const frozen = sheet.frozen.cols
    const merges = this.mergesByCol
    const mergeAt = (col: string, rowId: string) => {
      const r = this.rowIndex.get(rowId) ?? -1
      return merges.get(col)?.find(m => r >= m.r0 && r <= m.r1)
    }
    // A non-literal meta: `editor` is a key that `@ember-lattice/editing` adds to the type.
    const dataMeta = {
      cell: SheetCell,
      cellKind: 'full',
      editor: this.Editor,
      cellDescription: (row: GridRow, column: { id: string }) =>
        this.cellDescription(row.id, column.id),
      cellInvalid: (row: GridRow, column: { id: string }) => this.cellInvalid(row.id, column.id),
      format: (value: unknown) =>
        value instanceof SheetCellValue
          ? this.workbook.display(value.sheet, value.row, value.col).text
          : String(value ?? ''),
    } as const
    const meta: LatticeColumnMeta = dataMeta
    const columns: Array<ColumnDef<typeof features, SheetRowRef>> = [
      // The grid shows the display position; frozen rows come first, so it is the sheet row.
      {
        ...rowNumberColumn({ header: this.locale().t('sheet.rowHeader'), size: 48 }),
        id: ROW_COLUMN,
        enableResizing: false,
      },
      ...sheet.cols.map((col, i): ColumnDef<typeof features, SheetRowRef> => ({
        id: col,
        header: columnLabel(i),
        size: COLUMN_SIZE,
        accessorFn: (ref: SheetRowRef) =>
          new SheetCellValue(
            this,
            sheet.id,
            ref.id,
            col,
            this.workbook.formulaText(sheet.id, ref.id, col),
          ),
        meta: { lattice: meta },
        ...(merges.has(col) && {
          spanColumns: ({ row }) => mergeAt(col, row.id)?.cols ?? 1,
          spanRows: ({ anchorRow, row }) => {
            const m = mergeAt(col, anchorRow.id)
            return !!m && m === mergeAt(col, row.id)
          },
        }),
      })),
    ]
    return constructTable({
      features,
      columns,
      data: sheet.rows.map(id => new SheetRowRef(id, this, sheet.id)),
      getRowId: (ref: SheetRowRef) => ref.id,
      autoResetCellSelection: false,
      // No span index for a sheet without merges (the 100k row gate has none).
      enableCellSpanning: merges.size > 0,
      initialState: {
        // Untracked: a size change goes to the table state, and does not make a new table.
        columnSizing: untrack(() => ({ ...sheet.colSizes })),
        columnPinning: { start: [ROW_COLUMN, ...sheet.cols.slice(0, frozen)], end: [] },
        rowPinning: { top: sheet.rows.slice(0, sheet.frozen.rows), bottom: [] },
      },
    })
  }

  columnSize(col: string): number {
    return this.table.getColumn(col)?.getSize() ?? COLUMN_SIZE
  }

  /** The `onCellEdit` path: a text, a moved cell (a fill), an old value (an undo) or a clear. */
  async edit(row: GridRow, col: string, value: unknown): Promise<void> {
    forget(row, col)
    // The sheet of the edited row: an undo can come after a switch to another sheet.
    const sheet = row.original instanceof SheetRowRef ? row.original.sheet : this.sheetId
    if (value instanceof SheetCellValue) {
      const same = value.sheet === sheet && value.row === row.id && value.col === col
      return this.input(
        row.id,
        col,
        same ? value.text : this.moved(value, row.id, col, sheet),
        sheet,
      )
    }
    return this.input(row.id, col, is.nullOrUndefined(value) ? '' : String(value), sheet)
  }

  /** The editor text of `from`, as Excel fills it into the cell at `row`, `col` of a sheet. */
  moved(from: SheetCellValue, row: string, col: string, sheet = this.sheetId): string {
    if (!from.text.startsWith('=')) return from.text
    const base = this.#indexOf(from.sheet, from.row, from.col)
    return fromR1C1(toR1C1(from.text, base), this.#indexOf(sheet, row, col))
  }

  /** The indices of a cell. A redo of a fill can be on a sheet that is not the active one. */
  #indexOf(sheetId: string, row: string, col: string) {
    if (sheetId === this.sheetId) {
      return { row: this.rowIndex.get(row) ?? 0, col: this.colIndex.get(col) ?? 0 }
    }
    const sheet = this.workbook.sheets.find(s => s.id === sheetId)
    const at = (ids: readonly string[] = [], id: string) => Math.max(0, ids.indexOf(id))
    return { row: at(sheet?.rows, row), col: at(sheet?.cols, col) }
  }

  /**
   * Sets a cell of a sheet (the active one by default) from typed text. A formula gets the closing
   * brackets that it does not have. Rejects with the validation note.
   */
  async input(row: string, col: string, typed: string, sheet = this.sheetId): Promise<void> {
    const text = closeBrackets(typed)
    this.#forgetCell(sheet, row, col)
    if (this.collab) return this.#send(this.collab, () => this.#opOf(sheet, row, col, text))
    this.#check(await this.workbook.setInput(sheet, row, col, text, this.locale()))
  }

  /** Throws the note of a refused input, and keeps it for the live region. */
  #check(result: InputResult): void {
    if (result.ok) return
    this.message = result.message
    throw new Error(result.message)
  }

  /**
   * The inputs that start before the batch is sent (a paste, a fill) are one session change: one
   * undo step.
   */
  async #send(collab: SheetCollab, read: () => Promise<SheetWireOp>): Promise<void> {
    const batch = (this.#batch ??= new InputBatch())
    batch.open++
    try {
      batch.ops.push(await read())
    } finally {
      if (--batch.open === 0) {
        if (this.#batch === batch) this.#batch = null
        batch.send(collab)
      }
    }
    await batch.sent
  }

  /** The `setCell` op of typed text. Rejects with the validation note. */
  async #opOf(sheet: string, row: string, col: string, text: string): Promise<SheetWireOp> {
    const input = parseInput(text)
    if (!input.formula && input.value !== undefined) {
      this.#check(await this.workbook.validate(sheet, row, col, input.value, this.locale()))
    }
    return setCellOp({ sheet, row, col }, input, f => toStored(f, sheet, this.workbook.refs()))
  }

  /**
   * Applies ops: wire ops through the session; rules and validations on the local model. Ops
   * with the same `group` are one undo step of the session.
   */
  async apply(ops: WorkbookOp[], options: { group?: string } = {}): Promise<void> {
    if (!this.collab) {
      await this.workbook.apply(ops)
      return
    }
    const local = ops.filter(op => LOCAL_OPS.has(op.type))
    const remote = ops.filter((op): op is SheetWireOp => !LOCAL_OPS.has(op.type))
    if (local.length) await this.workbook.apply(local)
    if (remote.length) await this.collab.apply(remote, options)
  }

  /** Undo through the session (with `@collab`): later writes of other users stay. */
  async undo(): Promise<void> {
    if (this.collab) this.#after(await this.collab.undo())
  }

  async redo(): Promise<void> {
    if (this.collab) this.#after(await this.collab.redo())
  }

  #after(ops: readonly SheetWireOp[]) {
    this.#forgetOps(ops)
    this.#syncSizes(ops)
  }

  /**
   * The `@onColumnResize` of the grid. Each step of a drag is a `resizeCols` op, at most one
   * each `RESIZE_THROTTLE` ms, and the end sends the final size. With `@collab`, the other users
   * see the drag, and the ops of one drag are one undo step.
   */
  columnResized = (columnId: string, size: number, phase: 'move' | 'end'): void => {
    if (columnId === ROW_COLUMN) return
    this.#resized('resizeCols', columnId, size === COLUMN_SIZE ? null : size, phase)
  }

  /** The `@onRowResize` of the grid: as `columnResized`, with `resizeRows` ops. */
  rowResized = (rowId: string, size: number, phase: 'move' | 'end'): void => {
    this.#resized('resizeRows', rowId, size === this.rowHeight ? null : size, phase)
  }

  #resized(
    type: 'resizeCols' | 'resizeRows',
    id: string,
    value: number | null,
    phase: 'move' | 'end',
  ) {
    if (this.#drag?.type !== type) {
      const sizes = untrack(() =>
        type === 'resizeCols' ? this.sheet.colSizes : this.sheet.rowSizes,
      )
      // A click on the separator, or a step with no change: no drag starts, no op.
      if (value === (sizes[id] ?? null)) return
      this.#drag = { type, group: `resize ${++this.#drags}`, sizes: {}, sent: -Infinity }
    }
    const drag = this.#drag
    drag.sizes[id] = value
    const now = Date.now()
    if (phase === 'end' || now - drag.sent >= RESIZE_THROTTLE) {
      drag.sent = now
      // The grid shows the new size already: a failed op only logs.
      this.apply([{ type, sheet: this.sheetId, sizes: { ...drag.sizes } }], {
        group: drag.group,
      }).catch((error: unknown) => console.error(error))
    }
    if (phase === 'end') this.#drag = null
  }

  /** Puts the column widths that ops changed into the table state (a remote op, an undo). */
  #syncSizes(ops: readonly SheetWireOp[]) {
    const sizes = this.sheet.colSizes
    const changed = ops.flatMap(op =>
      op.type === 'resizeCols' && op.sheet === this.sheetId ? Object.keys(op.sizes) : [],
    )
    if (changed.length === 0) return
    this.table.setColumnSizing(old => {
      const next = { ...old }
      for (const id of changed) {
        if (Object.hasOwn(sizes, id)) next[id] = sizes[id]!
        else delete next[id]
      }
      return next
    })
  }

  /** Removes the cached table value of a cell. The row can be gone, for example after a delete. */
  #forgetCell(sheet: string, row: string, col: string) {
    if (sheet === this.sheetId && this.rowIndex.has(row)) forget(this.table.getRow(row, true), col)
  }

  /** Removes the cached table values of the cells that ops wrote. */
  #forgetOps(ops: readonly SheetWireOp[]) {
    for (const op of ops) {
      if (op.type === 'setCell') this.#forgetCell(op.sheet, op.row, op.col)
    }
  }

  /** Adds a sheet with 100 rows and 26 columns, and makes it active. */
  async addSheet(): Promise<void> {
    const sheets = this.workbook.sheets
    const nameOf = (n: number) => this.locale().t('sheet.newSheetName', { number: String(n) })
    let n = sheets.length + 1
    while (sheets.some(s => s.id === `s${n}` || s.name === nameOf(n))) n++
    const id = `s${n}`
    const ids = (p: string, count: number) =>
      Array.from({ length: count }, (_, i) => `${p}${i + 1}`)
    await this.apply([
      {
        type: 'addSheet',
        id,
        name: nameOf(n),
        rows: ids(`${id}r`, 100),
        cols: ids(`${id}c`, 26),
      },
    ])
    this.select(id)
  }

  async rename(sheetId: string, name: string): Promise<void> {
    const trimmed = name.trim()
    if (trimmed === '' || this.workbook.sheets.some(s => s.id !== sheetId && s.name === trimmed)) {
      return
    }
    await this.apply([{ type: 'renameSheet', id: sheetId, name: trimmed }])
  }

  /** The other users at a cell: the cursor, a selection that holds it, and the soft lock. */
  peersAt(row: string, col: string) {
    let cursor: SheetPeer | undefined
    let selection: SheetPeer | undefined
    let lock: SheetPeer | undefined
    const sheet = this.sheetId
    const isHere = (at: CellRef | null) => at?.sheet === sheet && at.row === row && at.col === col
    for (const peer of this.peers) {
      if (isHere(peer.cursor)) cursor = peer
      if (isHere(peer.editing)) lock = peer
      const s = peer.selection
      if (s?.sheet === sheet && this.contains(s, row, col)) selection ??= peer
    }
    return { cursor, selection, lock }
  }

  /** The text of a cell when it is not `base` now, or null. Another user can remove the sheet. */
  changedText(cell: CellRef, base: string): string | null {
    if (!this.workbook.sheets.some(sheet => sheet.id === cell.sheet)) return null
    const now = this.workbook.formulaText(cell.sheet, cell.row, cell.col)
    return now === base ? null : now
  }

  /** Tells the user that another user changed the cell that this user edits. */
  sayRemoteChange(cell: CellRef): void {
    this.message = this.locale().t('sheet.remoteChange', { cell: this.address(cell.row, cell.col) })
  }

  /**
   * The cell editor opened or closed: the soft lock for the other users. The editor says it during a
   * render, and the page can show the presence: the session gets it after the render.
   */
  editing(cell: { row: string; col: string } | null): void {
    const lock = cell && { sheet: this.sheetId, ...cell }
    queueMicrotask(() => this.collab?.setEditing(lock))
  }

  #sync = () => {
    if (this.#destroyed) return
    const state = this.stateHost.read()
    const active = state.activeCell ?? null
    const changed =
      active?.rowId !== this.active?.rowId || active?.columnId !== this.active?.columnId
    if (changed) {
      this.active = active
      if (active) this.#forgetCell(this.sheetId, active.rowId, active.columnId)
      this.collab?.setPresence({
        cursor: active && { sheet: this.sheetId, row: active.rowId, col: active.columnId },
        selection: this.#selection(),
      })
    }
    this.#watch.sync()
  }

  #selection(): RangeRef | null {
    const range = this.table.getCellSelectionBounds().at(-1)
    if (!range) return null
    const rows = this.table.getRowModel().rows
    const cols = this.table.getAllLeafColumns()
    const start = { row: rows[range.minRowIndex]?.id, col: cols[range.minColumnIndex]?.id }
    const end = { row: rows[range.maxRowIndex]?.id, col: cols[range.maxColumnIndex]?.id }
    if (!isCell(start) || !isCell(end) || start.col === ROW_COLUMN) return null
    return { sheet: this.sheetId, start, end }
  }
}

/** Give it to the `EditController` of a `LatticeSheet`: `new EditController({ onCellEdit: sheetCellEdit })`. */
export function sheetCellEdit(row: GridRow, columnId: string, value: unknown): Promise<void> {
  const ref = row.original
  if (!(ref instanceof SheetRowRef)) {
    return Promise.reject(new Error('Lattice: sheetCellEdit needs a row of a LatticeSheet'))
  }
  return ref.surface.edit(row, columnId, value)
}
