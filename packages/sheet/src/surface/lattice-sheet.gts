// LatticeSheet: the Sheet surface (plan section 4.7, ADR 0017). It renders the active sheet of a
// `Workbook` with `LatticeGrid` in the `sheet` preset, a formula bar with function help, sheet
// tabs, notes and the marks of other users.
import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { guidFor } from '@ember/object/internals'
import { renderSettled } from '@ember/renderer'
import { getOwner } from '@ember/owner'
import { latticeLocale } from '@ember-lattice/core'
import type { LatticeLocaleTextOverride } from '@ember-lattice/core'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridEditing, GridNotes } from '@ember-lattice/ember'
import type { FunctionInfo } from '@ember-lattice/formula'
import type { SheetBook, SheetModel } from './model.ts'
import { SheetSurface } from './surface.ts'
import type { SheetCollab, SheetPeer } from './surface.ts'

export interface LatticeSheetSignature {
  Element: HTMLDivElement
  Args: {
    workbook: SheetBook
    /** The accessible name of the grid. */
    label: string
    /** An `EditController` from `@ember-lattice/editing` with `onCellEdit: sheetCellEdit`. */
    editing?: GridEditing
    /** A `CollabSession` from `@ember-lattice/collab`: ops go through it, and peers show. */
    collab?: SheetCollab
    /** The row height in px. Default: 28. */
    rowHeight?: number
    /** Locale text that replaces the owner text for this sheet. */
    localeText?: LatticeLocaleTextOverride
    /** The locale of the messages. Default: the owner locale. */
    locale?: string
  }
}

/** The most functions that the help list shows. */
const HELP_LIMIT = 8

