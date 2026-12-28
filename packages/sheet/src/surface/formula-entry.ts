// The open formula of a `LatticeSheet`: the text in the formula bar or in the cell editor, its
// function help, and the refs that the pointer adds (ADR 0017, amendment 2). Only one of the two
// fields is open at a time, and the other field shows the same text.
import { cached, tracked } from '@glimmer/tracking'
import { renderSettled } from '@ember/renderer'
import is from '@sindresorhus/is'
import type { LatticeLocale } from '@ember-lattice/core'
import type { GridCellRef, GridEditing, GridPointing } from '@ember-lattice/ember'
import type { CellRef, FunctionInfo } from '@ember-lattice/formula'
import { callAt, canPoint, functionAt, nameAt, pointRef, refTokens } from './formula-text.ts'
import type { FieldText, RefToken } from './formula-text.ts'
import { PointMachine } from './point-machine.ts'
import type { OpenEditor, SheetSurface } from './surface.ts'

/** The most functions that the help list shows. */
const HELP_LIMIT = 8

const STEPS = new Map([
  ['ArrowDown', 1],
  ['ArrowUp', -1],
])

/** The functions at the top of the function menu, as in other spreadsheets. */
const COMMON = ['SUM', 'AVERAGE', 'COUNT', 'MIN', 'MAX']

/** The cells of one ref in the open formula, as indices. The ends are in the range. */
interface RefMark {
  r0: number
  r1: number
  c0: number
  c1: number
  color: number
  pending: boolean
}

/** What a cell shows of the refs: a color, the edges of the range, and if the ref is pending. */
export interface CellMark {
  color: number
  edges: string
  pending: boolean
}

/** The text that the user types in the bar, for one cell. */
interface Draft {
  readonly cell: CellRef
  readonly text: string
  /** The text of the cell in the model: a draft with this text does not write. */
  readonly base: string
}

export interface FormulaEntryOptions {
  locale: () => LatticeLocale
  editing: () => GridEditing | undefined
}

export class FormulaEntry implements GridPointing, OpenEditor {
  @tracked draft: Draft | null = null
  /** The caret position in the open field. */
  @tracked caret = 0
  /** The index of the active option in the function list. */
  @tracked helpIndex = 0
  /** The text that the user typed last: only then the function list opens. Escape clears it. */
  @tracked private typed: string | null = null
  @tracked menuOpen = false
  @tracked private barFocused = false
  /**
   * The mirror of the pointing machine, for render. `edit` is the open edit that it belongs to:
   * the next edit does not use it.
   */
  @tracked private point: { edit: object; start: number | null } | null = null
  private machine: PointMachine | null = null
  /** The cell where the drag started. */
  private from: GridCellRef | null = null
  /** The DOM ID of the sheet. */
  readonly id: string
  readonly surface: SheetSurface
  private readonly options: FormulaEntryOptions

  constructor(id: string, surface: SheetSurface, options: FormulaEntryOptions) {
    this.id = id
    this.surface = surface
    this.options = options
    surface.entry = this
  }

  get l() {
    return this.options.locale()
  }

  get barId() {
    return `${this.id}-address`
  }

  get listId() {
    return `${this.id}-functions`
  }

  get hintId() {
    return `${this.id}-hint`
  }

  get tipId() {
    return `${this.id}-tip`
  }

  get menuId() {
    return `${this.id}-menu`
  }

  optionId = (index: number) => `${this.id}-fn-${index}`
  isHelpActive = (index: number) => index === this.helpIndex

  // The open edit -----------------------------------------------------------------------------

  /** True with `@editing`: the sheet has the buttons, the function menu and the pointer mode. */
  get canEdit() {
    return this.options.editing() !== undefined
  }

  /** With no `@editing` the bar shows the formula, and the user cannot change it. */
  get isReadOnly() {
    return !this.canEdit
  }

  /** The plug-in of the grid, while its editor is open on the active cell. */
  private get cellEdit(): GridEditing | null {
    const editing = this.options.editing()
    const at = editing?.active
    const active = this.active
    const isHere = at && at.row.id === active?.rowId && at.column.id === active.columnId
    return isHere ? editing : null
  }

