// The editing plug-in of `LatticeGrid` (`@editing`, plan section 7). It owns the values: the edit
// machine, validation through the column schema, the optimistic save, batch staging and undo.
// The grid owns the keys, the focus, the overlay and the range geometry.
import { tracked } from '@glimmer/tracking'
import is from '@sindresorhus/is'
import { runValidator } from '@ember-formwright/ember'
import { latticeLocale } from '@ember-lattice/core'
import type { LatticeLocale, LatticeLocaleTextOverride } from '@ember-lattice/core'
import type { GridColumn, GridRow } from '@ember-lattice/ember'
import CellEditor from './cell-editor.gts'
import RowEditor from './row-editor.gts'
import { EditMachine, EditState } from './machine.ts'
import { fillSeries } from './series.ts'
import { parseTsv } from './tsv.ts'
import { editorOf, parserOf } from './typed-editor.ts'
import { UndoStack } from './undo.ts'

/** One cell: its row and its column (the grid `GridEditCell`). */
export interface EditCell {
  row: GridRow
  column: GridColumn
}

/** Saves one value. A rejected promise rolls the value back. */
export type OnCellEdit = (row: GridRow, columnId: string, value: unknown) => unknown

/** An update op of the Lattice protocol (`RowOp`), for a data source `mutate`. */
export interface UpdateOp {
  type: 'update'
  id: string
  changes: Record<string, unknown>
}

/** The result of a data source `mutate` (`MutateResult`): one result for each op. */
export interface UpdateResult {
  results: ReadonlyArray<{ status: 'ok' | 'error'; message?: string }>
}

export interface EditControllerOptions {
  /** Saves one value. Give this or `mutate`. */
  onCellEdit?: OnCellEdit
  /** A data source `mutate` (`@ember-lattice/data`). It gets one update op for each value. */
  mutate?: (ops: UpdateOp[]) => Promise<UpdateResult>
  /** Stage the edits (`data-dirty`) until `commitAll()`. Default: false, each edit saves. */
  batch?: boolean
  /** Full-row edit: Enter opens an editor for each editable column of the row. Default: false. */
  rowEdit?: boolean
  /**
   * The owner of the app (for example `getOwner(this)`): the messages take the locale text and
   * the locale of `setLatticeLocale`. Without it, the messages are in English.
   */
  owner?: object
  /** Locale text that replaces the owner text for the messages of this controller. */
  localeText?: LatticeLocaleTextOverride
  /** The locale of the messages and of the type parse. Default: the owner locale. */
  locale?: string
}

/** One cell write: the value before and after, so the inverse is the same change backwards. */
interface Change {
  cell: EditCell
  before: unknown
  after: unknown
}

interface Pending {
  cell: EditCell
  value: unknown
  /** True for a batch value that waits for `commitAll()`. */
  staged: boolean
}

const keyOf = (rowId: string, columnId: string) => `${rowId}\u0000${columnId}`
const metaOf = (column: GridColumn) => column.columnDef.meta?.lattice
const headerOf = (column: GridColumn) => {
  const header = column.columnDef.header
  return is.string(header) ? header : column.id
}
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Give it to `LatticeGrid` as `@editing`: it fits the grid `GridEditing` interface. */
export class EditController {
  readonly Editor = CellEditor
  readonly RowEditor = RowEditor

  @tracked active: EditCell | null = null
  @tracked draft: unknown = undefined
  @tracked state: string = EditState.Viewing.value
  @tracked errors: readonly string[] = []
  /** The message of the last failed save, or null. */
  @tracked lastError: string | null = null
  /** The last result for the grid live region: a save, a failed save, a paste. */
  @tracked message = ''
  /** The row in a full-row edit, or null. */
  @tracked activeRow: GridRow | null = null
  /** The values of a full-row edit, by column ID. Each change replaces the object. */
  @tracked rowDraft: Readonly<Record<string, unknown>> = {}
  private rowColumns: GridColumn[] = []
  /** The values that are staged or in a save, by cell. Each change replaces the map. */
  @tracked private pending: ReadonlyMap<string, Pending> = new Map()

  private machine = new EditMachine()
  private stack = new UndoStack<Change[]>()
  private options: EditControllerOptions

  constructor(options: EditControllerOptions) {
    this.options = options
  }

  /** The locale of the messages and of the type parse. */
  get locale(): LatticeLocale {
    return latticeLocale(this.options.owner, this.options.localeText, this.options.locale)
  }

  get batch() {
    return this.options.batch ?? false
  }

  get mode(): 'cell' | 'row' {
    return this.options.rowEdit ? 'row' : 'cell'
  }

  /** The number of staged values (batch edit). */
  get dirtyCount() {
    return [...this.pending.values()].filter(p => p.staged).length
  }

  /** A column with an editor, or with an `<:editor>` block (the template form). */
  canEdit = ({ column }: EditCell) =>
    editorOf(column) !== undefined || metaOf(column)?.editorBlock === true

