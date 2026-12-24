import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { getOwner } from '@ember/owner'
import { htmlSafe } from '@ember/template'
import { waitForPromise } from '@ember/test-waiters'
import { modifier } from 'ember-modifier'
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

const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`)

interface Placed {
  sheet: string
  row: string
  col: string
  formula?: string
}

/** The workbook doc of the spec, and the formulas to enter after the load (in A1 form). */
export function toWorkbook(sheets: readonly SheetSpec[]) {
  const formulas: Placed[] = []
  const dropped: string[] = []
  const doc: WorkbookDoc = {
    sheets: sheets.map((spec, s) => {
      const id = `s${s + 1}`
      const cells: WorkbookCellData[] = []
      for (const cell of spec.cells) {
        const at = parseA1(cell.ref)?.start
        if (
          at?.row === undefined ||
          at.col === undefined ||
          at.row >= spec.rows ||
          at.col >= spec.cols
        ) {
          dropped.push(`${spec.name}!${cell.ref}`)
          continue
        }
        const place = { sheet: id, row: `r${at.row + 1}`, col: `c${at.col + 1}` }
        if (cell.formula !== undefined) formulas.push({ ...place, formula: cell.formula })
        if (cell.formula !== undefined || cell.value !== undefined || cell.format !== undefined) {
          cells.push({
            row: place.row,
            col: place.col,
            ...(cell.formula === undefined && cell.value !== undefined && { value: cell.value }),
            ...(cell.format !== undefined && { format: cell.format }),
          })
        }
      }
      return { id, name: spec.name, rows: ids('r', spec.rows), cols: ids('c', spec.cols), cells }
    }),
  }
  return { doc, formulas, dropped }
}

/** The registry component of `LatticeSheet`. `sheetComponent` gives it the engine of the app. */
abstract class LatticeSheet extends Component<Signature> {
  abstract engine(): FormulaEngine
  // The owner gives the edit messages the locale text of the app.
  editing = new EditController({ onCellEdit: sheetCellEdit, owner: getOwner(this) })
  @tracked book: Workbook | null = null

  /** Makes a new workbook each time the sheets of the spec change (a model streams them). */
  load = modifier((_el: HTMLElement, [sheets]: [readonly SheetSpec[]]) => {
    void waitForPromise(this.build(sheets))
  })

  /** The sheets of the last `build`. A load of older sheets can end after it. */
  private latest: readonly SheetSpec[] = []

  /** Ends the engine of a workbook when its sheet leaves the page. */
  ownEngine = modifier((_el: HTMLElement, [book]: [Workbook]) => {
    return () => book.engine.dispose?.()
  })

  /** The one workbook to render. A `Sheet` keeps the workbook that it starts with. */
  get books() {
    return this.book ? [this.book] : []
  }

  async build(sheets: readonly SheetSpec[]) {
    this.latest = sheets
    const book = new Workbook(this.engine())
    try {
      await this.fill(book, sheets)
    } catch (error) {
      this.args.report(
        `The sheet did not load: ${error instanceof Error ? error.message : String(error)}`,
      )
      book.engine.dispose?.()
      return
    }
    if (this.isDestroying || this.latest !== sheets) book.engine.dispose?.()
    else this.book = book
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
      {{#each this.books key='@identity' as |book|}}
        <Sheet
          @workbook={{book}}
          @label={{@props.label}}
          @editing={{this.editing}}
          {{this.ownEngine book}}
        />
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
