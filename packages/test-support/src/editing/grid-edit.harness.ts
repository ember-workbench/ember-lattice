import { createQuery, Harness, label, role } from '@harnessed-ts/core'
import type { BoundingBox, Query } from '@harnessed-ts/core'
import { LazyQuery } from '../lazy-query.ts'
import { GridHarness } from '../grid.harness.ts'
import type { Modifiers } from '../grid.harness.ts'
import {
  byLabel,
  dragFillHandle,
  headerNameOf,
  PREFIX,
  pageDocument,
  sendClipboard,
  sendKey,
} from '../in-page.ts'
import type { ClipboardResult } from '../in-page.ts'

/**
 * A Lattice grid with `@editing` (an `EditController` from `@ember-lattice/editing`). Use
 * `GridEditHarness.named(env, label)`. It has all of `GridHarness`, and the edit actions: an edit
 * of one cell, the open editor (`div.lt-editor` in the grid overlay, contract section 8), the
 * clipboard, the fill handle and the fill keys, undo and redo, and the edit announcements.
 *
 * - `editor(column)` is the editor control of a column, found by its accessible name: the label
 *   of its column header. Use it for a plain input.
 * - The `…InEditor` actions work on the element in the editor that has the focus, and
 *   `clickInEditor` on a control by its name. Use them for a composite editor (a combobox, a
 *   calendar) whose controls do not have the column name.
 *
 * The clipboard, the fill handle, the keys and the editor box need an in-page driver
 * (`@harnessed-ts/ember`, `@harnessed-ts/dom`).
 */