  /** True while the cell editor is open. The bar then shows its text. */
  get inCell() {
    return this.cellEdit !== null
  }

  /** The object of the open edit, or null. Each edit has its own. */
  private get edit(): object | null {
    return this.cellEdit?.active ?? this.cellDraft?.cell ?? null
  }

  get isOpen() {
    return this.edit !== null
  }

  get isClosed() {
    return !this.isOpen
  }

  get active() {
    return this.surface.active
  }

  get address() {
    const a = this.active
    return a ? this.surface.address(a.rowId, a.columnId) : ''
  }

  get editable() {
    const a = this.active
    return !!a && this.surface.colIndex.has(a.columnId)
  }

  get disabled() {
    return !this.editable
  }

  /** The draft of the active cell. A draft of another cell does not show. */
  private get cellDraft() {
    const a = this.active
    return a && this.isDraftOf(a.rowId, a.columnId) ? this.draft : null
  }

  private isDraftOf(row: string, col: string) {
    const cell = this.draft?.cell
    return cell?.row === row && cell.col === col && cell.sheet === this.surface.sheetId
  }

  /** The text of the bar for a cell while the user types it there, so the cell shows it too. */
  draftAt(row: string, col: string): string | undefined {
    return this.isDraftOf(row, col) ? this.draft?.text : undefined
  }

  get text() {
    const edit = this.cellEdit
    if (edit) return is.nullOrUndefined(edit.draft) ? '' : String(edit.draft)
    const draft = this.cellDraft
    if (draft) return draft.text
    const a = this.active
    if (!a || !this.editable) return ''
    return this.surface.workbook.formulaText(this.surface.sheetId, a.rowId, a.columnId)
  }

  // The fields --------------------------------------------------------------------------------

  private find(selector: string): HTMLInputElement | null {
    const el = document.querySelector(`#${this.id} ${selector}`)
    return el instanceof HTMLInputElement ? el : null
  }

  /** The input of the open edit: the cell editor or the bar. A list validation has no input. */
  private get input(): HTMLInputElement | null {
    if (this.inCell) return this.find('.lt-overlay .lt-sheet-input')
    const bar = this.find('.lt-sheet-formula')
    return this.isOpen || document.activeElement === bar ? bar : null
  }

  /** Opens the draft of the active cell in the bar, with the text that the bar shows. */
  private openDraft(text = this.text) {
    const a = this.active
    if (!a || !this.editable || !this.canEdit) return
    const open = this.cellDraft
    if (open) {
      this.draft = { ...open, text }
      return
    }
    // The draft of a different cell saves in its cell.
    void this.commit()
    const { sheetId: sheet, workbook } = this.surface
    const cell = { sheet, row: a.rowId, col: a.columnId }
    this.draft = { cell, text, base: workbook.formulaText(sheet, cell.row, cell.col) }
    this.surface.editor = this
    this.surface.editing(cell)
  }

  /** Closes the draft of the bar, and gives it. */
  private closeDraft(): Draft | null {
    const { draft } = this
    this.draft = null
    this.from = null
    if (this.surface.editor === this) {
      this.surface.editor = null
      this.surface.editing(null)
    }
    return draft
  }

  /** The surface calls this after the ops of another user, while the bar has a draft. */
  remoteChange(): void {
    const { draft } = this
    const now = draft && this.surface.changedText(draft.cell, draft.base)
    if (!draft || now === null) return
    const isTyped = draft.text !== draft.base
    this.draft = { ...draft, base: now, text: isTyped ? draft.text : now }
    if (isTyped) this.surface.sayRemoteChange(draft.cell)
  }