  pendingValue = (rowId: string, columnId: string) => this.pending.get(keyOf(rowId, columnId))

  isDirty = (rowId: string, columnId: string) =>
    this.pending.get(keyOf(rowId, columnId))?.staged ?? false

  /** The value that the cell shows: a staged or saving value, else the row value. */
  valueOf(cell: EditCell): unknown {
    const pending = this.pending.get(keyOf(cell.row.id, cell.column.id))
    return pending ? pending.value : cell.row.getValue(cell.column.id)
  }

  /** A text (from a key, a paste) as a value of the column: its `parse`, else the text. */
  parse(cell: EditCell, text: string): unknown {
    const parse = parserOf(cell.column, this.locale.locale)
    return parse ? parse(text) : text
  }

  begin(cell: EditCell, text?: string) {
    if (!this.canEdit(cell)) return
    this.newMachine().begin()
    this.errors = []
    this.draft = text === undefined ? this.valueOf(cell) : this.parse(cell, text)
    this.active = cell
  }

  /** A new machine for each edit: a save in flight does not block the next edit. */
  private newMachine() {
    const machine = new EditMachine()
    machine.subscribe(m => {
      if (this.machine === m && m.state.value !== this.state) this.state = m.state.value
    })
    this.machine = machine
    return machine
  }

  setDraft = (value: unknown) => {
    this.draft = value
  }

  cancel() {
    if (this.machine.can.cancel) this.machine.cancel()
    this.active = null
    this.activeRow = null
    this.errors = []
  }

  /** Opens a full-row edit over the columns that it can edit. */
  beginRow(row: GridRow, columns: ReadonlyArray<GridColumn>) {
    this.rowColumns = columns.filter(column => this.canEdit({ row, column }))
    if (this.rowColumns.length === 0) return
    this.newMachine().begin()
    this.errors = []
    this.rowDraft = Object.fromEntries(
      this.rowColumns.map(column => [column.id, this.valueOf({ row, column })]),
    )
    this.activeRow = row
  }

  setRowValue = (columnId: string, value: unknown) => {
    this.rowDraft = { ...this.rowDraft, [columnId]: value }
  }

  /** Validates every field, then saves the changed values as one undo step. */
  async commitRow(): Promise<boolean> {
    const row = this.activeRow
    if (!row) return true
    const machine = this.machine
    // A second Enter while the first one validates.
    if (!machine.can.validate) return false
    const draft = this.rowDraft
    const cells = this.rowColumns.map(column => ({ row, column }))
    machine.validate()
    const results = await Promise.all(cells.map(c => this.validate(c, draft[c.column.id])))
    // A cancel or a new edit while the validation ran: this edit is over.
    if (machine !== this.machine || this.activeRow !== row) return false
    const errors = results.flatMap((list, i) =>
      list.map(error => `${headerOf(cells[i]!.column)}: ${error}`),
    )
    if (errors.length > 0) {
      this.errors = errors
      machine.invalid()
      return false
    }
    machine.save()
    this.activeRow = null
    const changes = cells
      .map(cell => ({ cell, before: this.valueOf(cell), after: draft[cell.column.id] }))
      .filter(change => !Object.is(change.before, change.after))
    if (changes.length === 0) {
      machine.resolve()
      return true
    }
    this.stack.push(changes)
    void this.apply(changes, 'after').then(saved => {
      if (saved) machine.resolve()
      else machine.reject()
      if (this.batch) return
      const l = this.locale
      this.message = saved
        ? l.t('editing.savedRow')
        : l.t('editing.saveRowFailed', { error: this.lastError ?? '' })
    })
    return true
  }

  async commit(): Promise<boolean> {
    const cell = this.active
    if (!cell) return true
    const machine = this.machine
    if (!machine.can.validate) return false
    const value = this.draft
    machine.validate()
    const errors = await this.validate(cell, value)
    // A cancel or a new edit while the validation ran: this edit is over.
    if (machine !== this.machine || this.active !== cell) return false
    if (errors.length > 0) {
      this.errors = errors
      machine.invalid()
      return false
    }
    machine.save()
    this.active = null
    const change = { cell, before: this.valueOf(cell), after: value }
    if (Object.is(change.before, change.after)) {
      machine.resolve()
      return true
    }
    const op = [change]
    this.stack.push(op)
    const name = headerOf(cell.column)
    void this.apply(op, 'after').then(saved => {
      if (saved) machine.resolve()
      else machine.reject()
      if (this.batch) return
      const l = this.locale
      this.message = saved
        ? l.t('editing.savedCell', { column: name })
        : l.t('editing.saveCellFailed', { column: name, error: this.lastError ?? '' })
    })
    return true
  }

  async validate(cell: EditCell, value: unknown): Promise<string[]> {
    const schema = metaOf(cell.column)?.schema
    if (!schema) return []
    const errors: Record<string, string[] | undefined> = await runValidator(schema, value)
    return Object.values(errors).flatMap(list => list ?? [])
  }