/** The text before the caret outside string literals, or null inside a string. */
function codeBefore(text: string, caret: number): string | null {
  const before = text.slice(0, caret)
  return (before.match(/"/g)?.length ?? 0) % 2 === 0 ? before : null
}

/** The function name that the user types at the caret, for example `SU` in `=1+SU`. */
function nameAt(text: string, caret: number): string | null {
  const before = codeBefore(text, caret)
  if (!text.startsWith('=') || before === null) return null
  return /(?:^=|[^A-Za-z0-9_.$!:])([A-Za-z][A-Za-z0-9.]*)$/.exec(before)?.[1] ?? null
}

/** The name of the innermost open call at the caret, for example `IF` in `=IF(A1>2, `. */
function callAt(text: string, caret: number): string | null {
  const before = codeBefore(text, caret)
  if (!text.startsWith('=') || before === null) return null
  let depth = 0
  for (let i = before.length - 1; i >= 0; i--) {
    const ch = before[i]
    if (ch === ')') depth++
    else if (ch === '(') {
      if (depth === 0) return /([A-Za-z][A-Za-z0-9.]*)$/.exec(before.slice(0, i))?.[1] ?? null
      depth--
    }
  }
  return null
}

class SheetView extends Component<LatticeSheetSignature> {
  readonly id = guidFor(this)
  readonly surface = new SheetSurface(this.args.workbook, {
    collab: this.args.collab,
    rowHeight: this.args.rowHeight ?? 28,
    locale: () => this.l,
  })

  get l() {
    return latticeLocale(getOwner(this), this.args.localeText, this.args.locale)
  }
  /** The formula bar text while the user types, for one cell; null shows the active cell. */
  @tracked draft: { key: string; text: string } | null = null
  /** The sheet in a rename, or null. */
  @tracked renaming: SheetModel | null = null
  /** The caret position in the formula bar. */
  @tracked caret = 0
  /** The index of the active option in the function list. */
  @tracked helpIndex = 0
  /** The text for which the user closed the list with Escape. */
  @tracked helpClosed: string | null = null

  willDestroy() {
    super.willDestroy()
    this.surface.destroy()
  }

  get panelId() {
    return `${this.id}-panel`
  }

  get sheets(): readonly SheetModel[] {
    return this.args.workbook.sheets
  }

  get renameId() {
    return `${this.id}-rename`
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

  optionId = (index: number) => `${this.id}-fn-${index}`
  isHelpActive = (index: number) => index === this.helpIndex

  /** The functions that start with the name at the caret, with their signatures. */
  get help(): FunctionInfo[] {
    const text = this.barText
    if (this.helpClosed === text) return []
    const name = nameAt(text, this.caret)?.toUpperCase()
    if (!name) return []
    return this.args.workbook.engine
      .functions()
      .filter(f => f.name.startsWith(name))
      .slice(0, HELP_LIMIT)
  }

  get helpOpen() {
    return this.help.length > 0
  }

  get activeOption() {
    return this.helpOpen ? this.optionId(this.helpIndex) : undefined
  }

  /** The signature of the call at the caret. */
  get hint(): string | undefined {
    const name = callAt(this.barText, this.caret)?.toUpperCase()
    if (!name) return undefined
    const fn = this.args.workbook.engine.functions().find(f => f.name === name)
    return fn ? (fn.signature ?? `${fn.name}()`) : undefined
  }

  get barDescribedBy() {
    return this.hint ? `${this.barId} ${this.hintId}` : this.barId
  }

  signatureOf = (fn: FunctionInfo) => fn.signature ?? fn.name

  isActive = (sheet: SheetModel) => sheet.id === this.surface.sheetId
  onSelect = (sheet: SheetModel) => () => this.select(sheet)
  onRename = (sheet: SheetModel) => () => this.startRename(sheet)

  tabId = (sheet: SheetModel) => `${this.id}-tab-${sheet.id}`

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

  get cellKey() {
    const a = this.active
    return a ? `${this.surface.sheetId}\u0000${a.rowId}\u0000${a.columnId}` : ''
  }

  get barText() {
    const a = this.active
    // A draft of another cell does not show.
    if (this.draft && this.draft.key === this.cellKey) return this.draft.text
    if (!a || !this.editable) return ''
    return this.args.workbook.formulaText(this.surface.sheetId, a.rowId, a.columnId)
  }

  /** The cell notes for the grid (`@notes`): the grid draws the mark and the note box. */
  notes: GridNotes = {
    noteAt: (rowId, columnId) => this.surface.sheet.cell(rowId, columnId)?.note,
  }

  get peers(): SheetPeer[] {
    return this.surface.peers
  }

  peerPlace = (peer: SheetPeer) => {
    const c = peer.cursor
    if (!c) return ''
    const sheet = this.args.workbook.sheets.find(s => s.id === c.sheet)
    if (!sheet) return ''
    const where = c.sheet === this.surface.sheetId ? this.surface.address(c.row, c.col) : sheet.name
    return peer.editing ? this.l.t('sheet.peerEditing', { place: where }) : where
  }

  onBarInput = (event: Event) => {
    if (event.target instanceof HTMLInputElement) {
      this.draft = { key: this.cellKey, text: event.target.value }
      this.readCaret(event)
      this.helpIndex = 0
    }
  }

  readCaret = (event: Event) => {
    if (event.target instanceof HTMLInputElement) {
      this.caret = event.target.selectionStart ?? event.target.value.length
    }
  }

  /** Puts `NAME(` in place of the typed name, and the caret after it. */
  insertFunction = (fn: FunctionInfo) => {
    const text = this.barText
    const name = nameAt(text, this.caret) ?? ''
    const start = this.caret - name.length
    const next = `${text.slice(0, start)}${fn.name}(${text.slice(this.caret)}`
    const caret = start + fn.name.length + 1
    this.draft = { key: this.cellKey, text: next }
    this.caret = caret
    this.helpIndex = 0
    void renderSettled().then(() => {
      const input = document.querySelector(`#${this.id} .lt-sheet-formula`)
      if (input instanceof HTMLInputElement) input.setSelectionRange(caret, caret)
    })
  }

  onOptionDown = (fn: FunctionInfo) => (event: MouseEvent) => {
    // Keep the focus in the bar.
    event.preventDefault()
    this.insertFunction(fn)
  }

  /** The list keys: the arrows move, Enter and Tab insert, Escape closes. True when handled. */
  private helpKey(event: KeyboardEvent): boolean {
    const help = this.help
    if (help.length === 0) return false
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (step) this.helpIndex = (this.helpIndex + step + help.length) % help.length
    else if (event.key === 'Enter' || event.key === 'Tab') {
      this.insertFunction(help[this.helpIndex] ?? help[0]!)
    } else if (event.key === 'Escape') this.helpClosed = this.barText
    else return false
    event.preventDefault()
    return true
  }

  onBarKey = async (event: KeyboardEvent) => {
    if (this.helpKey(event)) return
    if (event.key === 'Escape') {
      this.draft = null
      return
    }
    if (event.key !== 'Enter') return
    event.preventDefault()
    const a = this.active
    const draft = this.draft
    if (!a || !draft || draft.key !== this.cellKey) return
    const text = draft.text
    this.draft = null
    try {
      await this.surface.input(a.rowId, a.columnId, text)
    } catch {
      // The surface keeps the message for the live region.
    }
  }

  /** The keys of the grid panel: undo and redo with `@collab`. The grid owns Ctrl+D and Ctrl+R. */
  onPanelKey = (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return
    const target = event.target
    if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) return
    const key = event.key.toLowerCase()
    // With `@collab`, Ctrl+Z and Ctrl+Y (or Ctrl+Shift+Z) go to the session, not the editor stack.
    if (!this.args.collab || (key !== 'z' && key !== 'y')) return
    event.preventDefault()
    event.stopPropagation()
    void (key === 'y' || event.shiftKey ? this.surface.redo() : this.surface.undo())
  }

  select = (sheet: SheetModel) => {
    this.renaming = null
    this.draft = null
    this.surface.select(sheet.id)
  }

  onTabKey = (event: KeyboardEvent) => {
    const sheets = this.args.workbook.sheets
    const at = sheets.findIndex(s => s.id === this.surface.sheetId)
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (step === 0) return
    event.preventDefault()
    const sheet = sheets[(at + step + sheets.length) % sheets.length]!
    this.select(sheet)
    void renderSettled().then(() => document.getElementById(this.tabId(sheet))?.focus())
  }

  startRename = (sheet: SheetModel) => {
    this.renaming = sheet
    void renderSettled().then(() => {
      const input = document.getElementById(this.renameId)
      if (input instanceof HTMLInputElement) {
        input.focus()
        input.select()
      }
    })
  }

  onRenameKey = async (event: KeyboardEvent) => {
    const sheet = this.renaming
    if (!sheet || !(event.target instanceof HTMLInputElement)) return
    if (event.key === 'Escape') this.renaming = null
    if (event.key !== 'Enter') return
    event.preventDefault()
    const name = event.target.value
    this.renaming = null
    await this.surface.rename(sheet.id, name)
  }

  addSheet = async () => {
    this.renaming = null
    await this.surface.addSheet()
  }

  <template>
    <div class='lt-sheet' id={{this.id}} role='group' aria-label={{@label}} ...attributes>
      <div class='lt-sheet-bar'>
        <span class='lt-sheet-address' id={{this.barId}}>{{this.address}}</span>
        <input
          class='lt-sheet-formula'
          role='combobox'
          aria-label={{this.l.t 'sheet.formula'}}
          aria-describedby={{this.barDescribedBy}}
          aria-autocomplete='list'
          aria-expanded={{if this.helpOpen 'true' 'false'}}
          aria-controls={{if this.helpOpen this.listId}}
          aria-activedescendant={{this.activeOption}}
          spellcheck='false'
          autocomplete='off'
          value={{this.barText}}
          disabled={{if this.editable false true}}
          {{on 'input' this.onBarInput}}
          {{on 'keydown' this.onBarKey}}
          {{on 'keyup' this.readCaret}}
          {{on 'click' this.readCaret}}
        />
      </div>
      {{#if this.helpOpen}}
        {{! lt-sheet-note: the theme places it as a popup under the bar. }}
        <ul
          class='lt-sheet-note lt-sheet-help'
          role='listbox'
          id={{this.listId}}
          aria-label={{this.l.t 'sheet.functions'}}
        >
          {{#each this.help as |fn index|}}
            <li
              class='lt-sheet-fn'
              role='option'
              id={{this.optionId index}}
              aria-selected={{if (this.isHelpActive index) 'true' 'false'}}
              {{on 'mousedown' (this.onOptionDown fn)}}
            >{{this.signatureOf fn}}</li>
          {{/each}}
        </ul>
      {{/if}}
      {{#if this.hint}}
        <div class='lt-sheet-hint' role='tooltip' id={{this.hintId}}>{{this.hint}}</div>
      {{/if}}
      <div
        class='lt-sheet-panel'
        role='tabpanel'
        id={{this.panelId}}
        aria-labelledby={{this.tabId this.surface.sheet}}
        {{on 'keydown' this.onPanelKey capture=true}}
      >
        <LatticeGrid
          @table={{this.surface.table}}
          @onColumnResize={{this.surface.columnResized}}
          @rowSizes={{this.surface.sheet.rowSizes}}
          @onRowResize={{this.surface.rowResized}}
          @label={{@label}}
          @rowHeight={{this.surface.rowHeight}}
          @editing={{@editing}}
          @stateHost={{this.surface.stateHost}}
          @notes={{this.notes}}
          data-lt-preset='sheet'
          data-lt-borders='cells'
        />
      </div>
      <div class='lt-sheet-tabs'>
        <div role='tablist' aria-label={{this.l.t 'sheet.tabs'}} {{on 'keydown' this.onTabKey}}>
          {{#each this.sheets as |sheet|}}
            <button
              type='button'
              role='tab'
              class='lt-sheet-tab'
              id={{this.tabId sheet}}
              aria-selected={{if (this.isActive sheet) 'true' 'false'}}
              aria-controls={{this.panelId}}
              tabindex={{if (this.isActive sheet) '0' '-1'}}
              {{on 'click' (this.onSelect sheet)}}
              {{on 'dblclick' (this.onRename sheet)}}
            >{{sheet.name}}</button>
          {{/each}}
        </div>
        {{#if this.renaming}}
          <input
            class='lt-sheet-rename'
            id={{this.renameId}}
            aria-label={{this.l.t 'sheet.sheetName'}}
            value={{this.renaming.name}}
            {{on 'keydown' this.onRenameKey}}
          />
        {{/if}}
        <button type='button' class='lt-sheet-add' {{on 'click' this.addSheet}}>{{this.l.t
            'sheet.addSheet'
          }}</button>
        {{#if this.peers.length}}
          <ul class='lt-sheet-peers' aria-label={{this.l.t 'sheet.otherUsers'}}>
            {{#each this.peers as |peer|}}
              <li class='lt-sheet-peer'>{{peer.name}}
                <span class='lt-sheet-peer-place'>{{this.peerPlace peer}}</span></li>
            {{/each}}
          </ul>
        {{/if}}
      </div>
      <div
        class='lt-sheet-live'
        role='status'
        aria-label={{this.l.t 'sheet.messages'}}
      >{{this.surface.message}}</div>
    </div>
  </template>
}

/**
 * The view of one workbook. Another `@workbook` gets a new view: the surface, the active cell and
 * the draft belong to one workbook.
 */
export default class LatticeSheet extends Component<LatticeSheetSignature> {
  get books() {
    return [this.args.workbook]
  }

  <template>
    {{#each this.books key='@identity' as |book|}}
      <SheetView
        @workbook={{book}}
        @label={{@label}}
        @editing={{@editing}}
        @collab={{@collab}}
        @rowHeight={{@rowHeight}}
        @localeText={{@localeText}}
        @locale={{@locale}}
        ...attributes
      />
    {{/each}}
  </template>
}