  /** Puts a text in the open field, with the caret and the focus there. */
  private write(input: HTMLInputElement, { text, start }: FieldText) {
    const edit = this.cellEdit
    if (edit) edit.setDraft(text)
    else this.openDraft(text)
    this.caret = start
    this.helpIndex = 0
    // The same text as the render sets: the render then does not move the caret.
    input.value = text
    input.focus({ preventScroll: true })
    input.setSelectionRange(start, start)
    // The browser does not scroll to a caret that a script sets. shortcut: the place of the caret is
    // an average of the letter widths; measure the text when a proportional font needs more.
    input.scrollLeft = (input.scrollWidth * start) / text.length - input.clientWidth / 2
    this.syncMachine(input)
  }

  /** The user typed in the bar. */
  onBarInput = (event: Event) => {
    if (!(event.target instanceof HTMLInputElement)) return
    this.takeEdit()
    this.openDraft(event.target.value)
    this.onTyped(event)
  }

  /** The user typed in the bar or in the cell editor. */
  onTyped = (event: Event) => {
    this.helpIndex = 0
    this.typed = this.text
    this.readCaret(event)
  }

  /** The caret can be in a new place: a pending ref is then complete. */
  readCaret = (event: Event) => {
    const input = event.target
    if (!(input instanceof HTMLInputElement)) return
    this.caret = input.selectionStart ?? input.value.length
    this.syncMachine(input)
  }

  /** A new edit has a new caret. The browser sets it after this event. */
  onFieldFocus = (event: FocusEvent) =>
    queueMicrotask(() => {
      if (event.target === document.activeElement) this.readCaret(event)
    })

  onBarFocus = (event: FocusEvent) => {
    if (!(event.target instanceof HTMLInputElement)) return
    this.barFocused = true
    this.takeEdit()
  }

  /** The bar takes the text of the open cell editor: only one field is open. */
  private takeEdit() {
    const edit = this.cellEdit
    if (!edit) return
    this.openDraft()
    edit.cancel()
  }

  /**
   * The focus leaves a part of the bar. A render that removes that part also sends this event, and
   * a write must wait until the render ends.
   */
  onBarLeave = ({ target, relatedTarget }: FocusEvent) =>
    queueMicrotask(() => {
      this.barFocused = document.activeElement === this.find('.lt-sheet-formula')
      if (relatedTarget ? this.isOfEdit(relatedTarget) : !isLeft(target)) return
      // The menu can have the focus while the cell editor is open.
      if (relatedTarget) void this.cellEdit?.commit()
      void this.commit()
    })

  /** True for the parts of the open edit: the bar and the cell editor. */
  private isOfEdit(target: EventTarget) {
    const overlay = document.querySelector(`#${this.id} .lt-overlay`)
    return this.holds(target) || (target instanceof Node && !!overlay?.contains(target))
  }

  /** A press on the bar, but not in its input, keeps the focus and the caret. */
  onBarDown = (event: MouseEvent) => {
    if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
  }

  /** The keys of the bar. */
  onBarKey = async (event: KeyboardEvent) => {
    if (this.helpKey(event)) return
    if (event.key === 'Escape') this.closeDraft()
    if (event.key !== 'Enter') return
    event.preventDefault()
    await this.commit()
  }

  // Save and cancel ---------------------------------------------------------------------------

  /** Saves the draft of the bar in its own cell. A draft with no change does not write. */
  async commit() {
    const draft = this.closeDraft()
    if (!draft || !this.canEdit || draft.text === draft.base) return
    const { sheet, row, col } = draft.cell
    try {
      if (draft.text === this.surface.workbook.formulaText(sheet, row, col)) return
      await this.surface.input(row, col, draft.text, sheet)
    } catch {
      // The surface keeps the message for the live region.
    }
  }

  /** The accept button. A value that is not valid keeps the cell editor open. */
  accept = async () => {
    const edit = this.cellEdit
    if (edit && !(await edit.commit())) return
    await this.commit()
    this.focusCell()
  }

  /** The cancel button. */
  cancel = () => {
    this.cellEdit?.cancel()
    this.closeDraft()
    this.focusCell()
  }