  async undo() {
    const op = this.stack.undo()
    if (op) await this.apply(op, 'before')
  }

  async redo() {
    const op = this.stack.redo()
    if (op) await this.apply(op, 'after')
  }

  async paste(text: string, cellAt: (row: number, col: number) => EditCell | undefined) {
    const changes: Change[] = []
    parseTsv(text).forEach((cells, r) =>
      cells.forEach((cellText, c) => {
        const cell = cellAt(r, c)
        if (cell && this.canEdit(cell)) {
          changes.push({ cell, before: this.valueOf(cell), after: this.parse(cell, cellText) })
        }
      }),
    )
    const written = await this.write(changes)
    const refused = changes.length - written
    const l = this.locale
    // Two whole sentences, each with its own plural; a space joins them.
    const pasted = l.plural('editing.pastedCells', written)
    this.message = refused > 0 ? `${pasted} ${l.plural('editing.refusedValues', refused)}` : pasted
  }

  async fill(lines: ReadonlyArray<{ source: EditCell[]; target: EditCell[] }>) {
    const changes: Change[] = []
    for (const { source, target } of lines) {
      const values = fillSeries(
        source.map(cell => this.valueOf(cell)),
        target.length,
      )
      target.forEach((cell, i) => {
        if (this.canEdit(cell)) changes.push({ cell, before: this.valueOf(cell), after: values[i] })
      })
    }
    await this.write(changes)
  }

  async clear(cells: EditCell[]) {
    await this.write(
      cells
        .filter(cell => this.canEdit(cell))
        .map(cell => ({ cell, before: this.valueOf(cell), after: null })),
    )
  }

  /** Saves all staged values (batch edit). A failed save keeps its values staged. */
  async commitAll() {
    const staged = [...this.pending.values()].filter(p => p.staged)
    this.mark(staged, false)
    await Promise.all(staged.map(p => this.save(p)))
  }

  /** Drops all staged values (batch edit). */
  discard() {
    this.drop([...this.pending.values()].filter(p => p.staged))
  }

  /** Many changes as one undo step. It gives the number of values that the schema let through. */
  private async write(all: Change[]): Promise<number> {
    // The same path as a cell edit: a value that the column schema refuses is not written.
    const errors = await Promise.all(all.map(c => this.validate(c.cell, c.after)))
    const changes = all.filter((_, i) => errors[i]?.length === 0)
    if (changes.length === 0) return 0
    this.stack.push(changes)
    await this.apply(changes, 'after')
    return changes.length
  }

  /** Writes one side of the changes: staged in a batch, else an optimistic save. */
  private async apply(changes: Change[], side: 'before' | 'after'): Promise<boolean> {
    const entries = changes.map(c => ({ cell: c.cell, value: c[side], staged: this.batch }))
    this.mark(entries, this.batch)
    if (this.batch) return true
    const results = await Promise.all(entries.map(p => this.save(p)))
    const saved = results.every(Boolean)
    if (!saved && side === 'after') this.keepSaved(changes, results)
    return saved
  }

  /** The undo step keeps only the saved changes: an undo of a failed one would write its old value. */
  private keepSaved(changes: Change[], results: boolean[]) {
    const kept = changes.filter((_, i) => results[i])
    changes.length = 0
    for (const change of kept) changes.push(change)
    if (kept.length === 0) this.stack.remove(changes)
  }

  private async save(entry: Pending): Promise<boolean> {
    const { cell, value } = entry
    try {
      await this.send(cell, value)
      this.drop([entry])
      return true
    } catch (error) {
      this.lastError = messageOf(error)
      // A batch value stays staged, so the user can try again. Else the value rolls back.
      // A newer value for the same cell stays.
      if (!this.batch) this.drop([entry])
      else if (this.pendingValue(cell.row.id, cell.column.id) === entry) this.mark([entry], true)
      return false
    }
  }

  private async send(cell: EditCell, value: unknown) {
    const { onCellEdit, mutate } = this.options
    if (mutate) {
      const result = await mutate([
        { type: 'update', id: cell.row.id, changes: { [cell.column.id]: value } },
      ])
      const error = result.results.find(r => r.status === 'error')
      if (error) throw new Error(error.message ?? this.locale.t('editing.saveFailed'))
    } else {
      await onCellEdit?.(cell.row, cell.column.id, value)
    }
  }

  private mark(entries: Pending[], staged: boolean) {
    const next = new Map(this.pending)
    for (const entry of entries) {
      entry.staged = staged
      next.set(keyOf(entry.cell.row.id, entry.cell.column.id), entry)
    }
    this.pending = next
  }

  /** Removes the entries. A newer value for the same cell stays. */
  private drop(entries: Pending[]) {
    const next = new Map(this.pending)
    for (const entry of entries) {
      const key = keyOf(entry.cell.row.id, entry.cell.column.id)
      if (next.get(key) === entry) next.delete(key)
    }
    this.pending = next
  }
}
