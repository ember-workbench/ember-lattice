// The formula bar of a `LatticeSheet`: the address, the input, the function list and the signature.
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { renderSettled } from '@ember/renderer'
import type { TOC } from '@ember/component/template-only'
import type { LatticeLocale } from '@ember-lattice/core'
import type { FunctionInfo } from '@ember-lattice/formula'
import { callAt, nameAt } from './formula-text.ts'
import type { SheetSurface } from './surface.ts'

/** The most functions that the help list shows. */
const HELP_LIMIT = 8

const STEPS = new Map([
  ['ArrowDown', 1],
  ['ArrowUp', -1],
])

export class FormulaBarState {
  /** The text while the user types, for one cell; null shows the active cell. */
  @tracked draft: { key: string; text: string } | null = null
  /** The caret position in the input. */
  @tracked caret = 0
  /** The index of the active option in the function list. */
  @tracked helpIndex = 0
  /** The text for which the user closed the list with Escape. */
  @tracked helpClosed: string | null = null
  /** The DOM ID of the sheet. */
  readonly id: string
  readonly surface: SheetSurface
  readonly locale: () => LatticeLocale

  constructor(id: string, surface: SheetSurface, locale: () => LatticeLocale) {
    this.id = id
    this.surface = surface
    this.locale = locale
  }

  get l() {
    return this.locale()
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
    const text = this.text
    if (this.helpClosed === text) return []
    const name = nameAt(text, this.caret)?.toUpperCase()
    if (!name) return []
    return this.surface.workbook.engine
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
    const name = callAt(this.text, this.caret)?.toUpperCase()
    if (!name) return undefined
    const fn = this.surface.workbook.engine.functions().find(f => f.name === name)
    return fn ? (fn.signature ?? `${fn.name}()`) : undefined
  }

  get describedBy() {
    return this.hint ? `${this.barId} ${this.hintId}` : this.barId
  }

  signatureOf = (fn: FunctionInfo) => fn.signature ?? fn.name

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

  get cellKey() {
    const a = this.active
    return a ? `${this.surface.sheetId}\u0000${a.rowId}\u0000${a.columnId}` : ''
  }

  /** The draft of the active cell. A draft of another cell does not show. */
  get cellDraft() {
    return this.draft?.key === this.cellKey ? this.draft : null
  }

  get text() {
    const draft = this.cellDraft
    if (draft) return draft.text
    const a = this.active
    if (!a || !this.editable) return ''
    return this.surface.workbook.formulaText(this.surface.sheetId, a.rowId, a.columnId)
  }

  onInput = (event: Event) => {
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
    const text = this.text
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
    const step = STEPS.get(event.key)
    if (step) this.helpIndex = (this.helpIndex + step + help.length) % help.length
    else if (['Enter', 'Tab'].includes(event.key)) {
      this.insertFunction(help[this.helpIndex] ?? help[0]!)
    } else if (event.key === 'Escape') this.helpClosed = this.text
    else return false
    event.preventDefault()
    return true
  }

  onKey = async (event: KeyboardEvent) => {
    if (this.helpKey(event)) return
    if (event.key === 'Escape') this.draft = null
    if (event.key !== 'Enter') return
    event.preventDefault()
    await this.commit()
  }

  private async commit() {
    const a = this.active
    const draft = this.cellDraft
    if (!a || !draft) return
    this.draft = null
    try {
      await this.surface.input(a.rowId, a.columnId, draft.text)
    } catch {
      // The surface keeps the message for the live region.
    }
  }
}

export const FormulaBar: TOC<{ Args: { bar: FormulaBarState } }> = <template>
  <div class='lt-sheet-bar'>
    <span class='lt-sheet-address' id={{@bar.barId}}>{{@bar.address}}</span>
    <input
      class='lt-sheet-formula'
      role='combobox'
      aria-label={{@bar.l.t 'sheet.formula'}}
      aria-describedby={{@bar.describedBy}}
      aria-autocomplete='list'
      aria-expanded={{if @bar.helpOpen 'true' 'false'}}
      aria-controls={{if @bar.helpOpen @bar.listId}}
      aria-activedescendant={{@bar.activeOption}}
      spellcheck='false'
      autocomplete='off'
      value={{@bar.text}}
      disabled={{@bar.disabled}}
      {{on 'input' @bar.onInput}}
      {{on 'keydown' @bar.onKey}}
      {{on 'keyup' @bar.readCaret}}
      {{on 'click' @bar.readCaret}}
    />
  </div>
  {{#if @bar.helpOpen}}
    {{! lt-sheet-note: the theme places it as a popup under the bar. }}
    <ul
      class='lt-sheet-note lt-sheet-help'
      role='listbox'
      id={{@bar.listId}}
      aria-label={{@bar.l.t 'sheet.functions'}}
    >
      {{#each @bar.help as |fn index|}}
        <li
          class='lt-sheet-fn'
          role='option'
          id={{@bar.optionId index}}
          aria-selected={{if (@bar.isHelpActive index) 'true' 'false'}}
          {{on 'mousedown' (@bar.onOptionDown fn)}}
        >{{@bar.signatureOf fn}}</li>
      {{/each}}
    </ul>
  {{/if}}
  {{#if @bar.hint}}
    <div class='lt-sheet-hint' role='tooltip' id={{@bar.hintId}}>{{@bar.hint}}</div>
  {{/if}}
</template>