  private focusCell() {
    void renderSettled().then(() => {
      const cell = document.querySelector(`#${this.id} .lt-grid [role="gridcell"][tabindex="0"]`)
      if (cell instanceof HTMLElement) cell.focus()
    })
  }

  // The function help -------------------------------------------------------------------------

  private get functions(): FunctionInfo[] {
    return this.surface.workbook.engine.functions()
  }

  /** The functions that start with the name at the caret, with their signatures. */
  get help(): FunctionInfo[] {
    const text = this.text
    if (this.typed !== text) return []
    const name = nameAt(text, this.caret)?.toUpperCase()
    if (!name) return []
    return this.functions.filter(f => f.name.startsWith(name)).slice(0, HELP_LIMIT)
  }

  get helpOpen() {
    return this.canEdit && (this.isOpen || this.barFocused) && this.help.length > 0
  }

  get activeOption() {
    return this.helpOpen ? this.optionId(this.helpIndex) : undefined
  }

  /** The signature of the call at the caret. */
  get hint(): string | undefined {
    if (!this.isOpen && !this.barFocused) return undefined
    const name = callAt(this.text, this.caret)?.toUpperCase()
    if (!name) return undefined
    const fn = this.functions.find(f => f.name === name)
    return fn ? (fn.signature ?? `${fn.name}()`) : undefined
  }

  /** What the mouse can do at the caret. */
  get tip(): string | undefined {
    if (!this.canEdit || !this.isOpen) return undefined
    if (this.pending !== null) return this.hint && this.l.t('sheet.pointMore')
    return canPoint(this.text, this.caret, this.caret) ? this.l.t('sheet.pointCell') : undefined
  }

  /** The IDs of the hint and the tip, for the open field. */
  get helpIds() {
    return [this.hint && this.hintId, this.tip && this.tipId].filter(Boolean).join(' ') || undefined
  }

  get barDescribedBy() {
    const help = this.inCell ? undefined : this.helpIds
    return help ? `${this.barId} ${help}` : this.barId
  }

  signatureOf = (fn: FunctionInfo) => fn.signature ?? fn.name

  /** Puts `NAME(` in place of the typed name, and the caret after it. */
  insertFunction = (fn: FunctionInfo) => {
    const input = this.input
    if (input) this.write(input, functionAt(fieldOf(input), fn.name))
  }

  onOptionDown = (fn: FunctionInfo) => (event: MouseEvent) => {
    // Keep the focus in the field.
    event.preventDefault()
    this.insertFunction(fn)
  }

  closeHelp() {
    this.typed = null
  }

  /** The list keys: the arrows move, Enter and Tab insert, Escape closes. True when handled. */
  private helpKey(event: KeyboardEvent): boolean {
    if (!this.helpOpen) return false
    const help = this.help
    const step = STEPS.get(event.key)
    if (step) this.helpIndex = (this.helpIndex + step + help.length) % help.length
    else if (['Enter', 'Tab'].includes(event.key)) {
      this.insertFunction(help[this.helpIndex] ?? help[0]!)
    } else if (event.key === 'Escape') this.closeHelp()
    else return false
    event.preventDefault()
    return true
  }

  /** The keys of the cell editor. The grid owns all keys but the keys of the list. */
  onCellKey = (event: KeyboardEvent) => void this.helpKey(event)

