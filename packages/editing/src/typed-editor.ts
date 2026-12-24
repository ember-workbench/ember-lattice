// The default editor of a typed column: a column with `meta.columnType` (from
// `@ember-lattice/column-types` `columnType()`) and `meta.lattice.editable`. The type is read
// structurally: the editing package does not import the column types package.
import is from '@sindresorhus/is'
import type { ControlComponent, ControlName } from '@ember-formwright/ember'
import type { GridColumn } from '@ember-lattice/ember'

/** The part of a column type that editing reads. */
export interface EditColumnType {
  readonly name: string
  format(value: unknown, locale?: string): string
  /** Reads a value from text. Bad text gives `undefined`. */
  parse?(text: string, locale?: string): unknown
  /** Text of the value that is the same in all locales: ISO text for a date. */
  plain?(value: unknown): string
  /** All the values of a closed type (an enum), in order. */
  values?(): readonly unknown[]
}

/** The Formwright control of each type name. Other types have no default editor. */
const TYPE_EDITORS: Record<string, ControlName> = {
  text: 'input',
  email: 'email',
  number: 'number',
  date: 'date',
  datetime: 'datetime',
  boolean: 'checkbox',
  enum: 'select',
  // Value objects (Millwork): a text input with the plain text, read back through the type.
  money: 'input',
  decimal: 'input',
  percent: 'input',
}

/** The length of the plain text that each control takes: ISO text for the date controls. */
const PLAIN_LENGTH: Record<string, number | undefined> = {
  date: 10,
  datetime: 16,
  money: undefined,
  decimal: undefined,
  percent: undefined,
}

const PLAIN_NUMBER = /^\s*-?\d*(\.\d*)?\s*$/

export const columnTypeOf = (column: GridColumn): EditColumnType | undefined =>
  column.columnDef.meta?.columnType

/** The editor of a column: `meta.lattice.editor`, else the editor of its type when editable. */
export function editorOf(column: GridColumn): ControlName | ControlComponent | undefined {
  const meta = column.columnDef.meta?.lattice
  if (meta?.editor !== undefined) return meta.editor
  const type = columnTypeOf(column)
  return meta?.editable && type ? TYPE_EDITORS[type.name] : undefined
}

/**
 * A text (a typed key, a paste) as a value: `meta.lattice.parse`, else the type parse. Text that
 * the type does not read stays text, as with no parse, so the schema can report it.
 */
export function parserOf(
  column: GridColumn,
  locale?: string,
): ((text: string) => unknown) | undefined {
  const parse = column.columnDef.meta?.lattice?.parse
  if (parse) return parse
  const type = columnTypeOf(column)
  return type?.parse && ((text: string) => type.parse!(text, locale) ?? text)
}

/**
 * The value for the control: the plain text of a date (ISO text) or of a value object (money,
 * decimal, percent). Other values, and text, go to the control as they are.
 */
export function toControl(column: GridColumn, value: unknown): unknown {
  const type = columnTypeOf(column)
  if (!type?.plain || !(type.name in PLAIN_LENGTH)) return value
  if (is.nullOrUndefined(value) || is.string(value)) return value
  return type.plain(value).slice(0, PLAIN_LENGTH[type.name])
}

/**
 * The value from the control. Text from a plain-text control reads through the type parse when
 * the row value is not text: the data keeps its form. Text that does not read stays text.
 */
export function fromControl(
  column: GridColumn,
  rowValue: unknown,
  value: unknown,
  locale?: string,
): unknown {
  const type = columnTypeOf(column)
  if (!type?.parse || !(type.name in PLAIN_LENGTH)) return value
  if (!is.string(value) || is.string(rowValue)) return value
  // The control starts with the plain text, `1234.5` in each locale. In `de-DE` that text reads as
  // 12345, so only a text in a different form reads in the locale of the user.
  return type.parse(value, PLAIN_NUMBER.test(value) ? 'en-US' : locale) ?? value
}
