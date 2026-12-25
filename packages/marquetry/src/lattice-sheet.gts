import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { getOwner } from '@ember/owner'
import { htmlSafe } from '@ember/template'
import { waitForPromise } from '@ember/test-waiters'
import { modifier } from 'ember-modifier'
import { deepEqual } from '@ember-marquetry/core'
import { parseA1 } from '@ember-lattice/formula'
import type { FormulaEngine } from '@ember-lattice/formula'
import { Workbook } from '@ember-lattice/sheet'
import type { WorkbookCellData, WorkbookDoc } from '@ember-lattice/sheet'
import { LatticeSheet as Sheet, sheetCellEdit } from '@ember-lattice/sheet/surface'
import { EditController } from '@ember-lattice/editing'
import type { ComponentLike } from '@glint/template'
import type { LatticeSheetDefinitions } from './sheet-catalog.ts'
import type { SignatureOf } from './types.ts'

type Signature = SignatureOf<LatticeSheetDefinitions['LatticeSheet']>
type SheetSpec = Signature['Args']['props']['sheets'][number]
type CellSpec = SheetSpec['cells'][number]

const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`)

interface Placed {
  sheet: string
  row: string
  col: string
  formula?: string
}

/** The row and the column of an A1 ref, or undefined when it is not a cell of the sheet. */
function placeOf(spec: SheetSpec, ref: string) {
  const at = parseA1(ref)?.start
  if (at?.row === undefined || at.col === undefined) return undefined
  if (at.row >= spec.rows || at.col >= spec.cols) return undefined
  return { row: `r${at.row + 1}`, col: `c${at.col + 1}` }
}

/** The cell to load, or undefined for a cell with no content. The engine gets a formula later. */
function cellData(
  cell: CellSpec,
  place: { row: string; col: string },
): WorkbookCellData | undefined {
  const { value, formula, format } = cell
  if (formula === undefined && value === undefined && format === undefined) return undefined
  return {
    ...place,
    ...(formula === undefined && value !== undefined && { value }),
    ...(format !== undefined && { format }),
  }
}

/** The workbook doc of the spec, and the formulas to enter after the load (in A1 form). */
export function toWorkbook(sheets: readonly SheetSpec[]) {
  const formulas: Placed[] = []
  const dropped: string[] = []
  const cellsOf = (spec: SheetSpec, id: string) => {
    const cells: WorkbookCellData[] = []
    for (const cell of spec.cells) {
      const place = placeOf(spec, cell.ref)
      if (!place) {
        dropped.push(`${spec.name}!${cell.ref}`)
        continue
      }
      if (cell.formula !== undefined) formulas.push({ sheet: id, ...place, formula: cell.formula })
      const data = cellData(cell, place)
      if (data) cells.push(data)
    }
    return cells
  }
  const doc: WorkbookDoc = {
    sheets: sheets.map((spec, s) => {
      const id = `s${s + 1}`
      const cells = cellsOf(spec, id)
      return { id, name: spec.name, rows: ids('r', spec.rows), cols: ids('c', spec.cols), cells }
    }),
  }
  return { doc, formulas, dropped }
}

/** The sheet on the page. */
interface Page {
  book: Workbook
  /** One for each workbook: an open editor and the undo steps go with their sheet. */
  editing: EditController
}

/** The registry component of `LatticeSheet`. `sheetComponent` gives it the engine of the app. */
abstract class LatticeSheet extends Component<Signature> {
  abstract engine(): FormulaEngine
  @tracked page: Page | null = null

  /**
   * Makes a new workbook when the sheets of the spec change (a model streams them). Each change of
   * the state runs the modifier again: with equal sheets, the workbook and the edits of the user stay.
   */
  load = modifier((_el: HTMLElement, [sheets]: [readonly SheetSpec[]]) => {
    // A load that failed runs again, but not when that can replace a sheet with edits in it.
    if (deepEqual(this.wanted, sheets) && !(this.failed && !this.onPage)) return
    this.wanted = sheets
    if (deepEqual(this.onPage, sheets)) {
      // The sheets on the page came back: the sheet stays, and each load in flight is too old.
      this.shown = ++this.started
      return
    }
    void waitForPromise(this.build(sheets))
  })

  // Not tracked: the modifier reads these, and it must run again only for a change of the spec.
  /** The sheets that the spec has now, and the sheets on the page. */
  private wanted?: readonly SheetSpec[]
  private onPage?: readonly SheetSpec[]
  /** The number of the last build, and of the build on the page. */
  private started = 0
  private shown = 0
  /** True when the last build failed. */
  private failed = false

  /** The one sheet to render. A `Sheet` keeps the workbook that it starts with. */
  get pages() {
    return this.page ? [this.page] : []
  }

  async build(sheets: readonly SheetSpec[]) {
    const build = ++this.started
    this.failed = false
    let book: Workbook | undefined
    try {
      book = new Workbook(this.engine())
      await this.fill(book, sheets)
    } catch (error) {
      this.args.report(
        `The sheet did not load: ${error instanceof Error ? error.message : String(error)}`,
      )
      book?.engine.dispose?.()
      if (build === this.started) this.failed = true
      return
    }
    // A load of older sheets can end after a newer sheet is on the page.
    if (this.isDestroying || build < this.shown) book.engine.dispose?.()
    else this.show(book, sheets, build)
  }

  /** Puts the workbook of a build on the page, and ends the engine of the old one. */
  private show(book: Workbook, sheets: readonly SheetSpec[], build: number) {
    this.page?.book.engine.dispose?.()
    // With the sheets that the spec has now, no load in flight can replace this sheet.
    this.shown = deepEqual(this.wanted, sheets) ? ++this.started : build
    this.onPage = sheets
    // The owner gives the edit messages the locale text of the app.
    const editing = new EditController({ onCellEdit: sheetCellEdit, owner: getOwner(this) })
    this.page = { book, editing }
  }

  willDestroy() {
    super.willDestroy()
    this.page?.book.engine.dispose?.()
  }

  private async fill(book: Workbook, sheets: readonly SheetSpec[]) {
    const { doc, formulas, dropped } = toWorkbook(sheets)
    if (dropped.length > 0) this.args.report(`Cells outside the sheet: ${dropped.join(', ')}`)
    await book.load(doc)
    for (const f of formulas) {
      const result = await book.setInput(f.sheet, f.row, f.col, f.formula ?? '')
      if (!result.ok) this.args.report(`${f.row} ${f.col}: ${result.message}`)
    }
  }

  get style() {
    return htmlSafe(`block-size: ${this.args.props.height ?? 400}px`)
  }

  <template>
    <div style={{this.style}} {{this.load @props.sheets}} ...attributes>
      {{#each this.pages key='@identity' as |page|}}
        <Sheet @workbook={{page.book}} @label={{@props.label}} @editing={{page.editing}} />
      {{/each}}
    </div>
  </template>
}

/** The registry component of `LatticeSheet`, on the engine that the app gives. */
export function sheetComponent(engine: () => FormulaEngine): ComponentLike<Signature> {
  return class extends LatticeSheet {
    engine() {
      return engine()
    }
  }
}
