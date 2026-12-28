import { ComponentHarness, createQuery, Harness, role } from '@harnessed-ts/core'
import type { EnvConfig, Query, Selector } from '@harnessed-ts/core'
import { GridHarness } from '../grid.harness.ts'
import type { CellHarness } from '../grid.harness.ts'
import {
  byLabel,
  headerNameOf,
  pageDocument,
  PREFIX,
  readText,
  sendClipboard,
  sendDoubleClick,
  sendKey,
  sendMouse,
} from '../in-page.ts'

/** The locale text of the sheet parts. Give the owner text when the app changes it. */
export interface SheetText {
  /** The name of the formula bar. Default: `Formula`. */
  formula: string
  /** The name of the sheet tab list. Default: `Sheets`. */
  tabs: string
  /** The name of the function list. Default: `Functions`. */
  functions: string
  /** The text of the add button. Default: `Add sheet`. */
  addSheet: string
  /** The name of the rename field. Default: `Sheet name`. */
  sheetName: string
  /** The name of the list of other users. Default: `Other users`. */
  otherUsers: string
  /** The name of the sheet live region. Default: `Sheet messages`. */
  messages: string
  /** The name of the button that cancels an edit. Default: `Cancel the edit`. */
  cancelEdit: string
  /** The name of the button that saves an edit. Default: `Save the edit`. */
  acceptEdit: string
  /** The name of the function button and its menu. Default: `fx: Insert a function`. */
  insertFunction: string
}

const TEXT: SheetText = {
  formula: 'Formula',
  tabs: 'Sheets',
  functions: 'Functions',
  addSheet: 'Add sheet',
  sheetName: 'Sheet name',
  otherUsers: 'Other users',
  messages: 'Sheet messages',
  cancelEdit: 'Cancel the edit',
  acceptEdit: 'Save the edit',
  insertFunction: 'fx: Insert a function',
}

