import {
  ByRole,
  ChildHarness,
  ComponentHarness,
  createQuery,
  Harness,
  nth,
  role,
  timeoutFor,
} from '@harnessed-ts/core'
import type { BoundingBox, EnvConfig, Query, Selector, WaitOptions } from '@harnessed-ts/core'
import { LazyQuery } from './lazy-query.ts'
import { headerNameOf, sendKey } from './in-page.ts'

/** The modifier keys for `GridHarness.press`, with the names of `KeyboardEventInit`. */
export type Modifiers = Pick<KeyboardEventInit, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>

export type SortDirection = 'ascending' | 'descending' | 'none'

export interface CellPosition {
  /** The 0-based data row. */
  rowIndex: number
  /** The `data-column-id` of the cell. */
  column: string
}

interface LocatedCell {
  row: Query
  cell: Query
  rowAria: number
  columnId: string
}

const PREFIX = '@ember-lattice/test-support:'

/** The roles of a body cell: a data cell, or a row header (the row number column). */
const CELL_ROLES = ['gridcell', 'rowheader'] as const

/** A grid with server groups is a `treegrid` (contract section 7). */
export type GridRole = 'grid' | 'treegrid'
const GRID_ROLES: readonly GridRole[] = ['grid', 'treegrid']

/**
 * The grid element, for the actions that the harnessed `Query` API does not have: scroll,
 * pointer drag, a key with modifiers, double click. These work only with an in-page driver
 * (`@harnessed-ts/ember`, `@harnessed-ts/dom`).
 */
function gridElement(scope: readonly Selector[]): HTMLElement {
  if (globalThis.document === undefined) {
    throw new Error(`${PREFIX} this action needs an in-page driver (ember or dom).`)
  }
  const host = scope.findLast(
    selector => selector.type === 'role' && GRID_ROLES.includes(selector.role as GridRole),
  )
  const name = host?.type === 'role' ? host.options?.name : undefined
  const kind = host?.type === 'role' ? host.role : 'grid'
  // shortcut: finds the grid in the whole document, not in the parent scope; scope it if pages show two grids with one name.
  const grids = [...document.querySelectorAll<HTMLElement>(`[role="${kind}"]`)].filter(grid => {
    const label = grid.getAttribute('aria-label') ?? ''
    if (name === undefined) return true
    return name instanceof RegExp ? name.test(label) : label === name
  })
  if (grids.length !== 1) {
    throw new Error(`${PREFIX} expected 1 grid named "${String(name)}", found ${grids.length}.`)
  }
  return grids[0]!
}

/** The grid root (`.lt-grid-root`): the grid, its side bar, live region and overlay. */
function gridRoot(scope: readonly Selector[]): HTMLElement {
  const root = gridElement(scope).closest<HTMLElement>('.lt-grid-root')
  if (root === null) throw new Error(`${PREFIX} the grid has no .lt-grid-root.`)
  return root
}

/** The trimmed text of the first part that matches, or `null`. */
function partText(parent: Element, selector: string): string | null {
  const part = parent.querySelector(selector)
  return part === null ? null : (part.textContent ?? '').replace(/\s+/g, ' ').trim()
}

function columnSelector(kind: string, columnId: string): string {
  return `[role="${kind}"][data-column-id="${CSS.escape(columnId)}"]`
}

/** The one match, or `undefined`. More than one match is an error, as in harnessed. */
async function only(
  list: Query,
  match: (query: Query) => Promise<boolean>,
  what: string,
): Promise<Query | undefined> {
  const found = await list.filter(match)
  if (found.length > 1) throw new Error(`${PREFIX} ${found.length} matches for ${what}.`)
  return found[0]
}

/** The name of a header: its `aria-label` (the label, without the slot controls), else its text. */
async function headerName(header: Query): Promise<string> {
  return (await header.attribute('aria-label')) ?? (await header.text())
}

/**
 * A column header. From `GridHarness.headers()` it is a list (`count`, `nth`, `map`); from
 * `GridHarness.header(name)` it is the one header with that label.
 */
@Harness({ host: role('columnheader') })
export class HeaderCellHarness extends ComponentHarness {
  readonly #located: Query | undefined

  constructor(
    env: EnvConfig,
    parentScope: readonly Selector[] = [],
    locate?: () => Promise<Query | undefined>,
  ) {
    super(env, parentScope)
    this.#located =
      locate === undefined
        ? undefined
        : new LazyQuery(this._parentScope, this._hostSelector, locate)
  }

  override get self(): Query {
    return this.#located ?? super.self
  }

  async text(): Promise<string> {
    return this.self.text()
  }

  async sort(): Promise<SortDirection> {
    return ((await this.self.attribute('aria-sort')) ?? 'none') as SortDirection
  }

  /** True when the header is the tab stop (`tabindex=0`), for example after Ctrl+Home. */
  async isActive(): Promise<boolean> {
    return (await this.self.attribute('tabindex')) === '0'
  }