@Harness({ host: role('grid') })
export class GridEditHarness extends GridHarness {
  /**
   * The open editor control of a column: the control whose name is the column header label. The
   * header has the same name, so the query skips it.
   */
  editor(column: string): Query {
    const selector = label(this.#headerLabel(column))
    return new LazyQuery(this._parentScope, selector, async () => {
      const found = await createQuery(this._env, this._parentScope, selector).filter(
        async control => (await control.attribute('role')) !== 'columnheader',
      )
      return found[0]
    })
  }

  /** Moves the focus to the cell and presses a key: `Enter` or `F2` opens the editor. */
  async openEditor(rowIndex: number, column: string, key = 'Enter'): Promise<void> {
    const cell = this.cell(rowIndex, column)
    await cell.focus()
    await cell.self.press(key)
  }

  /** Opens the editor of the cell, types the value and presses Enter. */
  async edit(rowIndex: number, column: string, value: string): Promise<void> {
    await this.openEditor(rowIndex, column)
    await this.editor(column).fill(value)
    await this.editor(column).press('Enter')
  }

  /** True while the editor of one cell is open (`.lt-editor` in the grid overlay). */
  async isEditorOpen(): Promise<boolean> {
    return this.#editorBox() !== null
  }

  /** The edit mode of the open editor: `cell` (over the cell) or `popup` (under the cell). Null when closed. */
  async editorMode(): Promise<'cell' | 'popup' | null> {
    const mode = this.#editorBox()?.getAttribute('data-lt-edit-mode')
    return mode === 'cell' || mode === 'popup' ? mode : null
  }

  /** The state of the edit machine (`data-lt-edit-state`), or null when no cell is in edit. */
  async editorState(): Promise<string | null> {
    return this.#editorBox()?.getAttribute('data-lt-edit-state') ?? null
  }

  /** The text of each validation error of the open editor (`.lt-editor-error`). */
  async editorErrors(): Promise<string[]> {
    const errors = this.#editorBox()?.querySelectorAll('.lt-editor-error') ?? []
    return [...errors].map(error => error.textContent?.trim() ?? '')
  }

  /** The box of the open editor, in the viewport. */
  async editorBounds(): Promise<BoundingBox> {
    const box = this.#openEditor().getBoundingClientRect()
    return { x: box.x, y: box.y, width: box.width, height: box.height }
  }

  /** True when the cell of the open editor is out of the view (the editor is clipped). */
  async isEditorOffscreen(): Promise<boolean> {
    return this.#openEditor().hasAttribute('data-lt-offscreen')
  }

  /** True when the cell has the focus. */
  async isFocused(rowIndex: number, column: string): Promise<boolean> {
    return pageDocument().activeElement === this.#cellElement(rowIndex, column)
  }

  /** The rendered cells in a range (`aria-selected=true`), as `row:column`, in DOM order. */
  async rangeCells(): Promise<string[]> {
    const headerRows = this.#headerRows()
    return [
      ...this.#grid().querySelectorAll('.lt-body [role="gridcell"][aria-selected="true"]'),
    ].map(
      cell =>
        `${Number(cell.closest('[role="row"]')?.getAttribute('aria-rowindex')) - headerRows - 1}:${cell.getAttribute('data-column-id')}`,
    )
  }

  /** The computed style of a cell, for the range colors of the theme. */
  async cellStyle(rowIndex: number, column: string): Promise<CSSStyleDeclaration> {
    return getComputedStyle(this.#cellElement(rowIndex, column))
  }

  /** A mouse press on a cell, with modifiers: Shift extends the range, Ctrl adds a range. */
  async mouseDown(rowIndex: number, column: string, modifiers: Modifiers = {}): Promise<void> {
    this.#cellElement(rowIndex, column).dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, ...modifiers }),
    )
    await this.self.waitFor('visible')
  }

  /**
   * A mouse drag over the cells: a press on the first cell, a move over the last cell and a
   * release. A script event does not move the page selection, so the drag sets it as a real
   * mouse drag does. A press on a cell with `user-select: none` starts no page selection. A press
   * on another cell selects the page text from the first cell to the last cell. Then
   * `pageSelectionText` gives the page text that the drag selects. In-page only.
   */
  async dragRange(
    fromRow: number,
    fromColumn: string,
    toRow: number,
    toColumn: string,
  ): Promise<void> {
    const start = this.#cellElement(fromRow, fromColumn)
    const end = this.#cellElement(toRow, toColumn)
    const init = { bubbles: true, cancelable: true, button: 0 }
    start.dispatchEvent(new MouseEvent('mousedown', init))
    end.dispatchEvent(new MouseEvent('mouseover', init))
    const selection = pageDocument().getSelection()
    if (getComputedStyle(start).userSelect === 'none') selection?.removeAllRanges()
    else selection?.setBaseAndExtent(start, 0, end, end.childNodes.length)
    end.dispatchEvent(new MouseEvent('mouseup', init))
    await this.self.waitFor('visible')
  }

  /** The text of the page selection (`getSelection().toString()`). In-page only. */
  async pageSelectionText(): Promise<string> {
    return pageDocument().getSelection()?.toString() ?? ''
  }

  /** The computed style of the control in the open editor that has the focus. */
  async editorControlStyle(): Promise<CSSStyleDeclaration> {
    return getComputedStyle(this.#focusInEditor())
  }

  /** True when the grid holds the row while it is out of the view: its editor is open (`data-held`). */
  async isRowHeld(rowIndex: number): Promise<boolean> {
    const row = this.#grid().querySelector(
      `.lt-body [role="row"][aria-rowindex="${rowIndex + this.#headerRows() + 1}"]`,
    )
    return row?.hasAttribute('data-held') ?? false
  }

  /**
   * True when the focus is in the open editor. With a column: when the editor control of that
   * column (named by its header label) has the focus.
   */
  async isEditorFocused(column?: string): Promise<boolean> {
    const active = pageDocument().activeElement
    if (column !== undefined)
      return active?.getAttribute('aria-label') === this.#headerLabel(column)
    return this.#editorBox()?.contains(active) ?? false
  }

  /** The text of the open editor, with the spaces collapsed: for example the chips of a tag input. */
  async editorText(): Promise<string> {
    return (this.#openEditor().textContent ?? '').replace(/\s+/g, ' ').trim()
  }

  /**
   * The control in the editor with the focus: its accessible name (`aria-label`, else its text)
   * and its checked state (a radio or a checkbox). `null` when the focus is not in the editor.
   */
  async focusedEditorControl(): Promise<{ name: string; checked: boolean } | null> {
    const active = pageDocument().activeElement
    if (!(active instanceof HTMLElement) || !this.#editorBox()?.contains(active)) return null
    return {
      name: active.getAttribute('aria-label') ?? (active.textContent ?? '').trim(),
      checked: active instanceof HTMLInputElement ? active.checked : false,
    }
  }

  /** The text of each `option` in the open editor, trimmed: the choices of a select editor. */
  async editorOptions(): Promise<string[]> {
    return [...this.#openEditor().querySelectorAll('option')].map(
      option => option.textContent?.trim() ?? '',
    )
  }

  /** True when the open editor is inside a grid. The contract puts it beside the grid (section 8). */
  async isEditorInGrid(): Promise<boolean> {
    return this.#openEditor().closest('[role="grid"], [role="treegrid"]') !== null
  }

  /** True when the focused editor control shows its list (`aria-expanded=true`, a combobox). */
  async isEditorListOpen(): Promise<boolean> {
    return this.#focusInEditor().getAttribute('aria-expanded') === 'true'
  }

  /** Presses a key on the element in the editor that has the focus. */
  async pressInEditor(key: string, modifiers: Modifiers = {}): Promise<void> {
    sendKey(this.#focusInEditor(), key, modifiers)
    await this.self.waitFor('visible')
  }

  /**
   * Types the text into the input in the editor that has the focus: an `input` event with the
   * `insertText` input type, as a key press gives, then `change`.
   */
  async typeInEditor(text: string): Promise<void> {
    const target = this.#focusInEditor()
    if (!(target instanceof HTMLInputElement)) {
      throw new Error(`${PREFIX} no input in the cell editor has the focus.`)
    }
    target.value = text
    target.dispatchEvent(
      new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }),
    )
    target.dispatchEvent(new Event('change', { bubbles: true }))
    await this.self.waitFor('visible')
  }

  /**
   * Focuses and clicks the one button, option or input in the editor whose accessible name
   * (`aria-label`, else the text of its `<label>`, else its text) matches: for example a
   * calendar day, a list item or a star.
   */
  async clickInEditor(name: string | RegExp): Promise<void> {
    const controls = this.#editorBox()?.querySelectorAll<HTMLElement>(
      'button, input, [role="option"]',
    )
    const found = [...(controls ?? [])].filter(control => {
      const text =
        control.getAttribute('aria-label') ??
        (control instanceof HTMLInputElement
          ? control.labels?.[0]?.textContent?.trim()
          : undefined) ??
        control.textContent?.trim() ??
        ''
      return name instanceof RegExp ? name.test(text) : text === name
    })
    if (found.length !== 1) {
      throw new Error(`${PREFIX} expected 1 control named ${String(name)}, found ${found.length}.`)
    }
    found[0]!.focus()
    found[0]!.click()
    await this.self.waitFor('visible')
  }

  /** The text of the edit announcement in the grid live region. */
  async editMessage(): Promise<string> {
    return this.#live('edit')
  }

  /** The text of the grid message in the live region: for example a refused paste. */
  async liveMessage(): Promise<string> {
    return this.#live('message')
  }

  /** A copy of the range of the active cell, as Ctrl+C does. */
  async copy(): Promise<ClipboardResult> {
    return this.#clipboard('copy')
  }

  /** A cut of the range of the active cell, as Ctrl+X does. */
  async cut(): Promise<ClipboardResult> {
    return this.#clipboard('cut')
  }

  /**
   * A paste of the text (TSV), as Ctrl+V does. With a cell, a click first makes it the active
   * cell and the range. With no cell, the paste goes to the element with the focus.
   */
  async paste(text: string, at?: { rowIndex: number; column: string }): Promise<ClipboardResult> {
    if (at) await this.cell(at.rowIndex, at.column).click()
    return this.#clipboard('paste', text)
  }

  /** Drags the fill handle of the range to the cell, and drops it there. */
  async dragFill(rowIndex: number, column: string): Promise<void> {
    dragFillHandle(this.#grid(), await this.cell(rowIndex, column).self.boundingBox())
    await this.self.waitFor('visible')
  }

  /**
   * The fill handle: the cell that shows it, and whether a reader skips it (`aria-hidden`).
   * Null when the grid shows none. More than one handle is an error.
   */
  async fillHandle(): Promise<{ rowIndex: number; column: string; hidden: boolean } | null> {
    const handles = this.#grid().querySelectorAll('.lt-fill-handle')
    if (handles.length > 1)
      throw new Error(`${PREFIX} the grid shows ${handles.length} fill handles.`)
    const handle = handles[0]
    const cell = handle?.closest('[data-column-id]')
    if (!handle || !cell) return null
    const row = Number(cell.closest('[role="row"]')?.getAttribute('aria-rowindex'))
    return {
      rowIndex: row - this.#headerRows() - 1,
      column: cell.getAttribute('data-column-id') ?? '',
      hidden: handle.getAttribute('aria-hidden') === 'true',
    }
  }

  /** Shift and an arrow key on the active cell: the range grows. */
  async extend(key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'): Promise<void> {
    await this.press(key, { shiftKey: true })
  }

  /** Ctrl+D on the active cell: the top row of the range fills the rows under it. */
  async fillDown(modifiers: Modifiers = { ctrlKey: true }): Promise<void> {
    await this.press('d', modifiers)
  }

  /** Ctrl+R on the active cell: the first column of the range fills the columns after it. */
  async fillRight(modifiers: Modifiers = { ctrlKey: true }): Promise<void> {
    await this.press('r', modifiers)
  }

  /** Ctrl+Z on the active cell. */
  async undo(): Promise<void> {
    await this.press('z', { ctrlKey: true })
  }

  /** Ctrl+Y on the active cell, or Ctrl+Shift+Z with `{ shift: true }`. */
  async redo(options: { shift?: boolean } = {}): Promise<void> {
    if (options.shift) await this.press('z', { ctrlKey: true, shiftKey: true })
    else await this.press('y', { ctrlKey: true })
  }

  async #clipboard(type: 'copy' | 'cut' | 'paste', text?: string): Promise<ClipboardResult> {
    const result = sendClipboard(type, text)
    await this.self.waitFor('visible')
    return result
  }

  #live(part: string): string {
    const root = this.#grid().closest('.lt-grid-root')
    return root?.querySelector(`.lt-live [data-live="${part}"]`)?.textContent?.trim() ?? ''
  }

