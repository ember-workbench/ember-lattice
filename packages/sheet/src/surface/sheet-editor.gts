// The cell editor of a `LatticeSheet`, in `meta.lattice.editor`: a text input for a value or a
// `=formula`, or a select for a cell with a list validation. It has the Formwright control args.
// When another user changes the cell, an untouched editor takes the new text; an editor with
// typed text keeps it and gets `data-conflict`.
import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import type Owner from '@ember/owner'
import { on } from '@ember/modifier'
import is from '@sindresorhus/is'
import type { ComponentLike } from '@glint/template'
import type { SheetSurface } from './surface.ts'

export interface SheetEditorSignature {
  Element: HTMLInputElement | HTMLSelectElement
  Args: {
    id?: string
    /** The accessible name from the grid: the column header. The editor uses the cell address. */
    label?: string
    name?: string
    type?: string
    value?: unknown
    onChange?: (value: unknown) => void
    invalid?: boolean
    options?: readonly unknown[]
  }
}

const textOf = (value: unknown) =>
  is.string(value) ? value : is.nullOrUndefined(value) ? '' : String(value)

const isSelected = (option: string, value: unknown) => option === textOf(value)

abstract class SheetEditor extends Component<SheetEditorSignature> {
  abstract readonly surface: SheetSurface
  /** The edited cell: the active cell when the edit opened. The subclass sets it. */
  cell: { sheet: string; row: string; col: string } | null = null
  /** The cell text in the model that the editor started from. */
  base = ''
  /** Another user changed the cell after the user typed. */
  @tracked conflict = false

  get options() {
    const cell = this.cell
    return cell ? this.surface.listOptions(cell.row, cell.col) : undefined
  }

  willDestroy() {
    super.willDestroy()
    if (this.surface.editor === this) this.surface.editor = null
    this.surface.editing(null)
  }

  /** The surface calls this after the ops of another user. */
  remoteChange(): void {
    const cell = this.cell
    const { workbook } = this.surface
    // Not the sheet on the page: a tab can change it. Another user can also remove the sheet.
    if (!cell || !workbook.sheets.some(sheet => sheet.id === cell.sheet)) return
    const now = workbook.formulaText(cell.sheet, cell.row, cell.col)
    if (now === this.base) return
    const untouched = this.text === this.base
    this.base = now
    if (untouched) {
      this.args.onChange?.(now)
      return
    }
    this.conflict = true
    this.surface.message = this.surface.locale().t('sheet.remoteChange', {
      cell: this.surface.address(cell.row, cell.col),
    })
  }

  get text() {
    return textOf(this.args.value)
  }

  /** The accessible name: the A1 address of the edited cell, for example `B3`. */
  get label() {
    const cell = this.cell
    return cell ? this.surface.address(cell.row, cell.col) : this.args.label
  }

  change = (event: Event) => {
    const target = event.target
    if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) {
      this.args.onChange?.(target.value)
    }
  }

  <template>
    {{#if this.options}}
      <select
        class='lt-sheet-input'
        id={{@id}}
        aria-invalid={{if @invalid 'true'}}
        ...attributes
        aria-label={{this.label}}
        {{on 'change' this.change}}
      >
        {{#each this.options as |choice|}}
          <option value={{choice}} selected={{isSelected choice @value}}>{{choice}}</option>
        {{/each}}
      </select>
    {{else}}
      <input
        class='lt-sheet-input'
        id={{@id}}
        value={{this.text}}
        spellcheck='false'
        autocomplete='off'
        aria-invalid={{if @invalid 'true'}}
        data-conflict={{if this.conflict 'true'}}
        ...attributes
        aria-label={{this.label}}
        {{on 'input' this.change}}
      />
    {{/if}}
  </template>
}

/** The editor class of one surface: it reads the edited cell and the list options there. */
export function editorFor(surface: SheetSurface): ComponentLike<SheetEditorSignature> {
  return class extends SheetEditor {
    readonly surface = surface
    constructor(owner: Owner, args: SheetEditorSignature['Args']) {
      super(owner, args)
      const a = surface.active
      this.cell = a && { sheet: surface.sheetId, row: a.rowId, col: a.columnId }
      if (this.cell) {
        const { sheet, row, col } = this.cell
        this.base = surface.workbook.formulaText(sheet, row, col)
      }
      surface.editor = this
      surface.editing(this.cell)
    }
  }
}