/** The 0-based column index of column letters, for example 1 for `B`. */
function columnIndex(letters: string): number {
  return [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1
}

/** The column letters and the 0-based row of an A1 ref, for example `B3`. */
function parseRef(ref: string): { column: string; rowIndex: number } {
  const match = /^([A-Z]+)([1-9]\d*)$/.exec(ref.toUpperCase())
  if (match === null) throw new Error(`${PREFIX} "${ref}" is not an A1 ref.`)
  return { column: match[1]!, rowIndex: Number(match[2]) - 1 }
}

/**
 * The Lattice sheet (`LatticeSheet`). Use `SheetHarness.named(env, label)`: `label` is the
 * accessible name of its grid (`@label`). A cell is an A1 ref, as the user sees it: `B3` is the
 * cell under the header `B` in the row number 3. The sheet root is a `group` with the same name.
 * The parts outside the grid (the formula bar, the tabs, the function list, the cell editor, the
 * live region) are found by their role and accessible name. The actions that the
 * harnessed `Query` API does not have (a double click, a drag, a paste, the editor) need an
 * in-page driver (`@harnessed-ts/ember`, `@harnessed-ts/dom`).
 */
@Harness({ host: role('grid') })
export class SheetHarness extends ComponentHarness {
  #label = ''
  #text: SheetText = TEXT
  #grid!: GridHarness

  /** The sheet whose grid has this accessible name. `text` is the locale text of the parts. */
  static named<T extends SheetHarness>(
    this: new (env: EnvConfig, parentScope?: readonly Selector[]) => T,
    env: EnvConfig,
    label: string,
    text: Partial<SheetText> = {},
    parentScope: readonly Selector[] = [],
  ): T {
    const sheet = new this(env, parentScope)
    sheet._scope = [...parentScope, role('grid', { name: label })]
    const own = sheet as SheetHarness
    own.#label = label
    own.#text = { ...TEXT, ...text }
    own.#grid = GridHarness.named(env, label, parentScope)
    return sheet
  }

  /** The grid of the active sheet. */
  get grid(): GridHarness {
    return this.#grid
  }

  /** The cell at an A1 ref. It is absent when a merge covers it or its row is not rendered. */
  cell(ref: string): CellHarness {
    const { column, rowIndex } = parseRef(ref)
    return this.#grid.cell(rowIndex, column)
  }

  /** The width in CSS px of a column, by its letters (for example `B`). */
  async columnWidth(column: string): Promise<number> {
    return this.#grid.header(column).width()
  }

  /**
   * Drags the separator of a column (by its letters) until the column is `width` CSS px wide, in
   * `steps` pointer moves. With `@collab`, the other users see each step. In-page only.
   */
  async resizeColumn(column: string, width: number, steps = 1): Promise<void> {
    await this.#grid.header(column).resizeTo(width, steps)
  }

  /** The height in CSS px of a row, by its row number (1 for the first row). */
  async rowHeight(row: number): Promise<number> {
    return (await this.#rowElement(row)).offsetHeight
  }

  /** The height in CSS px of a cell: a merge is as high as its rows. */
  async cellHeight(ref: string): Promise<number> {
    return (await this.#cellElement(ref)).offsetHeight
  }

  /**
   * Drags the separator on the row header of a row (by its row number) until the row is
   * `height` CSS px high, in `steps` pointer moves. With `@collab`, the other users see each
   * step. In-page only.
   */
  async resizeRow(row: number, height: number, steps = 1): Promise<void> {
    const element = await this.#rowElement(row)
    const handle = element.querySelector<HTMLElement>('[role="separator"]')
    if (!handle) throw new Error(`${PREFIX} the row ${row} has no resize separator.`)
    const scale =
      element.offsetHeight > 0 ? element.getBoundingClientRect().height / element.offsetHeight : 1
    const dy = (height - element.offsetHeight) * scale
    const box = handle.getBoundingClientRect()
    const y = Math.round(box.top + box.height / 2)
    const init: PointerEventInit = {
      bubbles: true,
      cancelable: true,
      composed: true,
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      clientX: Math.round(box.left + box.width / 2),
    }
    handle.dispatchEvent(new PointerEvent('pointerdown', { ...init, clientY: y, buttons: 1 }))
    for (let i = 1; i <= steps; i++) {
      const clientY = y + (dy * i) / steps
      handle.dispatchEvent(new PointerEvent('pointermove', { ...init, clientY, buttons: 1 }))
    }
    handle.dispatchEvent(new PointerEvent('pointerup', { ...init, clientY: y + dy, buttons: 0 }))
    await this.self.waitFor('visible')
  }

  async #rowElement(row: number): Promise<HTMLElement> {
    const cell = await this.#cellElement(`A${row}`)
    const element = cell.closest<HTMLElement>('[role="row"]')
    if (!element) throw new Error(`${PREFIX} the row ${row} is not rendered.`)
    return element
  }

  /** The text of the cell that a reader gets: the value, without the labels of other users. */
  async text(ref: string): Promise<string> {
    return readText(await this.#cellElement(ref))
  }

  /** The computed style of the value in the cell: the cell style and the conditional formats. */
  async style(ref: string): Promise<CSSStyleDeclaration> {
    const value = (await this.#cellElement(ref)).querySelector('.lt-sheet-cell')
    if (value === null) throw new Error(`${PREFIX} the cell ${ref} shows no value.`)
    return getComputedStyle(value)
  }

  /** True when a conditional format applies to the cell (`data-cf`). It is set async. */
  async hasConditionalFormat(ref: string): Promise<boolean> {
    return (await this.#cellElement(ref)).querySelector('[data-cf]') !== null
  }

  /** Scrolls the grid to a position in CSS px, then waits until the grid renders there. */
  async scrollTo(position: { left?: number; top?: number }): Promise<void> {
    const scroller = byLabel('grid', this.#label).querySelector<HTMLElement>('.lt-scroller')
    if (scroller === null) throw new Error(`${PREFIX} the grid has no scroller.`)
    if (position.left !== undefined) scroller.scrollLeft = position.left
    if (position.top !== undefined) scroller.scrollTop = position.top
    scroller.dispatchEvent(new Event('scroll'))
    await new Promise(resolve => requestAnimationFrame(resolve))
    await this.self.waitFor('visible')
  }

  /** Clicks the cell: it becomes the active cell. */
  async select(ref: string): Promise<void> {
    await this.cell(ref).click()
  }

  // --- the formula bar ----------------------------------------------------

  /** The formula bar (`role=combobox`). */
  get formulaBar(): Query {
    return this.#part('combobox', this.#text.formula)
  }

  /** The A1 ref of the active cell, beside the formula bar (its first description). */
  async address(): Promise<string> {
    return this.#described()[0] ?? ''
  }

  /** The text in the formula bar: the A1 formula or the value of the active cell. */
  async formula(): Promise<string> {
    return this.formulaBar.inputValue()
  }

  /** Types into the formula bar. It does not commit. */
  async typeInBar(text: string): Promise<void> {
    await this.formulaBar.fill(text)
  }

  /**
   * Presses a key in the formula bar. The `keyup` comes after the render of the `keydown`, as in
   * a browser: the bar reads the caret on `keyup`.
   */
  async pressInBar(key: string): Promise<void> {
    const bar = this.#root().querySelector('[role="combobox"]')
    if (bar === null) throw new Error(`${PREFIX} the sheet has no formula bar.`)
    await this.formulaBar.focus()
    for (const type of ['keydown', 'keyup']) {
      bar.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }))
      await this.self.waitFor('visible')
    }
  }

  /** Types into the formula bar and presses Enter: the engine gets the formula. */
  async enterFormula(text: string): Promise<void> {
    await this.typeInBar(text)
    await this.pressInBar('Enter')
  }

  /** True while the function list shows (`aria-expanded=true` on the formula bar). */
  async isHelpOpen(): Promise<boolean> {
    return (await this.formulaBar.attribute('aria-expanded')) === 'true'
  }

  /** The text of each option in the function list: the function signatures. */
  async functions(): Promise<string[]> {
    if (!(await this.isHelpOpen())) return []
    return this.#functionOptions().texts()
  }

  /** The option that the formula bar points to (`aria-activedescendant`), or null. */
  async activeFunction(): Promise<string | null> {
    const id = await this.formulaBar.attribute('aria-activedescendant')
    if (!id) return null
    return pageDocument().getElementById(id)?.textContent?.trim() ?? null
  }

  /** The text of the option with `aria-selected=true` in the function list, or null. */
  async highlightedFunction(): Promise<string | null> {
    for (const option of await this.#functionOptions().all()) {
      if ((await option.attribute('aria-selected')) === 'true') return (await option.text()).trim()
    }
    return null
  }

  /** The signature of the call at the caret (the second description of the bar), or null. */
  async signatureHint(): Promise<string | null> {
    return this.#described()[1] ?? null
  }

  // --- a formula with the mouse -------------------------------------------

  /**
   * Presses and releases the mouse on a cell, as a user does. While a formula is open and a value
   * can go at the caret, it adds the ref. Else the open edit saves, and the cell is active.
   */
  async point(ref: string): Promise<void> {
    await this.pointRange(ref, ref)
  }

  /** Presses the mouse on a cell, drags to another cell and releases it. In-page only. */
  async pointRange(from: string, to: string): Promise<void> {
    const start = await this.#cellElement(from)
    const end = await this.#cellElement(to)
    sendMouse(start, 'pointerdown', 1)
    const goesOn = sendMouse(start, 'mousedown', 1)
    if (goesOn) start.focus()
    if (end !== start) sendMouse(end, 'mouseover', 1)
    sendMouse(end, 'mouseup', 0)
    if (end === start) sendMouse(end, 'click', 0)
    await this.self.waitFor('visible')
  }

  /** The color and the state of the open formula on a cell, or null when no ref has the cell. */
  async refAt(ref: string): Promise<{ color: number; pending: boolean } | null> {
    const cell = (await this.#cellElement(ref)).querySelector<HTMLElement>('[data-ref]')
    if (!cell) return null
    return { color: Number(cell.dataset['ref']), pending: cell.dataset['refPending'] === 'true' }
  }

  /** The text and the color of each ref in the open field, in order. */
  async refsInField(): Promise<Array<{ text: string; color: number }>> {
    const field = this.#editorElement() ?? this.#root().querySelector('[role="combobox"]')
    const parts = field?.parentElement?.querySelectorAll<HTMLElement>('[data-ref]') ?? []
    return [...parts].map(el => ({
      text: el.textContent ?? '',
      color: Number(el.dataset['ref']),
    }))
  }

  /** Clicks the function button, then the function in the menu. */
  async insertFunction(name: string): Promise<void> {
    await this.functionButton.click()
    await createQuery(
      this._env,
      [...this._parentScope, role('menu', { name: this.#text.insertFunction })],
      role('menuitem', { name }),
    )
      .first()
      .click()
  }

  /** The button that opens the function menu. It is absent in a sheet with no `@editing`. */
  get functionButton(): Query {
    return this.#part('button', this.#text.insertFunction)
  }

  /** The button that saves the open edit. */
  get acceptButton(): Query {
    return this.#part('button', this.#text.acceptEdit)
  }

  /** The button that discards the open edit. */
  get cancelButton(): Query {
    return this.#part('button', this.#text.cancelEdit)
  }

  // --- the sheet tabs -----------------------------------------------------

  /** The names of the sheets, in tab order. */
  async tabs(): Promise<string[]> {
    return this.#tabs().texts()
  }

  /** The name of the active sheet (`aria-selected=true`). */
  async activeTab(): Promise<string> {
    for (const tab of await this.#tabs().all()) {
      if ((await tab.attribute('aria-selected')) === 'true') return (await tab.text()).trim()
    }
    return ''
  }

  /** Clicks the tab of a sheet. */
  async switchTo(name: string): Promise<void> {
    await this.#tab(name).click()
  }

  /** Clicks the add button: a new sheet becomes active. */
  async addSheet(): Promise<void> {
    await this.#part('button', this.#text.addSheet).click()
  }

  /** A double click on the tab opens the rename field; the new name and Enter rename it. */
  async renameSheet(name: string, to: string): Promise<void> {
    const tab = [...this.#root().querySelectorAll('[role="tab"]')].find(
      el => el.textContent?.trim() === name,
    )
    if (tab === undefined) throw new Error(`${PREFIX} the sheet has no tab "${name}".`)
    sendDoubleClick(tab)
    await this.self.waitFor('visible')
    const field = this.#part('textbox', this.#text.sheetName)
    await field.fill(to)
    await field.press('Enter')
  }

  // --- the cell editor ----------------------------------------------------

  /** Moves the focus to the cell and presses a key: `Enter` or `F2` opens the editor. */
  async openEditor(ref: string, key = 'Enter'): Promise<void> {
    await this.cell(ref).focus()
    await this.cell(ref).self.press(key)
  }

  /** Opens the editor of the cell, types the text and presses Enter. */
  async edit(ref: string, text: string): Promise<void> {
    await this.openEditor(ref)
    await this.typeInEditor(text)
    await this.commitEditor()
  }

  async isEditorOpen(): Promise<boolean> {
    return this.#editorElement() !== null
  }

  /** The text in the open editor. */
  async editorValue(): Promise<string> {
    return this.#editor().value
  }

  /** The options of an editor for a list validation (a select), in order. */
  async editorOptions(): Promise<string[]> {
    const editor = this.#editor()
    return editor instanceof HTMLSelectElement
      ? [...editor.options].map(option => option.textContent?.trim() ?? '')
      : []
  }

  /** True when another user changed the cell after the user typed (`data-conflict`). */
  async isEditorConflict(): Promise<boolean> {
    return this.#editor().getAttribute('data-conflict') === 'true'
  }

  /** Types into the open editor, as a person does: the editor gets an `input` event. */
  async typeInEditor(text: string): Promise<void> {
    const editor = this.#editor()
    editor.focus()
    editor.value = text
    editor.dispatchEvent(new Event('input', { bubbles: true }))
    editor.dispatchEvent(new Event('change', { bubbles: true }))
    await this.self.waitFor('visible')
  }

  /** Presses Enter in the editor: the edit goes to the engine. */
  async commitEditor(): Promise<void> {
    await this.#pressInEditor('Enter')
  }

  /** Presses Escape in the editor: the edit closes with no change. */
  async cancelEditor(): Promise<void> {
    await this.#pressInEditor('Escape')
  }

  // --- the marks of a cell ------------------------------------------------

  /** The rows and columns that the cell spans (`aria-rowspan`, `aria-colspan`). */
  async span(ref: string): Promise<{ rows: number; cols: number }> {
    const cell = this.cell(ref).self
    return {
      rows: Number((await cell.attribute('aria-rowspan')) ?? 1),
      cols: Number((await cell.attribute('aria-colspan')) ?? 1),
    }
  }

  /** The frozen pane of the cell: its row (`data-row-pinned`) and its column (`data-pinned`). */
  async pinned(ref: string): Promise<{ row: string | null; column: string | null }> {
    const cell = await this.#cellElement(ref)
    return {
      row: cell.closest('[role="row"]')?.getAttribute('data-row-pinned') ?? null,
      column: cell.getAttribute('data-pinned'),
    }
  }

  /** True when the cell has a note (the grid note mark, `data-note`). */
  async hasNote(ref: string): Promise<boolean> {
    return (await this.cell(ref).self.attribute('data-note')) !== null
  }

  /** The text of the note box (`role=note`) of the active cell, or null. */
  async note(): Promise<string | null> {
    const note = this.#root().querySelector('[role="note"]')
    return note?.textContent?.trim() ?? null
  }

  /** True when the value breaks a validation of the cell (`aria-invalid=true` on the gridcell). */
  async isInvalid(ref: string): Promise<boolean> {
    return (await this.#cellElement(ref)).getAttribute('aria-invalid') === 'true'
  }

  /**
   * The accessible description of the cell (`aria-describedby`): the validation note and the
   * marks of other users, for example `Locked: Ann is editing this cell.` It is '' for none.
   */
  async description(ref: string): Promise<string> {
    const cell = await this.#cellElement(ref)
    const ids = (cell.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)
    return ids
      .map(id => pageDocument().getElementById(id)?.textContent?.trim() ?? '')
      .filter(Boolean)
      .join(' ')
  }

  /** Waits until the engine marks the cell value as invalid. Validation is async. */
  async waitForInvalid(ref: string, timeout = 2000): Promise<void> {
    const deadline = Date.now() + timeout
    while (!(await this.isInvalid(ref))) {
      if (Date.now() > deadline) throw new Error(`${PREFIX} ${ref} did not become invalid.`)
      await new Promise(resolve => setTimeout(resolve, 10))
    }
  }

  // --- other users --------------------------------------------------------

  /**
   * The visible marks of other users on the cell: the name of a user whose cursor is there, a
   * selection that covers it, and a lock (another user edits the cell). A screen reader gets
   * them from the cell description (`description(ref)`).
   *
   * shortcut: reads the visible label and the `data-*` marks, as the description text depends on
   * the locale; read `description(ref)` for the accessible form.
   */
  async peerAt(
    ref: string,
  ): Promise<{ cursor: string | null; selection: boolean; locked: boolean }> {
    const mark = (await this.#cellElement(ref)).querySelector('.lt-sheet-cell')
    return {
      cursor: mark?.querySelector('.lt-sheet-peer-label')?.textContent?.trim() ?? null,
      selection: mark?.hasAttribute('data-peer-selection') ?? false,
      locked: mark?.hasAttribute('data-locked') ?? false,
    }
  }

  /** The other users in the list beside the tabs: each name and place. */
  async otherUsers(): Promise<string[]> {
    const list = this.#part('list', this.#text.otherUsers)
    if ((await list.count()) === 0) return []
    return createQuery(
      this._env,
      [...this._parentScope, role('list', { name: this.#text.otherUsers })],
      role('listitem'),
    ).map(async item => (await item.text()).replace(/\s+/g, ' ').trim())
  }

  /** The text of the sheet live region: for example the message of a remote change. */
  async message(): Promise<string> {
    return (await this.#part('status', this.#text.messages).text()).trim()
  }

  // --- fill, paste, undo --------------------------------------------------

  /**
   * Fills from the keyboard, as a user does: selects `from`, extends the selection to `to` with
   * Shift and the arrow keys, then presses Ctrl+D (fill down) or, in one row, Ctrl+R (fill right).
   */
  async fill(from: string, to: string): Promise<void> {
    const a = parseRef(from)
    const b = parseRef(to)
    await this.select(from)
    const down = b.rowIndex - a.rowIndex
    const right = columnIndex(b.column) - columnIndex(a.column)
    for (let i = 0; i < Math.abs(down); i++) {
      await this.#grid.press(down > 0 ? 'ArrowDown' : 'ArrowUp', { shiftKey: true })
    }
    for (let i = 0; i < Math.abs(right); i++) {
      await this.#grid.press(right > 0 ? 'ArrowRight' : 'ArrowLeft', { shiftKey: true })
    }
    await this.#grid.press(down !== 0 ? 'd' : 'r', { ctrlKey: true })
  }

  /** Selects the cell and pastes the text (TSV) there. */
  async paste(ref: string, text: string): Promise<void> {
    await this.select(ref)
    sendClipboard('paste', text)
    await this.self.waitFor('visible')
  }

  /** Ctrl+Z on the active cell. With `@collab`, the session undoes. */
  async undo(): Promise<void> {
    await this.#grid.press('z', { ctrlKey: true })
  }

  /** Ctrl+Y on the active cell. With `@collab`, the session redoes. */
  async redo(): Promise<void> {
    await this.#grid.press('y', { ctrlKey: true })
  }

  // --- private ------------------------------------------------------------

  #part(kind: string, name: string): Query {
    return createQuery(this._env, this._parentScope, role(kind, { name }))
  }

  #tabs(): Query {
    return createQuery(
      this._env,
      [...this._parentScope, role('tablist', { name: this.#text.tabs })],
      role('tab'),
    )
  }

  #tab(name: string): Query {
    return createQuery(
      this._env,
      [...this._parentScope, role('tablist', { name: this.#text.tabs })],
      role('tab', { name }),
    )
  }

  #functionOptions(): Query {
    return createQuery(
      this._env,
      [...this._parentScope, role('listbox', { name: this.#text.functions })],
      role('option'),
    )
  }

  /** The sheet root: the `group` with the name of the grid. */
  #root(): HTMLElement {
    return byLabel('group', this.#label)
  }

  /** The texts of the elements that describe the formula bar: the address, then the hint. */
  #described(): string[] {
    const bar = this.#root().querySelector('[role="combobox"]')
    const ids = (bar?.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)
    return ids.map(id => pageDocument().getElementById(id)?.textContent?.trim() ?? '')
  }

  async #cellElement(ref: string): Promise<HTMLElement> {
    const { column, rowIndex } = parseRef(ref)
    const grid = byLabel('grid', this.#label)
    const header = [...grid.querySelectorAll<HTMLElement>('[role="columnheader"]')].find(
      el => headerNameOf(el) === column,
    )
    const id = header?.getAttribute('data-column-id')
    const headerRows = grid.querySelectorAll('[role="rowgroup"]:first-of-type [role="row"]').length
    const row = grid.querySelector(
      `.lt-body [role="row"][aria-rowindex="${rowIndex + headerRows + 1}"]`,
    )
    const cell = id ? row?.querySelector<HTMLElement>(`[data-column-id="${CSS.escape(id)}"]`) : null
    if (!cell) throw new Error(`${PREFIX} the cell ${ref} is not rendered.`)
    return cell
  }

  /** The open editor: the text box (or the select) whose name is the address of the active cell. */
  #editorElement(): HTMLInputElement | HTMLSelectElement | null {
    const address = this.#described()[0]
    if (!address) return null
    const fields = this.#root().querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      'input, select',
    )
    return [...fields].find(field => field.getAttribute('aria-label') === address) ?? null
  }

  #editor(): HTMLInputElement | HTMLSelectElement {
    const editor = this.#editorElement()
    if (editor === null) throw new Error(`${PREFIX} the sheet has no open editor.`)
    return editor
  }

  async #pressInEditor(key: string): Promise<void> {
    sendKey(this.#editor(), key)
    await this.self.waitFor('visible')
  }
}