  /** True when the header element has the focus. In-page only. */
  async isFocused(): Promise<boolean> {
    return document.activeElement === (await this.#element())
  }

  /** The accessible name of the header (`aria-label`), or `null`. */
  async name(): Promise<string | null> {
    return this.self.attribute('aria-label')
  }

  /** The raw `aria-sort` of the header, or `null` when the header has none (not sortable). */
  async ariaSort(): Promise<string | null> {
    return this.self.attribute('aria-sort')
  }

  /** The number of columns that the header spans (`aria-colspan`, 1 when not set). */
  async colSpan(): Promise<number> {
    return Number((await this.self.attribute('aria-colspan')) ?? '1')
  }

  /** True when the header has a resize handle (`role=separator`). */
  async hasResizeHandle(): Promise<boolean> {
    return (await this.#element()).querySelector('[role="separator"]') !== null
  }

  /** The text of the label part (`.lt-header-label`): the label, or the `headerLabel` block. */
  async labelText(): Promise<string> {
    return partText(await this.#element(), '.lt-header-label') ?? ''
  }

  /** The text of the slot part (`.lt-header-slot`, the `headerEnd` block), or `null`. */
  async slotText(): Promise<string | null> {
    return partText(await this.#element(), '.lt-header-slot')
  }

  /** Clicks the header. With modifiers (Shift adds a sort) it sends a `click` event. */
  async toggleSort(modifiers?: Modifiers): Promise<void> {
    if (modifiers === undefined) {
      await this.self.click()
      return
    }
    const id = (await this.self.attribute('data-column-id')) ?? ''
    const header = gridElement(this._scope).querySelector(columnSelector('columnheader', id))
    if (header === null) throw new Error(`${PREFIX} the header "${id}" is not rendered.`)
    header.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, ...modifiers }),
    )
    await this.self.waitFor('visible')
  }

  /** Presses a key on the header with the driver's own key press: Enter toggles the sort. */
  async press(key: string): Promise<void> {
    await this.self.press(key)
  }

  /** The `aria-colindex` of the header. */
  async colIndex(): Promise<number> {
    return Number(await this.self.attribute('aria-colindex'))
  }

  /** The `aria-label` of the resize separator of the header. */
  async resizeLabel(): Promise<string | null> {
    return (await this.#handle()).getAttribute('aria-label')
  }

  /** The `aria-valuenow` of the resize separator: the column width in px. */
  async resizeValue(): Promise<number> {
    return Number((await this.#handle()).getAttribute('aria-valuenow'))
  }

  /** Focuses the resize separator and presses a key on it: ArrowLeft or ArrowRight resize. */
  async resizeWithKey(key: string): Promise<void> {
    const handle = await this.#handle()
    handle.focus()
    sendKey(handle, key)
    await this.self.waitFor('visible')
  }

  async #element(): Promise<HTMLElement> {
    const id = (await this.self.attribute('data-column-id')) ?? ''
    const header = gridElement(this._scope).querySelector<HTMLElement>(
      columnSelector('columnheader', id),
    )
    if (header === null) throw new Error(`${PREFIX} the header "${id}" is not rendered.`)
    return header
  }

  async #handle(): Promise<HTMLElement> {
    const id = (await this.self.attribute('data-column-id')) ?? ''
    const handle = gridElement(this._scope).querySelector<HTMLElement>(
      `${columnSelector('columnheader', id)} [role="separator"]`,
    )
    if (handle === null) throw new Error(`${PREFIX} the header "${id}" has no resize handle.`)
    return handle
  }

  /** The `inline-size` in px from the inline style. It is not scaled by the test container. */
  async width(): Promise<number> {
    const style = (await this.self.attribute('style')) ?? ''
    return Number.parseFloat(/(?:^|;)\s*inline-size:\s*([\d.]+)px/.exec(style)?.[1] ?? 'NaN')
  }

  async isPinned(): Promise<'start' | 'end' | null> {
    return (await this.self.attribute('data-pinned')) as 'start' | 'end' | null
  }

  /** Drags the resize handle by `dx` CSS px: pointerdown, pointermove, pointerup. */
  async resizeBy(dx: number): Promise<void> {
    await this.#dragHandle(dx, 1)
  }

  /**
   * Drags the resize handle until the column is `width` CSS px wide, in `steps` pointer moves (a
   * live drag). It reads the scale of the page and the text direction. In-page only.
   */
  async resizeTo(width: number, steps = 1): Promise<void> {
    const header = await this.#element()
    const scale =
      header.offsetWidth > 0 ? header.getBoundingClientRect().width / header.offsetWidth : 1
    const direction = getComputedStyle(header).direction === 'rtl' ? -1 : 1
    await this.#dragHandle(direction * (width - (await this.width())) * scale, steps)
  }

  async #dragHandle(dx: number, steps: number): Promise<void> {
    const handle = await this.#handle()
    const box = handle.getBoundingClientRect()
    const x = Math.round(box.left + box.width / 2)
    const init: PointerEventInit = {
      bubbles: true,
      cancelable: true,
      composed: true,
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      clientY: Math.round(box.top + box.height / 2),
    }
    handle.dispatchEvent(new PointerEvent('pointerdown', { ...init, clientX: x, buttons: 1 }))
    for (let i = 1; i <= steps; i++) {
      const clientX = x + (dx * i) / steps
      handle.dispatchEvent(new PointerEvent('pointermove', { ...init, clientX, buttons: 1 }))
    }
    handle.dispatchEvent(new PointerEvent('pointerup', { ...init, clientX: x + dx, buttons: 0 }))
    await this.self.waitFor('visible')
  }

  /**
   * Drags the header with the pointer to the center of the header of another column (a
   * `data-column-id` or a header name), then sends the click that the browser sends after the
   * press. A drag moves the column and does not sort. In-page only.
   */
  async dragTo(column: string): Promise<void> {
    const header = await this.#element()
    const end = [...gridElement(this._scope).querySelectorAll('[role="columnheader"]')]
      .find(
        other => other.getAttribute('data-column-id') === column || headerNameOf(other) === column,
      )
      ?.getBoundingClientRect()
    if (end === undefined) throw new Error(`${PREFIX} the header "${column}" is not rendered.`)
    await this.#drag(header, end.left + end.width / 2, end.top + end.height / 2)
  }

  /**
   * Presses the header with the pointer, moves it by `dx` px and releases it, then sends the
   * click that the browser sends. A move below the drag threshold is a click: it sorts.
   */
  async dragBy(dx: number): Promise<void> {
    const header = await this.#element()
    const start = header.getBoundingClientRect()
    await this.#drag(header, start.left + 4 + dx, start.top + start.height / 2)
  }

  async #drag(header: HTMLElement, clientX: number, clientY: number): Promise<void> {
    const start = header.getBoundingClientRect()
    const init = { bubbles: true, cancelable: true, composed: true, pointerId: 1, button: 0 }
    const at = { clientX, clientY }
    header.dispatchEvent(
      new PointerEvent('pointerdown', {
        ...init,
        clientX: start.left + 4,
        clientY: start.top + start.height / 2,
      }),
    )
    document.dispatchEvent(new PointerEvent('pointermove', { ...init, ...at }))
    document.dispatchEvent(new PointerEvent('pointerup', { ...init, ...at }))
    header.dispatchEvent(new MouseEvent('click', { ...init, detail: 1 }))
    await new Promise(resolve => requestAnimationFrame(resolve))
    await this.self.waitFor('visible')
  }
}

