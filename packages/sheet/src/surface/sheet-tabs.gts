// The sheet tabs of a `LatticeSheet`: select, rename and add a sheet, and the other users.
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { renderSettled } from '@ember/renderer'
import type { TOC } from '@ember/component/template-only'
import type { LatticeLocale } from '@ember-lattice/core'
import type { SheetModel } from './model.ts'
import type { SheetPeer, SheetSurface } from './surface.ts'

const STEPS = new Map([
  ['ArrowRight', 1],
  ['ArrowLeft', -1],
])

export class SheetTabsState {
  /** The sheet in a rename, or null. */
  @tracked renaming: SheetModel | null = null
  /** The DOM ID of the sheet. */
  readonly id: string
  readonly surface: SheetSurface
  readonly locale: () => LatticeLocale
  /** Runs when a tab selects a sheet. */
  readonly #onSelect: () => void

  constructor(
    id: string,
    surface: SheetSurface,
    options: { locale: () => LatticeLocale; onSelect: () => void },
  ) {
    this.id = id
    this.surface = surface
    this.locale = options.locale
    this.#onSelect = options.onSelect
  }

  get l() {
    return this.locale()
  }

  get panelId() {
    return `${this.id}-panel`
  }

  get renameId() {
    return `${this.id}-rename`
  }

  get sheets(): readonly SheetModel[] {
    return this.surface.workbook.sheets
  }

  get peers(): SheetPeer[] {
    return this.surface.peers
  }

  tabId = (sheet: SheetModel) => `${this.id}-tab-${sheet.id}`
  isActive = (sheet: SheetModel) => sheet.id === this.surface.sheetId
  onSelect = (sheet: SheetModel) => () => this.select(sheet)
  onRename = (sheet: SheetModel) => () => this.startRename(sheet)

  /** Where another user is: a cell of this sheet, or the name of another sheet. */
  peerPlace = (peer: SheetPeer) => {
    const c = peer.cursor
    const sheet = c && this.sheets.find(s => s.id === c.sheet)
    if (!sheet) return ''
    const where = this.isActive(sheet) ? this.surface.address(c.row, c.col) : sheet.name
    return peer.editing ? this.l.t('sheet.peerEditing', { place: where }) : where
  }

  select = (sheet: SheetModel) => {
    this.renaming = null
    this.#onSelect()
    this.surface.select(sheet.id)
  }

  onTabKey = (event: KeyboardEvent) => {
    const step = STEPS.get(event.key)
    if (!step) return
    event.preventDefault()
    const sheets = this.sheets
    const at = sheets.findIndex(this.isActive)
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
}

export const SheetTabs: TOC<{ Args: { tabs: SheetTabsState } }> = <template>
  <div class='lt-sheet-tabs'>
    <div role='tablist' aria-label={{@tabs.l.t 'sheet.tabs'}} {{on 'keydown' @tabs.onTabKey}}>
      {{#each @tabs.sheets as |sheet|}}
        <button
          type='button'
          role='tab'
          class='lt-sheet-tab'
          id={{@tabs.tabId sheet}}
          aria-selected={{if (@tabs.isActive sheet) 'true' 'false'}}
          aria-controls={{@tabs.panelId}}
          tabindex={{if (@tabs.isActive sheet) '0' '-1'}}
          {{on 'click' (@tabs.onSelect sheet)}}
          {{on 'dblclick' (@tabs.onRename sheet)}}
        >{{sheet.name}}</button>
      {{/each}}
    </div>
    {{#if @tabs.renaming}}
      <input
        class='lt-sheet-rename'
        id={{@tabs.renameId}}
        aria-label={{@tabs.l.t 'sheet.sheetName'}}
        value={{@tabs.renaming.name}}
        {{on 'keydown' @tabs.onRenameKey}}
      />
    {{/if}}
    <button type='button' class='lt-sheet-add' {{on 'click' @tabs.addSheet}}>{{@tabs.l.t
        'sheet.addSheet'
      }}</button>
    {{#if @tabs.peers.length}}
      <ul class='lt-sheet-peers' aria-label={{@tabs.l.t 'sheet.otherUsers'}}>
        {{#each @tabs.peers as |peer|}}
          <li class='lt-sheet-peer'>{{peer.name}}
            <span class='lt-sheet-peer-place'>{{@tabs.peerPlace peer}}</span></li>
        {{/each}}
      </ul>
    {{/if}}
  </div>
</template>