  /**
   * The grid cancels the edit on Escape in the capture phase of its overlay. The panel is around
   * the overlay: here Escape closes the list first.
   */
  onPanelKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !this.inCell || !this.helpOpen) return
    event.preventDefault()
    this.closeHelp()
  }

  // The function menu -------------------------------------------------------------------------

  get commonFunctions(): FunctionInfo[] {
    const all = this.functions
    return COMMON.flatMap(name => all.find(f => f.name === name) ?? [])
  }

  get allFunctions() {
    return this.functions
  }

  toggleMenu = () => {
    if (this.menuOpen) return this.closeMenu()
    // The function goes in at the caret of the bar, also when the user did not type yet.
    if (this.barFocused) this.openDraft()
    this.menuOpen = true
    void renderSettled().then(() => this.menuItems[0]?.focus())
  }

  /** Closes the menu. The focus goes back to the open field, else to the button. */
  closeMenu = () => {
    this.menuOpen = false
    const button = document.querySelector<HTMLElement>(`#${this.id} .lt-sheet-insert`)
    const back = this.input ?? button
    back?.focus()
  }

  /** The focus went to an element outside the menu. */
  onMenuLeave = (event: FocusEvent) => {
    const menu = event.currentTarget
    const to = event.relatedTarget
    if (menu instanceof Element && to instanceof Node && menu.contains(to)) return
    // The render that removes the menu also sends this event. A write must wait until it ends.
    queueMicrotask(() => (this.menuOpen = false))
  }

  private get menuItems(): HTMLElement[] {
    return [...document.querySelectorAll<HTMLElement>(`#${this.menuId} [role="menuitem"]`)]
  }

  /** The keys of the menu (APG menu): the arrows, Home, End, the first letter and Escape. */
  onMenuKey = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey) return
    const next = itemForKey(event.key, this.menuItems)
    if (event.key === 'Escape') this.closeMenu()
    else if (!next) return
    event.preventDefault()
    next?.focus()
  }

  /** Inserts a function in the open field. With no open edit, it starts one in the active cell. */
  chooseFunction = (fn: FunctionInfo) => () => {
    this.menuOpen = false
    if (this.isOpen && this.input) return this.insertFunction(fn)
    const a = this.active
    if (!a || !this.editable) return
    const start = functionAt({ text: '', start: 0, end: 0 }, fn.name)
    // A cell with a list validation has a select: its formula starts in the bar.
    const isSelect = this.surface.listOptions(a.rowId, a.columnId) !== undefined
    if (isSelect || !this.surface.stateHost.startEditing(a.rowId, a.columnId)) {
      const bar = this.find('.lt-sheet-formula')
      if (bar) this.write(bar, start)
      return
    }
    // The grid opens the editor and gives it the focus after the render.
    void renderSettled().then(() => {
      const input = this.input
      if (input) this.write(input, start)
    })
  }

  // The refs of the mouse (`GridPointing`) ----------------------------------------------------

  /** The machine of the open edit, after the last text and caret of its field. */
  private syncMachine(input: HTMLInputElement): PointMachine | null {
    const { edit } = this
    if (!edit) return null
    const now = fieldOf(input)
    const old = this.machine
    if (!old || this.point?.edit !== edit) {
      const machine = new PointMachine(now)
      const mirror = () => (this.point = { edit, start: machine.span?.start ?? null })
      machine.subscribe(mirror)
      mirror()
      this.machine = machine
      return machine
    }
    const { text, start, end } = old.field
    if (text !== now.text || start !== now.start || end !== now.end) old.type(now)
    return old
  }

  press = (cell: GridCellRef | null): boolean => {
    const { input } = this
    if (!input || !this.canPress(input)) return false
    if (!this.isOpen) this.openDraft()
    const machine = this.syncMachine(input)
    if (!machine) return false
    if (!cell || !this.isTarget(cell)) return true
    this.from = cell
    machine.press(this.refOf(cell, cell))
    this.write(input, machine.field)
    return true
  }

  /** True when a value can go at the caret, or in place of the pending ref. */
  private canPress(input: HTMLInputElement): boolean {
    if (this.isOpen) return this.syncMachine(input)?.can.press ?? false
    const { text, start, end } = fieldOf(input)
    return canPoint(text, start, end)
  }

  move = (cell: GridCellRef) => {
    const { input, from, machine, edit } = this
    // The user can cancel or save the edit during a drag.
    if (!edit || this.point?.edit !== edit) return
    if (!input || !from || !machine?.can.move || !this.surface.colIndex.has(cell.columnId)) return
    machine.move(this.refOf(from, cell))
    this.write(input, machine.field)
  }

  end = () => {
    this.from = null
    if (this.machine?.can.release) this.machine.release()
  }

  /** The bar is a part of the edit: a press or a focus there does not save the cell editor. */
  holds = (target: EventTarget | null) =>
    target instanceof Element && target.closest('.lt-sheet-bar')?.parentElement?.id === this.id

  /** A row number and the edited cell have no ref. */
  private isTarget({ rowId, columnId }: GridCellRef) {
    const active = this.active
    const isEdited = rowId === active?.rowId && columnId === active.columnId
    return !isEdited && this.surface.colIndex.has(columnId) && this.surface.rowIndex.has(rowId)
  }

  private refOf(from: GridCellRef, to: GridCellRef): string {
    const at = ({ rowId, columnId }: GridCellRef) => ({
      row: this.surface.rowIndex.get(rowId) ?? 0,
      col: this.surface.colIndex.get(columnId) ?? 0,
    })
    return pointRef(at(from), at(to))
  }

  // The colors --------------------------------------------------------------------------------

  /** The place of the pending ref in the text, or null. */
  private get pending(): number | null {
    return this.point && this.point.edit === this.edit ? this.point.start : null
  }

  /** The parts of the open formula, with their colors. */
  @cached get tokens(): RefToken[] {
    return refTokens(this.text)
  }

  /** True while the field shows its text in the colors of the refs. */
  get isColored() {
    return this.isOpen && this.tokens.some(token => token.color)
  }

  @cached private get marks(): RefMark[] {
    if (!this.isOpen) return []
    const sheet = this.surface.sheet.name.toUpperCase()
    return this.tokens.flatMap(({ ref, color, start }) => {
      if (!ref || !color || (ref.sheet && ref.sheet.toUpperCase() !== sheet)) return []
      const { start: a, end: b = a } = ref
      // Whole columns have no row, and whole rows have no column.
      const ends = (x: number | undefined, y: number | undefined) =>
        [Math.min(x ?? 0, y ?? 0), Math.max(x ?? Infinity, y ?? Infinity)] as const
      const [r0, r1] = ends(a.row, b.row)
      const [c0, c1] = ends(a.col, b.col)
      return [{ r0, r1, c0, c1, color, pending: start === this.pending }]
    })
  }

  /** The mark of a cell on the active sheet: the pending ref wins, then the first ref. */
  markAt(row: string, col: string): CellMark | undefined {
    const marks = this.marks
    if (marks.length === 0) return undefined
    const r = this.surface.rowIndex.get(row) ?? -1
    const c = this.surface.colIndex.get(col) ?? -1
    const here = marks.filter(m => r >= m.r0 && r <= m.r1 && c >= m.c0 && c <= m.c1)
    const mark = here.find(m => m.pending) ?? here[0]
    if (!mark) return undefined
    const { rows, cols } = this.surface.spanAt(row, col)
    const edges = [
      r === mark.r0 && 'top',
      r + rows > mark.r1 && 'bottom',
      c === mark.c0 && 'start',
      c + cols > mark.c1 && 'end',
    ]
    return { color: mark.color, pending: mark.pending, edges: edges.filter(Boolean).join(' ') }
  }
}

/** The item of a menu that a key goes to, from the item with the focus. */
function itemForKey(key: string, items: HTMLElement[]): HTMLElement | undefined {
  const at = items.findIndex(item => item === document.activeElement)
  const step = STEPS.get(key)
  if (step) return items[(at + step + items.length) % items.length]
  if (key === 'Home') return items[0]
  if (key === 'End') return items.at(-1)
  if (!/^[a-z]$/i.test(key)) return undefined
  const isNext = (item: HTMLElement) => item.textContent.trim().startsWith(key.toUpperCase())
  return [...items.slice(at + 1), ...items].find(isNext)
}

/** True when the user left an element for no element. False when the window lost the focus. */
function isLeft(target: EventTarget | null): boolean {
  return target instanceof Node && target.isConnected && document.hasFocus()
}

function fieldOf(input: HTMLInputElement): FieldText {
  const { value: text, selectionStart, selectionEnd } = input
  return { text, start: selectionStart ?? text.length, end: selectionEnd ?? text.length }
}