/** One body cell. Get it from `GridHarness.cell()`. It finds its cell again on each call. */
@Harness({ host: role('gridcell') })
export class CellHarness extends ComponentHarness {
  readonly #locate: () => Promise<LocatedCell | undefined>
  readonly #cell: Query
  readonly #row: Query

  constructor(
    env: EnvConfig,
    parentScope: readonly Selector[],
    locate: () => Promise<LocatedCell | undefined>,
  ) {
    super(env, parentScope)
    this.#locate = locate
    this.#cell = new LazyQuery(
      this._parentScope,
      this._hostSelector,
      async () => (await locate())?.cell,
    )
    this.#row = new LazyQuery(this._parentScope, role('row'), async () => (await locate())?.row)
  }

  override get self(): Query {
    return this.#cell
  }

  async text(): Promise<string> {
    return this.self.text()
  }

  async focus(): Promise<void> {
    await this.self.focus()
  }

  /** True when the cell is the tab stop (`tabindex=0`). */
  async isActive(): Promise<boolean> {
    return (await this.self.attribute('tabindex')) === '0'
  }

  /** True when the cell element has the focus. In-page only. */
  async isFocused(): Promise<boolean> {
    return document.activeElement === (await this.#element())
  }

  /** The role of the cell: `gridcell`, or `rowheader` for a row number cell. */
  async role(): Promise<string | null> {
    return this.self.attribute('role')
  }

  /** The number of rows that the cell spans (`aria-rowspan`, 1 when not set). */
  async rowSpan(): Promise<number> {
    return Number((await this.self.attribute('aria-rowspan')) ?? '1')
  }

  /** The number of columns that the cell spans (`aria-colspan`, 1 when not set). */
  async colSpan(): Promise<number> {
    return Number((await this.self.attribute('aria-colspan')) ?? '1')
  }

  /** The size of the cell in CSS px (`offsetWidth`, `offsetHeight`), not scaled by a transform. */
  async size(): Promise<{ width: number; height: number }> {
    const element = (await this.#element()) as HTMLElement
    return { width: element.offsetWidth, height: element.offsetHeight }
  }

  /** The box of the cell in the viewport. It is scaled by a transform on the page. */
  async bounds(): Promise<BoundingBox> {
    return this.self.boundingBox()
  }

  /** True when the cell is a skeleton cell of a row that loads (`data-loading`). */
  async isLoading(): Promise<boolean> {
    return (await this.self.attribute('data-loading')) !== null
  }

  /**
   * Sends one DOM event to the cell, for example `contextmenu` or a touch `pointerdown`. A
   * `pointer*` type sends a `PointerEvent`, other types a `MouseEvent`. It does not focus the cell.
   */
  async dispatch(type: string, init: PointerEventInit = {}): Promise<void> {
    const options = { bubbles: true, cancelable: true, composed: true, ...init }
    const element = await this.#element()
    element.dispatchEvent(
      type.startsWith('pointer') ? new PointerEvent(type, options) : new MouseEvent(type, options),
    )
    await this.self.waitFor('visible')
  }

  /** The `aria-valuenow` of a progress bar, meter or slider in the cell, or `null`. */
  async valueNow(): Promise<number | null> {
    const bar = (await this.#element()).querySelector(
      '[role="progressbar"], [role="meter"], [role="slider"]',
    )
    const value = bar?.getAttribute('aria-valuenow')
    return value == null ? null : Number(value)
  }

  /** Clicks the first element in the cell content (for example a star of a rating renderer). */
  async clickContent(): Promise<void> {
    const cell = await this.#element()
    const content =
      cell.querySelector<HTMLElement>('input, svg, label') ?? cell.querySelector<HTMLElement>('*')
    if (content === null) throw new Error(`${PREFIX} the cell has no content element.`)
    const init = { bubbles: true, cancelable: true, composed: true, button: 0 }
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      content.dispatchEvent(
        type.startsWith('pointer') ? new PointerEvent(type, init) : new MouseEvent(type, init),
      )
    }
    content.dispatchEvent(new MouseEvent('click', { ...init, detail: 1 }))
    await this.self.waitFor('visible')
  }

  /** The tag names of the elements in the cell, in DOM order: for example `strong` from a block. */
  async contentTags(): Promise<string[]> {
    return [...(await this.#element()).querySelectorAll('*')].map(el => el.localName)
  }

  /** The pinned side of the cell (`data-pinned`), or null. */
  async isPinned(): Promise<'start' | 'end' | null> {
    return (await this.self.attribute('data-pinned')) as 'start' | 'end' | null
  }

  /** True when the row of the cell has `aria-selected=true`. */
  async isSelected(): Promise<boolean> {
    return (await this.#row.attribute('aria-selected')) === 'true'
  }

  /** True when the cell is in a cell range (`aria-selected=true` on the cell, M6). */
  async isInRange(): Promise<boolean> {
    return (await this.self.attribute('aria-selected')) === 'true'
  }

  /** True when the cell has a staged value of a batch edit (`data-dirty`, M6). */
  async isDirty(): Promise<boolean> {
    return (await this.self.attribute('data-dirty')) !== null
  }

  /** The find mark of the cell (`data-find-match`, contract section 9), or null. */
  async findMatch(): Promise<'current' | 'match' | null> {
    const value = await this.self.attribute('data-find-match')
    return value === 'current' || value === 'match' ? value : null
  }

  /** The `aria-level` of the row of the cell, in a treegrid (contract section 7). */
  async level(): Promise<number> {
    return Number(await this.#row.attribute('aria-level'))
  }

  /** True when the row of the cell has `aria-expanded=true`: an open group or tree row. */
  async isExpanded(): Promise<boolean> {
    return (await this.#row.attribute('aria-expanded')) === 'true'
  }

  /** The `aria-expanded` of the toggle button in the cell (a detail toggle), or null with no toggle. */
  async isToggleExpanded(): Promise<boolean | null> {
    const button = (await this.#element()).querySelector('button')
    return button === null ? null : button.getAttribute('aria-expanded') === 'true'
  }

  /** The computed value of a CSS property of the cell, for example `text-wrap-mode`. In-page only. */
  async style(property: string): Promise<string> {
    return getComputedStyle(await this.#element()).getPropertyValue(property)
  }

  /** True when the cell has a note (`data-note`, contract section 11). */
  async hasNote(): Promise<boolean> {
    return (await this.self.attribute('data-note')) !== null
  }

  /** True when the cell has `aria-invalid=true`. */
  async isInvalid(): Promise<boolean> {
    return (await this.self.attribute('aria-invalid')) === 'true'
  }

  /** The IDs in the `aria-describedby` of the cell, in order. */
  async describedBy(): Promise<string[]> {
    return ((await this.self.attribute('aria-describedby')) ?? '').split(' ').filter(Boolean)
  }

  /** The text of each element that the `aria-describedby` of the cell names, in order. In-page only. */
  async descriptions(): Promise<string[]> {
    const ids = await this.describedBy()
    return ids.map(id => (document.getElementById(id)?.textContent ?? '').trim())
  }

  /** True when the row of the cell has `aria-expanded`: a group row or a tree row with children. */
  async isExpandable(): Promise<boolean> {
    return (await this.#row.attribute('aria-expanded')) !== null
  }

  /** The label of a group row in the cell (`.lt-group-label`, for example `East (3)`), or null. */
  async groupLabel(): Promise<string | null> {
    const label = (await this.#element()).querySelector('.lt-group-label')
    return label === null ? null : (label.textContent ?? '').trim()
  }

  /** The `aria-label` of the expand or collapse button in the cell, or null when it has none. */
  async toggleLabel(): Promise<string | null> {
    const button = (await this.#element()).querySelector('button')
    return button === null ? null : button.getAttribute('aria-label')
  }

  /** Clicks the expand or collapse button in the cell (the first cell of a group row). */
  async toggleGroup(): Promise<void> {
    const button = (await this.#element()).querySelector<HTMLElement>('button')
    if (button === null) throw new Error(`${PREFIX} the cell has no expand button.`)
    button.click()
    await this.self.waitFor('visible')
  }

  async click(): Promise<void> {
    await this.self.click()
  }

  /**
   * Presses a key on this cell, also when it is not the tab stop. Without modifiers it uses the
   * driver's own key press. With modifiers it sends `keydown` and `keyup` events.
   */
  async press(key: string, modifiers?: Modifiers): Promise<void> {
    if (modifiers === undefined) {
      await this.self.press(key)
      return
    }
    sendKey(await this.#element(), key, modifiers)
    await this.self.waitFor('visible')
  }

  /** Two clicks, then a `dblclick` event, as a browser sends them. */
  async doubleClick(): Promise<void> {
    await this.self.click()
    await this.self.click()
    const element = await this.#element()
    element.dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true, cancelable: true, composed: true, detail: 2 }),
    )
    await this.self.waitFor('visible')
  }

  /** The cell element, for the in-page actions. */
  async #element(): Promise<Element> {
    const found = await this.#locate()
    const element =
      found &&
      gridElement(this._scope).querySelector(
        `.lt-body [role="row"][aria-rowindex="${found.rowAria}"] > [data-column-id="${CSS.escape(found.columnId)}"]`,
      )
    if (!element) throw new Error(`${PREFIX} the cell is not rendered.`)
    return element
  }
}

/**
 * The Lattice grid (`role=grid` or `role=treegrid`). Use `GridHarness.named(env, label)` to find a grid by its
 * accessible name. It reads only the DOM and the ARIA attributes in the M2 grid contract.
 */
@Harness({ host: role('grid') })
export class GridHarness extends ComponentHarness {
  @ByRole('columnheader') private accessor headerCells!: Query
  @ChildHarness(HeaderCellHarness) private accessor headerList!: HeaderCellHarness

  /**
   * The grid with this accessible name (`aria-label`). Give `'treegrid'` for a grid with server
   * groups (contract section 7).
   */
  static named<T extends GridHarness>(
    this: new (env: EnvConfig, parentScope?: readonly Selector[]) => T,
    env: EnvConfig,
    label: string,
    parentScope: readonly Selector[] = [],
    kind: GridRole = 'grid',
  ): T {
    const grid = new this(env, parentScope)
    grid._scope = [...parentScope, role(kind, { name: label })]
    return grid
  }

  /** The number of data rows: `aria-rowcount` minus the header rows and the total row. */
  async rowCount(): Promise<number> {
    const count = Number(await this.self.attribute('aria-rowcount'))
    return count - (await this.headerRowCount()) - (await this.#footerRowCount())
  }

  async columnCount(): Promise<number> {
    return Number(await this.self.attribute('aria-colcount'))
  }

  /** The raw `aria-rowcount` of the grid: all rows with the header rows, or -1 when not known. */
  async ariaRowCount(): Promise<number> {
    return Number(await this.self.attribute('aria-rowcount'))
  }

  /**
   * The text of a body cell, or null when its row is not rendered. A wait can call it before the
   * row renders. `column` is a `data-column-id` or a header name.
   */
  async cellText(rowIndex: number, column: string): Promise<string | null> {
    const cell = this.cell(rowIndex, column)
    return (await cell.self.isAbsent()) ? null : cell.text()
  }

  /** The 0-based index of each rendered body row with `aria-busy=true` (a skeleton row). */
  async busyRows(): Promise<number[]> {
    return this.#rowsWith(async row => (await row.attribute('aria-busy')) === 'true')
  }

  /** The 0-based index of each rendered body row of a block that failed (`data-failed`). */
  async failedRows(): Promise<number[]> {
    return this.#rowsWith(async row => (await row.attribute('data-failed')) !== null)
  }

  /** The `data-column-id` of each cell of a rendered body row, in DOM order. In-page only. */
  async rowColumnIds(rowIndex: number): Promise<string[]> {
    const row = await this.#rowElement(rowIndex)
    return [...row.children]
      .filter(cell => cell.hasAttribute('data-column-id'))
      .map(cell => cell.getAttribute('data-column-id') ?? '')
  }

  /** The `scrollTop` of the grid view (`.lt-scroller`) in px. In-page only. */
  async scrollTop(): Promise<number> {
    return this.#scroller().scrollTop
  }

  /** Sets the `scrollTop` of `.lt-scroller` in px, then waits for a frame and the render. */
  async scrollBlock(top: number): Promise<void> {
    this.#scroller().scrollTop = top
    await new Promise(resolve => requestAnimationFrame(resolve))
    await this.self.waitFor('visible')
  }

  #scroller(): HTMLElement {
    const scroller = gridElement(this._scope).querySelector<HTMLElement>('.lt-scroller')
    if (scroller === null) throw new Error(`${PREFIX} the grid has no .lt-scroller.`)
    return scroller
  }

  async #rowsWith(match: (row: Query) => Promise<boolean>): Promise<number[]> {
    const headers = await this.headerRowCount()
    const rows = await this.#bodyRows().filter(match)
    const indexes = await Promise.all(rows.map(row => row.attribute('aria-rowindex')))
    return indexes.map(at => Number(at) - headers - 1).sort((a, b) => a - b)
  }

  /** The `aria-rowindex` of each rendered body row, in ascending order. */
  async renderedRowIndexes(): Promise<number[]> {
    const indexes = await this.#bodyRows().map(row => row.attribute('aria-rowindex'))
    return indexes.map(Number).sort((a, b) => a - b)
  }

  /** The `data-row-id` of each rendered body row, in the order of `aria-rowindex`. */
  async renderedRowIds(): Promise<string[]> {
    const rows = await this.#bodyRows().map(async row => ({
      id: (await row.attribute('data-row-id')) ?? '',
      at: Number(await row.attribute('aria-rowindex')),
    }))
    return rows.sort((a, b) => a.at - b.at).map(row => row.id)
  }

  /**
   * The text of each rendered body cell in a column, in the order of `aria-rowindex`. `column`
   * is a `data-column-id` or a header name.
   */
  async columnTexts(column: string): Promise<string[]> {
    const id = await this.#columnId(column)
    if (id === undefined) throw new Error(`${PREFIX} no column "${column}".`)
    const rows = await this.#bodyRows().all()
    const texts: { at: number; text: string }[] = []
    for (const [index, row] of rows.entries()) {
      const rowScope = [...this.#rowGroup(1), nth(role('row'), index)]
      for (const kind of CELL_ROLES) {
        const cells = await createQuery(this._env, rowScope, role(kind)).filter(
          async cell => (await cell.attribute('data-column-id')) === id,
        )
        for (const cell of cells) {
          texts.push({ at: Number(await row.attribute('aria-rowindex')), text: await cell.text() })
        }
      }
    }
    return texts.sort((a, b) => a.at - b.at).map(cell => cell.text)
  }

  /** The box of the scroll view (`.lt-scroller`) in the viewport: the part of the grid in view. */
  async viewBounds(): Promise<BoundingBox> {
    const scroller = gridElement(this._scope).querySelector('.lt-scroller')
    if (scroller === null) throw new Error(`${PREFIX} the grid has no .lt-scroller.`)
    const box = scroller.getBoundingClientRect()
    return { x: box.x, y: box.y, width: box.width, height: box.height }
  }

  /** Sets the `scrollLeft` of `.lt-scroller` in px, then waits for a frame and the render. */
  async scrollInline(left: number): Promise<void> {
    const scroller = gridElement(this._scope).querySelector('.lt-scroller')
    if (scroller === null) throw new Error(`${PREFIX} the grid has no .lt-scroller.`)
    scroller.scrollLeft = left
    await new Promise(resolve => requestAnimationFrame(resolve))
    await this.self.waitFor('visible')
  }

  /** The text of the label part of each leaf column header, in DOM order. In-page only. */
  async columnLabels(): Promise<string[]> {
    const rows = gridElement(this._scope).querySelectorAll('.lt-header [role="row"]')
    const leaf = [...rows].findLast(row => !row.classList.contains('lt-floating-row'))
    return [...(leaf?.querySelectorAll('[role="columnheader"]') ?? [])].map(
      header => partText(header, '.lt-header-label') ?? '',
    )
  }

  /**
   * The label of each group header (the header rows above the leaf row), in DOM order: for
   * example the pivot keys. In-page only.
   */
  async groupHeaderLabels(): Promise<string[]> {
    const rows = [...gridElement(this._scope).querySelectorAll('.lt-header [role="row"]')].filter(
      row => !row.classList.contains('lt-floating-row'),
    )
    return rows
      .slice(0, -1)
      .flatMap(row => [...row.querySelectorAll('[role="columnheader"]')])
      .map(header => partText(header, '.lt-header-label') ?? '')
  }

  /**
   * The total row in the footer row group (contract section 7): its `aria-rowindex` and the text
   * of each cell by `data-column-id`. Null when the grid has no total row. In-page only.
   */
  async totalRow(): Promise<{ rowIndex: number; cells: Record<string, string> } | null> {
    const groups = gridElement(this._scope).querySelectorAll('[role="rowgroup"]')
    const row = groups[2]?.querySelector('[role="row"]')
    if (!row) return null
    const cells: Record<string, string> = {}
    for (const cell of row.querySelectorAll('[data-column-id]')) {
      cells[cell.getAttribute('data-column-id') ?? ''] = (cell.textContent ?? '').trim()
    }
    return { rowIndex: Number(row.getAttribute('aria-rowindex')), cells }
  }

  /**
   * The grid root (contract section 2): its role and `dir`, whether the grid is its child, and the
   * overlay, which is a child of the root outside `role=grid` (its CSS `direction`, or null when
   * the root has no overlay). Also the `tabindex` of `.lt-scroller`. In-page only.
   */
  async rootLayout(): Promise<{
    role: string | null
    dir: string | null
    gridInRoot: boolean
    overlayDirection: string | null
    overlayInGrid: boolean
    scrollerTabIndex: string | null
  }> {
    const grid = gridElement(this._scope)
    const root = gridRoot(this._scope)
    const overlay = root.querySelector(':scope > .lt-overlay')
    return {
      role: root.getAttribute('role'),
      dir: root.getAttribute('dir'),
      gridInRoot: grid.parentElement === root,
      overlayDirection: overlay === null ? null : getComputedStyle(overlay).direction,
      overlayInGrid: grid.querySelector('.lt-overlay') !== null,
      scrollerTabIndex: grid.querySelector('.lt-scroller')?.getAttribute('tabindex') ?? null,
    }
  }

  /**
   * One rendered body row at a 0-based row index (it counts the detail and full-width rows): its
   * `data-row-id`, whether it is a detail row (`.lt-detail-row`) or a measured row
   * (`data-measured`), its pinned side (`data-row-pinned`: `top`, `bottom` or null), and each of
   * its cells. In-page only.
   */
  async rowInfo(rowIndex: number): Promise<{
    id: string | null
    detail: boolean
    measured: boolean
    pinned: string | null
    cells: { colIndex: number; colSpan: number; text: string; focused: boolean }[]
  }> {
    const row = await this.#rowElement(rowIndex)
    const cells = [...row.children].filter(cell =>
      CELL_ROLES.includes(cell.getAttribute('role') as (typeof CELL_ROLES)[number]),
    )
    return {
      id: row.getAttribute('data-row-id'),
      detail: row.classList.contains('lt-detail-row'),
      measured: row.hasAttribute('data-measured'),
      pinned: row.getAttribute('data-row-pinned'),
      cells: cells.map(cell => ({
        colIndex: Number(cell.getAttribute('aria-colindex')),
        colSpan: Number(cell.getAttribute('aria-colspan') ?? 1),
        text: (cell.textContent ?? '').trim(),
        focused: document.activeElement === cell,
      })),
    }
  }

  /**
   * The `aria-colindex` of each rendered cell of a body row (a 0-based row index), or of the leaf
   * header row with no row index, in DOM order. The grid renders only the columns in view.
   * In-page only.
   */
  async renderedColumnIndexes(rowIndex?: number): Promise<number[]> {
    const rows = [...gridElement(this._scope).querySelectorAll('.lt-header [role="row"]')]
    const row =
      rowIndex === undefined
        ? rows.findLast(header => !header.classList.contains('lt-floating-row'))
        : await this.#rowElement(rowIndex)
    return [...(row?.querySelectorAll('[aria-colindex]') ?? [])].map(cell =>
      Number(cell.getAttribute('aria-colindex')),
    )
  }

  /** The `scrollLeft` of the grid view (`.lt-scroller`) in px. In-page only. */
  async scrollLeft(): Promise<number> {
    const scroller = gridElement(this._scope).querySelector('.lt-scroller')
    if (scroller === null) throw new Error(`${PREFIX} the grid has no .lt-scroller.`)
    return scroller.scrollLeft
  }

  /**
   * The open tooltip or cell note of the grid: its ID, its text and its box in the viewport. It
   * is a child of the grid root, beside the grid (contract section 11). Null when none is open.
   * In-page only.
   */
  async popup(
    kind: 'tooltip' | 'note',
  ): Promise<{ id: string; text: string; bounds: BoundingBox } | null> {
    const popup = gridRoot(this._scope).querySelector(`:scope > [role="${kind}"]`)
    if (popup === null) return null
    const box = popup.getBoundingClientRect()
    return {
      id: popup.id,
      text: (popup.textContent ?? '').trim(),
      bounds: { x: box.x, y: box.y, width: box.width, height: box.height },
    }
  }

  /** True when the grid root is the first element in its parent: no element renders before it. */
  async isFirstInParent(): Promise<boolean> {
    return gridRoot(this._scope).previousElementSibling === null
  }

  /** True when the grid has `aria-multiselectable=true`. */
  async isMultiselectable(): Promise<boolean> {
    return (await this.self.attribute('aria-multiselectable')) === 'true'
  }

  /** The `outerHTML` of the grid root: to compare two grids. */
  async rootMarkup(): Promise<string> {
    return gridRoot(this._scope).outerHTML
  }

  /** The density of the grid (`data-lt-density`): `compact`, `normal` or `comfortable`. */
  async density(): Promise<string | null> {
    return this.self.attribute('data-lt-density')
  }

  /**
   * The parts of the grid in DOM order: `toolbar` (before `.lt-grid-root`), `grid` and
   * `side-bar` (in the root), `status-bar` (after the root). In-page only.
   */
  async regions(): Promise<string[]> {
    const root = gridRoot(this._scope)
    const name = (element: Element): string[] => {
      if (element === root) return [...root.children].flatMap(name)
      if (element.matches('.lt-grid')) return ['grid']
      const region = /^lt-(toolbar|side-bar|status-bar)-region$/.exec(element.className)
      return region ? [region[1]!] : []
    }
    return [...(root.parentElement?.children ?? [])].flatMap(name)
  }

  /**
   * The overlay message (for example `No rows`), a child of the grid root outside `role=grid`:
   * its text and its `aria-label`, or null.
   */
  async overlayMessage(): Promise<{ text: string; label: string | null } | null> {
    const message = gridRoot(this._scope).querySelector(':scope > .lt-overlay-message')
    if (message === null) return null
    return { text: (message.textContent ?? '').trim(), label: message.getAttribute('aria-label') }
  }

  /** The live region of the grid (`.lt-live`, outside `role=grid`): its role, its name and its parts. */
  async live(): Promise<{
    role: string | null
    label: string | null
    message: string
    edit: string
    count: string
  }> {
    const live = gridRoot(this._scope).querySelector(':scope > .lt-live')
    if (live === null) throw new Error(`${PREFIX} the grid has no live region.`)
    const part = (name: string) => partText(live, `[data-live="${name}"]`) ?? ''
    return {
      role: live.getAttribute('role'),
      label: live.getAttribute('aria-label'),
      message: part('message'),
      edit: part('edit'),
      count: part('count'),
    }
  }

  /**
   * What in the grid root has the focus: `header <column>`, `filter <column>` (a cell of the
   * floating filter row), `cell <row> <column>` (a body cell, 0-based row), or else the
   * accessible name of the focused control. `null` when the focus is outside the grid root.
   * In-page only.
   */
  async focusedPart(): Promise<string | null> {
    const active = document.activeElement
    if (!(active instanceof HTMLElement) || !gridRoot(this._scope).contains(active)) return null
    const column = active.getAttribute('data-column-id') ?? ''
    if (active.getAttribute('role') === 'columnheader') return `header ${column}`
    if (active.closest('.lt-floating-row') !== null && active.hasAttribute('data-column-id')) {
      return `filter ${column}`
    }
    const row = active.closest('.lt-body [role="row"]')
    if (row !== null && active.hasAttribute('data-column-id')) {
      const rowIndex = Number(row.getAttribute('aria-rowindex')) - (await this.headerRowCount()) - 1
      return `cell ${rowIndex} ${column}`
    }
    return active.getAttribute('aria-label') ?? (active.textContent ?? '').trim()
  }

  /**
   * Presses a key on the element with the focus in the grid root (a floating filter cell, its
   * input, a header slot control). It sends `keydown` and `keyup`. In-page only.
   */
  async pressFocused(key: string, modifiers?: Modifiers): Promise<void> {
    const active = document.activeElement
    if (!(active instanceof HTMLElement) || !gridRoot(this._scope).contains(active)) {
      throw new Error(`${PREFIX} no element in the grid has the focus.`)
    }
    sendKey(active, key, modifiers)
    await this.self.waitFor('visible')
  }

  /** The number of body cells with `aria-selected=true` (the cells of a cell range). */
  async selectedCellCount(): Promise<number> {
    const cells = await createQuery(this._env, this.#rowGroup(1), role('gridcell')).filter(
      async cell => (await cell.attribute('aria-selected')) === 'true',
    )
    return cells.length
  }

  /** The `data-row-id` of each rendered body row with `aria-selected=true`, in DOM order. */
  async selectedRowIds(): Promise<string[]> {
    const rows = await this.#bodyRows().filter(
      async row => (await row.attribute('aria-selected')) === 'true',
    )
    return Promise.all(rows.map(async row => (await row.attribute('data-row-id')) ?? ''))
  }

  /** The number of header rows: the group header rows and the leaf header row. */
  headerRowCount(): Promise<number> {
    return createQuery(this._env, this.#rowGroup(0), role('row')).count()
  }

  /** The `data-column-id` of each leaf column header (the last header row), in DOM order. */
  async columnIds(): Promise<string[]> {
    const leafRow = nth(role('row'), (await this.headerRowCount()) - 1)
    const headers = createQuery(this._env, [...this.#rowGroup(0), leafRow], role('columnheader'))
    return headers.map(async header => (await header.attribute('data-column-id')) ?? '')
  }

  /** The number of rendered body cells. The grid renders only the rows and columns in view. */
  async renderedCellCount(): Promise<number> {
    const counts = CELL_ROLES.map(kind =>
      createQuery(this._env, this.#rowGroup(1), role(kind)).count(),
    )
    return (await Promise.all(counts)).reduce((sum, count) => sum + count, 0)
  }

  /** The number of elements in the grid with `tabindex=0`. A grid has one tab stop. */
  async tabStopCount(): Promise<number> {
    return gridElement(this._scope).querySelectorAll('[tabindex="0"]').length
  }

  /** The height in CSS px of a rendered row (`offsetHeight`, not scaled by a transform). */
  async rowHeight(rowIndex: number): Promise<number> {
    return (await this.#rowElement(rowIndex)).offsetHeight
  }

  /** The `translateY` in px of a rendered row: its place in the body, set by the virtualizer. */
  async rowOffset(rowIndex: number): Promise<number> {
    const style = (await this.#rowElement(rowIndex)).getAttribute('style') ?? ''
    return Number.parseFloat(/translateY\(([-\d.]+)px\)/.exec(style)?.[1] ?? 'NaN')
  }

  /** Clicks the select checkbox (`role=checkbox`) in a rendered row. */
  async toggleRowSelection(rowIndex: number): Promise<void> {
    await (await this.#rowCheckbox(rowIndex)).click()
  }

  /** The select checkbox of a rendered row: its name, its `aria-checked` and its `tabindex`. */
  async rowCheckbox(
    rowIndex: number,
  ): Promise<{ name: string | null; checked: string | null; tabIndex: string | null }> {
    const box = await this.#rowCheckbox(rowIndex)
    return {
      name: await box.attribute('aria-label'),
      checked: await box.attribute('aria-checked'),
      tabIndex: await box.attribute('tabindex'),
    }
  }

  /** The position of the cell with the focus, or `null` when no body cell has it. In-page only. */
  async focusedCell(): Promise<CellPosition | null> {
    const active = document.activeElement
    const cell = active?.closest<HTMLElement>('[role="gridcell"], [role="rowheader"]')
    if (cell == null || !gridElement(this._scope).contains(cell)) return null
    const rowAria = Number(cell.closest('[role="row"]')?.getAttribute('aria-rowindex'))
    return {
      rowIndex: rowAria - (await this.headerRowCount()) - 1,
      column: cell.getAttribute('data-column-id') ?? '',
    }
  }

  async #rowCheckbox(rowIndex: number): Promise<Query> {
    const rowAria = rowIndex + (await this.headerRowCount()) + 1
    const rows = await this.#bodyRows().map(row => row.attribute('aria-rowindex'))
    const index = rows.indexOf(String(rowAria))
    if (index === -1) throw new Error(`${PREFIX} row ${rowIndex} is not rendered.`)
    const rowScope = [...this.#rowGroup(1), nth(role('row'), index)]
    return createQuery(this._env, rowScope, role('checkbox'))
  }

  /** All column headers, also group headers, in DOM order (header rows from top to bottom). */
  headers(): HeaderCellHarness {
    return this.headerList
  }

  /**
   * The column header with this name (its label, without the controls of a header slot), or
   * with this `data-column-id`.
   */
  header(name: string): HeaderCellHarness {
    return new HeaderCellHarness(this._env, this._scope, () =>
      only(
        this.headerCells,
        async header =>
          (await headerName(header)) === name ||
          (await header.attribute('data-column-id')) === name,
        `header "${name}"`,
      ),
    )
  }

  /**
   * The body cell at a 0-based data row. `column` is a `data-column-id` or a header name.
   * The cell is absent when its row is not rendered.
   */
  cell(rowIndex: number, column: string): CellHarness {
    return new CellHarness(this._env, this._scope, async () => {
      const id = await this.#columnId(column)
      if (id === undefined) return undefined
      const rowAria = rowIndex + (await this.headerRowCount()) + 1
      return this.#findCell(async cell => (await cell.attribute('data-column-id')) === id, rowAria)
    })
  }

  /** The position of the cell with `tabindex=0`, or `null`. */
  async activeCell(): Promise<CellPosition | null> {
    const found = await this.#findActive()
    if (found === undefined) return null
    return { rowIndex: found.rowAria - (await this.headerRowCount()) - 1, column: found.columnId }
  }

  /**
   * Scrolls `.lt-scroller` so that the row is at the top, then waits until the row renders.
   * Above the scaled-scroll cap (ADR 0003) it maps the offset with the same ratio as the grid.
   */
  async scrollToRow(rowIndex: number, options?: WaitOptions): Promise<void> {
    const grid = gridElement(this._scope)
    const scroller = grid.querySelector<HTMLElement>('.lt-scroller')
    const sizer = grid.querySelector<HTMLElement>('.lt-sizer')
    const firstRow = grid.querySelector<HTMLElement>('.lt-body [role="row"]')
    if (scroller === null || sizer === null || firstRow === null) {
      throw new Error(
        `${PREFIX} scrollToRow needs .lt-scroller, .lt-sizer and a rendered body row.`,
      )
    }
    const rowHeight = firstRow.offsetHeight
    // The sticky header scrolls with the body, so both ranges include it. The real range comes
    // from the scroller, so it does not depend on how the theme sizes the sizer.
    const headerHeight = grid.querySelector<HTMLElement>('.lt-header')?.offsetHeight ?? 0
    const virtualRange = (await this.rowCount()) * rowHeight + headerHeight - scroller.clientHeight
    const realRange = scroller.scrollHeight - scroller.clientHeight
    const ratio = realRange >= virtualRange || realRange <= 0 ? 1 : virtualRange / realRange
    scroller.scrollTop = (rowIndex * rowHeight) / ratio

    const rowAria = rowIndex + (await this.headerRowCount()) + 1
    const timeout = timeoutFor(options?.timeout)
    const deadline = Date.now() + timeout
    do {
      if (Date.now() > deadline) {
        throw new Error(`${PREFIX} row ${rowIndex} did not render in ${timeout} ms.`)
      }
      // The scroll event comes before the next frame; the grid then renders, and the driver settles.
      await new Promise(resolve => requestAnimationFrame(resolve))
      await this.self.waitFor('visible', options)
    } while (grid.querySelector(`.lt-body [role="row"][aria-rowindex="${rowAria}"]`) === null)
  }

  /**
   * Presses a key on the active cell. Without modifiers it uses the driver's own key press.
   * With modifiers it sends `keydown` and `keyup` events (in-page drivers only).
   */
  async press(key: string, modifiers?: Modifiers): Promise<void> {
    if (modifiers === undefined) {
      const found = await this.#findActive()
      if (found === undefined) throw new Error(`${PREFIX} the grid has no active cell.`)
      await found.cell.press(key)
      return
    }
    const active = gridElement(this._scope).querySelector<HTMLElement>(
      ':is([role="gridcell"], [role="rowheader"])[tabindex="0"]',
    )
    if (active === null) throw new Error(`${PREFIX} the grid has no active cell.`)
    active.focus()
    for (const type of ['keydown', 'keyup']) {
      active.dispatchEvent(
        new KeyboardEvent(type, {
          key,
          bubbles: true,
          cancelable: true,
          composed: true,
          ...modifiers,
        }),
      )
    }
    await this.self.waitFor('visible')
  }

  async #rowElement(rowIndex: number): Promise<HTMLElement> {
    const rowAria = rowIndex + (await this.headerRowCount()) + 1
    const row = gridElement(this._scope).querySelector<HTMLElement>(
      `.lt-body [role="row"][aria-rowindex="${rowAria}"]`,
    )
    if (row === null) throw new Error(`${PREFIX} row ${rowIndex} is not rendered.`)
    return row
  }

  #rowGroup(index: number): Selector[] {
    return [...this._scope, nth(role('rowgroup'), index)]
  }

  #bodyRows(): Query {
    return createQuery(this._env, this.#rowGroup(1), role('row'))
  }

  /** The rows of the third rowgroup (the grand total row), or 0 when it is not there. */
  async #footerRowCount(): Promise<number> {
    const groups = await createQuery(this._env, this._scope, role('rowgroup')).count()
    return groups > 2 ? createQuery(this._env, this.#rowGroup(2), role('row')).count() : 0
  }

  async #columnId(column: string): Promise<string | undefined> {
    const byId = await this.headerCells.filter(
      async header => (await header.attribute('data-column-id')) === column,
    )
    if (byId.length > 0) return column
    const byText = await only(
      this.headerCells,
      async header => (await headerName(header)) === column,
      `column "${column}"`,
    )
    return (await byText?.attribute('data-column-id')) ?? undefined
  }

  #findActive(): Promise<LocatedCell | undefined> {
    return this.#findCell(async cell => (await cell.attribute('tabindex')) === '0')
  }

  async #findCell(
    match: (cell: Query) => Promise<boolean>,
    rowAria?: number,
  ): Promise<LocatedCell | undefined> {
    const rows = await this.#bodyRows().all()
    for (const [index, row] of rows.entries()) {
      const aria = Number(await row.attribute('aria-rowindex'))
      if (rowAria !== undefined && aria !== rowAria) continue
      // The row number cells are row headers (contract section 11).
      const cells = CELL_ROLES.map(kind =>
        createQuery(this._env, [...this.#rowGroup(1), nth(role('row'), index)], role(kind)),
      )
      for (const cell of (await Promise.all(cells.map(query => query.all()))).flat()) {
        if (await match(cell)) {
          return {
            row,
            cell,
            rowAria: aria,
            columnId: (await cell.attribute('data-column-id')) ?? '',
          }
        }
      }
    }
    return undefined
  }
}
