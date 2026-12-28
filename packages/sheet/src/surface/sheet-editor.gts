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
import { FormulaField, FormulaHint } from './formula-field.gts'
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
    // The formula bar can have the edit now, with the lock.
    if (this.surface.editor !== this) return
    this.surface.editor = null
    this.surface.editing(null)
  }

  /** The surface calls this after the ops of another user. */
  remoteChange(): void {
    // The cell has its own sheet: a tab can change the sheet on the page.
    const cell = this.cell
    const now = cell && this.surface.changedText(cell, this.base)
    if (!cell || now === null) return
    const untouched = this.text === this.base
    this.base = now
    if (untouched) {
      this.args.onChange?.(now)
      return
    }
    this.conflict = true
    this.surface.sayRemoteChange(cell)
  }

  get text() {
    return textOf(this.args.value)
  }

  /** The accessible name: the A1 address of the edited cell, for example `B3`. */
  get label() {
    const cell = this.cell
    return cell ? this.surface.address(cell.row, cell.col) : this.args.label
  }

  get entry() {
    return this.surface.entry
  }

  onInput = (event: Event) => {
    this.change(event)
    this.entry?.onTyped(event)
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
    {{else if this.entry}}
      <FormulaField
        class='lt-sheet-input'
        id={{@id}}
        aria-invalid={{if @invalid 'true'}}
        aria-describedby={{this.entry.helpIds}}
        data-conflict={{if this.conflict 'true'}}
        ...attributes
        aria-label={{this.label}}
        @entry={{this.entry}}
        @isOpen={{true}}
        @value={{this.text}}
        {{on 'input' this.onInput}}
        {{on 'keydown' this.entry.onCellKey}}
      ><FormulaHint @entry={{this.entry}} /></FormulaField>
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
