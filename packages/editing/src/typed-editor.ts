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

/** The controls that take a number and not text. */
const NUMBER_CONTROLS: ReadonlySet<string> = new Set(['number', 'range', 'currency'])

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

const decimalSign = (locale?: string) =>
  new Intl.NumberFormat(locale).formatToParts(0.5).find(p => p.type === 'decimal')?.value ?? '.'

/**
 * The plain text of an amount with the decimal sign of the locale: `1234,5` in `de-DE`, because
 * `1234.5` reads as 12345 there. Only a type that reads nothing but its plain text keeps the point.
 */
function amountText(type: EditColumnType, plain: string, locale?: string): string {
  if (!type.parse || !plain.includes('.')) return plain
  const reads = (text: string) => {
    const value = type.parse!(text, locale)
    return !is.nullOrUndefined(value) && Number(type.plain!(value)) === Number(plain)
  }
  const text = plain.replace('.', decimalSign(locale))
  return !reads(text) && reads(plain) ? plain : text
}

/**
 * The value for the control: the plain text of a date (ISO text) or of a value object (money,
 * decimal, percent) in the locale. Other values, and text, go to the control as they are. A number
 * control reads only the plain number.
 */
export function toControl(column: GridColumn, value: unknown, locale?: string): unknown {
  const type = columnTypeOf(column)
  if (!type?.plain || !(type.name in PLAIN_LENGTH)) return value
  if (is.nullOrUndefined(value) || is.string(value)) return value
  const plain = type.plain(value)
  const length = PLAIN_LENGTH[type.name]
  if (length !== undefined) return plain.slice(0, length)
  const editor = editorOf(column)
  return is.string(editor) && NUMBER_CONTROLS.has(editor) ? plain : amountText(type, plain, locale)
}

/**
 * The value from the control. Text from a plain-text control reads through the type parse, in the
 * locale, when the row value is not text: the data keeps its form. Text that does not read stays
 * text.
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
  return type.parse(value, locale) ?? value
}
