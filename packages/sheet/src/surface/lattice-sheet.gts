// LatticeSheet: the Sheet surface (plan section 4.7, ADR 0017). It renders the active sheet of a
// `Workbook` with `LatticeGrid` in the `sheet` preset, a formula bar with function help, sheet
// tabs, notes and the marks of other users.
import Component from '@glimmer/component'
import { on } from '@ember/modifier'
import { guidFor } from '@ember/object/internals'
import { getOwner } from '@ember/owner'
import { latticeLocale } from '@ember-lattice/core'
import type { LatticeLocaleTextOverride } from '@ember-lattice/core'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridEditing, GridNotes } from '@ember-lattice/ember'
import { FormulaBar } from './formula-bar.gts'
import { FormulaEntry } from './formula-entry.ts'
import type { SheetBook } from './model.ts'
import { SheetTabs, SheetTabsState } from './sheet-tabs.gts'
import { SheetSurface } from './surface.ts'
import type { SheetCollab } from './surface.ts'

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

/** The keys that go to the session: the undo and the redo of the editor stack do not run. */
const isUndoKey = (event: KeyboardEvent) =>
  (event.ctrlKey || event.metaKey) && !event.altKey && ['z', 'y'].includes(event.key.toLowerCase())

const isField = (target: EventTarget | null) =>
  target instanceof HTMLInputElement || target instanceof HTMLSelectElement

class SheetView extends Component<LatticeSheetSignature> {
  readonly id = guidFor(this)
  readonly surface = new SheetSurface(this.args.workbook, {
    collab: this.args.collab,
    rowHeight: this.args.rowHeight ?? 28,
    locale: () => this.l,
  })
  readonly entry = new FormulaEntry(this.id, this.surface, {
    locale: () => this.l,
    editing: () => this.args.editing,
  })
  readonly tabs = new SheetTabsState(this.id, this.surface, {
    locale: () => this.l,
    onSelect: () => void this.entry.commit(),
  })

  get l() {
    return latticeLocale(getOwner(this), this.args.localeText, this.args.locale)
  }

  willDestroy() {
    super.willDestroy()
    this.surface.destroy()
  }

  /** The cell notes for the grid (`@notes`): the grid draws the mark and the note box. */
  notes: GridNotes = {
    noteAt: (rowId, columnId) => this.surface.sheet.cell(rowId, columnId)?.note,
  }

  /**
   * The keys of the grid panel: with `@collab`, Ctrl+Z and Ctrl+Y (or Ctrl+Shift+Z) go to the
   * session, not the editor stack. The grid owns Ctrl+D and Ctrl+R.
   */
  onPanelKey = (event: KeyboardEvent) => {
    this.entry.onPanelKey(event)
    if (!this.args.collab || !isUndoKey(event) || isField(event.target)) return
    event.preventDefault()
    event.stopPropagation()
    const redo = event.shiftKey || event.key.toLowerCase() === 'y'
    void (redo ? this.surface.redo() : this.surface.undo())
  }

  <template>
    <div class='lt-sheet' id={{this.id}} role='group' aria-label={{@label}} ...attributes>
      <FormulaBar @entry={{this.entry}} />
      {{! eslint-disable-next-line ember/template-no-invalid-interactive -- The keys are of the grid in the panel. }}
      <div
        class='lt-sheet-panel'
        role='tabpanel'
        id={{this.tabs.panelId}}
        aria-labelledby={{this.tabs.tabId this.surface.sheet}}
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
          @pointing={{if @editing this.entry}}
          @stopEditingWhenCellsLoseFocus={{true}}
          @stateHost={{this.surface.stateHost}}
          @notes={{this.notes}}
          data-lt-preset='sheet'
          data-lt-borders='cells'
        />
      </div>
      <SheetTabs @tabs={{this.tabs}} />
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