  #headerRows(): number {
    return this.#grid().querySelectorAll('[role="rowgroup"]:first-of-type [role="row"]').length
  }

  /** The rendered body cell at a 0-based data row; `column` is a column ID or a header label. */
  #cellElement(rowIndex: number, column: string): HTMLElement {
    const headers = [...this.#grid().querySelectorAll('[role="columnheader"]')]
    const id =
      headers
        .find(el => el.getAttribute('data-column-id') === column)
        ?.getAttribute('data-column-id') ??
      headers.find(el => headerNameOf(el) === column)?.getAttribute('data-column-id')
    const row = this.#grid().querySelector(
      `.lt-body [role="row"][aria-rowindex="${rowIndex + this.#headerRows() + 1}"]`,
    )
    const cell = id
      ? row?.querySelector<HTMLElement>(`:scope > [data-column-id="${CSS.escape(id)}"]`)
      : null
    if (!cell) throw new Error(`${PREFIX} the cell ${rowIndex} ${column} is not rendered.`)
    return cell
  }

  #name(): string {
    const host = this._scope.findLast(selector => selector.type === 'role')
    const name = host?.type === 'role' ? host.options?.name : undefined
    if (name === undefined || name instanceof RegExp)
      throw new Error(`${PREFIX} use GridEditHarness.named().`)
    return name
  }

  /** The grid, or the treegrid of a grid with groups or tree rows. */
  #grid(): HTMLElement {
    const name = this.#name()
    const tree = [...pageDocument().querySelectorAll('[role="treegrid"]')].some(
      el => el.getAttribute('aria-label') === name,
    )
    return byLabel(tree ? 'treegrid' : 'grid', name)
  }

  /** The label text of a column header, from its `data-column-id` or its label. */
  #headerLabel(column: string): string {
    const headers = [...this.#grid().querySelectorAll('[role="columnheader"]')]
    const header =
      headers.find(el => el.getAttribute('data-column-id') === column) ??
      headers.find(el => headerNameOf(el) === column)
    if (header === undefined) throw new Error(`${PREFIX} the grid has no column "${column}".`)
    return headerNameOf(header)
  }

  #editorBox(): HTMLElement | null {
    return (
      this.#grid()
        .closest('.lt-grid-root')
        ?.querySelector<HTMLElement>(':scope > .lt-overlay > .lt-editor') ?? null
    )
  }

  /** The element in the open editor that has the focus. */
  #focusInEditor(): Element {
    const target = pageDocument().activeElement
    if (!target || !this.#editorBox()?.contains(target)) {
      throw new Error(`${PREFIX} the focus is not in the cell editor.`)
    }
    return target
  }

  /**
   * shortcut: the editor box (`.lt-editor`) has no role or name, so it is found by its class in
   * the grid overlay; find it by role when the grid gives it one.
   */
  #openEditor(): HTMLElement {
    const box = this.#editorBox()
    if (box === null) throw new Error(`${PREFIX} the grid has no open editor.`)
    return box
  }
}
