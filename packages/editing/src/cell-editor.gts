// The cell editor: the Formwright control of the column (`meta.lattice.editor`), a control name
// or a component with the Formwright `ControlSignature`. An editable typed column with no editor
// gets the control of its type (`typed-editor.ts`).
import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import is from '@sindresorhus/is'
import { getOwner } from '@ember/owner'
import { lookupControl } from '@ember-formwright/ember'
import { latticeLocale } from '@ember-lattice/core'
import type { EditCell } from './controller.ts'
import { columnTypeOf, editorOf, fromControl, toControl } from './typed-editor.ts'

/** The args that the grid gives its editor (the grid `GridEditorSignature`). */
export interface CellEditorSignature {
  Args: {
    cell: EditCell
    id: string
    label: string
    value: unknown
    onChange: (value: unknown) => void
    invalid: boolean
  }
}

export default class CellEditor extends Component<CellEditorSignature> {
  /** The last value from the control, and the draft that it gave. */
  @tracked private typed?: { control: unknown; draft: unknown }

  get meta() {
    return this.args.cell.column.columnDef.meta?.lattice
  }

  get editor() {
    return editorOf(this.args.cell.column)
  }

  get Control() {
    const editor = this.editor
    return is.string(editor) ? lookupControl(editor) : editor
  }

  /** The control name: Formwright controls such as `input` read their kind from it. */
  get type() {
    const editor = this.editor
    return is.string(editor) ? editor : 'custom'
  }

  get columnType() {
    return columnTypeOf(this.args.cell.column)
  }

  /** `meta.lattice.options`, else the values of a closed type (an enum). */
  get options() {
    return this.meta?.options ?? this.columnType?.values?.()
  }

  get locale() {
    return latticeLocale(getOwner(this)).locale
  }

  /** The label of an option of a closed type: the type format. */
  get optionLabel() {
    const type = this.columnType
    const locale = this.locale
    return type?.values ? (option: unknown) => type.format(option, locale) : undefined
  }

  get value() {
    const { cell, value } = this.args
    // The plain text of the draft is not the text that the user types: for `1.234,` in `de-DE` it
    // is `1234`, and the next key would go after that.
    if (this.typed && Object.is(this.typed.draft, value)) return this.typed.control
    return toControl(cell.column, value, this.locale)
  }

  onChange = (value: unknown) => {
    const { column, row } = this.args.cell
    const draft = fromControl(column, row.getValue(column.id), value, this.locale)
    this.typed = { control: value, draft }
    this.args.onChange(draft)
  }

  <template>
    {{#if this.Control}}
      <this.Control
        @id={{@id}}
        @name={{@id}}
        @label={{@label}}
        @type={{this.type}}
        @value={{this.value}}
        @onChange={{this.onChange}}
        @invalid={{@invalid}}
        @options={{this.options}}
        @optionLabel={{this.optionLabel}}
        @search={{this.meta.search}}
        @item={{this.meta.optionComponent}}
        aria-label={{@label}}
      />
    {{/if}}
  </template>
}
