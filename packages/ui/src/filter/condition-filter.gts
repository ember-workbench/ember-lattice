// The text, number and date filters: one condition (an op and a value) on one column. The
// filter value is a protocol `FilterNode`.
import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import type { TOC } from '@ember/component/template-only'
import is from '@sindresorhus/is'
import { asInput } from '@ember-joinery/ember/components/input'
import NativeSelect from '@ember-joinery/ember/components/native-select'
import type { LatticeLocale, LatticeLocaleKey } from '@ember-lattice/core'
import type { FilterNode, Scalar } from '@ember-lattice/protocol'
import { LocalInput } from './local-input.ts'
import { localeOf } from '../locale.ts'
import type { LocaleArgs } from '../locale.ts'
import { columnTypeOf, filterKind, headerText } from '../types.ts'
import type { FilterKind, UiColumn, UiColumnType } from '../types.ts'

export type ConditionKind = Exclude<FilterKind, 'set'>

const NUMBER_OPS = ['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'between', 'blank', 'notBlank']

/** The ops of each kind. `notContains` is `not` around `contains`. */
export const CONDITION_OPS: Record<ConditionKind, readonly string[]> = {
  text: ['contains', 'notContains', 'eq', 'ne', 'startsWith', 'endsWith', 'blank', 'notBlank'],
  number: NUMBER_OPS,
  bigint: NUMBER_OPS,
  date: ['eq', 'ne', 'lt', 'gt', 'gte', 'between', 'blank', 'notBlank'],
}

export interface Condition {
  op: string
  value: string
  to: string
}

const NO_VALUE = new Set(['blank', 'notBlank'])

/** The locale key of each op that one condition can hold. */
const OP_KEYS: Readonly<Record<string, LatticeLocaleKey>> = {
  contains: 'ui.filter.op.contains',
  notContains: 'ui.filter.op.notContains',
  eq: 'ui.filter.op.eq',
  ne: 'ui.filter.op.ne',
  startsWith: 'ui.filter.op.startsWith',
  endsWith: 'ui.filter.op.endsWith',
  lt: 'ui.filter.op.lt',
  lte: 'ui.filter.op.lte',
  gt: 'ui.filter.op.gt',
  gte: 'ui.filter.op.gte',
  between: 'ui.filter.op.between',
  blank: 'ui.filter.op.blank',
  notBlank: 'ui.filter.op.notBlank',
}

/** A date op has its own words: "On", "Before", "After". */
const DATE_OP_KEYS: Readonly<Record<string, LatticeLocaleKey>> = {
  eq: 'ui.filter.dateOp.eq',
  ne: 'ui.filter.dateOp.ne',
  lt: 'ui.filter.dateOp.lt',
  gt: 'ui.filter.dateOp.gt',
  gte: 'ui.filter.dateOp.gte',
}

/** The label of an op of a kind, in the locale. */
export function conditionOpLabel(l: LatticeLocale, kind: ConditionKind, op: string): string {
  const key = (kind === 'date' ? DATE_OP_KEYS[op] : undefined) ?? OP_KEYS[op]
  return key ? l.t(key) : op
}

/** The ops of a column type that one condition can hold: the list ops (`in`) are left out. */
export function typeOps(type: UiColumnType): readonly string[] {
  return (type.filterOps ?? []).filter(op => op in OP_KEYS)
}

/** Integer text, with no other characters. `BigInt()` throws on other text. */
const INTEGER = /^[-+]?\d+$/

/**
 * The value of an input, in the type of the column. `undefined` when it is not complete or not
 * valid. A BigInt value is its decimal text: the protocol values have no `bigint`.
 */
export function parseValue(kind: ConditionKind, text: string): Scalar | undefined {
  const trimmed = text.trim()
  if (trimmed === '') return undefined
  if (kind === 'bigint') return INTEGER.test(trimmed) ? BigInt(trimmed).toString() : undefined
  if (kind !== 'number') return text
  const n = Number(text)
  return Number.isFinite(n) ? n : undefined
}

const isScalar = (value: unknown): value is Scalar =>
  is.string(value) || is.number(value) || is.boolean(value)

/**
 * The value of an input through a column type `parse`. A value that is not a protocol scalar
 * (a `Date`, a Millwork value, an enum) is the text: a typed filter parses a text operand.
 */
export function parseTyped(type: UiColumnType, text: string, locale?: string): Scalar | undefined {
  const trimmed = text.trim()
  if (trimmed === '' || !type.parse) return undefined
  const value = type.parse(trimmed, locale)
  if (is.nullOrUndefined(value)) return undefined
  if (is.bigint(value)) return value.toString()
  return isScalar(value) ? value : trimmed
}

/**
 * The parse of an input: through the column type when it has a `parse` (in `locale`), else by
 * the kind.
 */
export const valueParser =
  (kind: ConditionKind, type: UiColumnType | undefined, locale?: string) =>
  (text: string): Scalar | undefined =>
    type?.parse ? parseTyped(type, text, locale) : parseValue(kind, text)

/** The `FilterNode` of a condition, or `undefined` when the condition is not complete. */
export function conditionNode(
  column: string,
  kind: ConditionKind,
  c: Condition,
  parse: (text: string) => Scalar | undefined = text => parseValue(kind, text),
): FilterNode | undefined {
  if (c.op === 'blank' || c.op === 'notBlank') return { column, op: c.op }
  const value = parse(c.value)
  if (value === undefined) return undefined
  if (c.op === 'between') {
    const to = parse(c.to)
    return to === undefined ? undefined : { column, op: 'between', value: [value, to] }
  }
  if (c.op === 'notContains') return { op: 'not', node: { column, op: 'contains', value } }
  return { column, op: c.op, value } as FilterNode
}

/** The condition of a `FilterNode`, or `undefined` when the node is not one condition. */
export function nodeCondition(node: unknown): Condition | undefined {
  if (!is.plainObject(node)) return undefined
  const n = node as FilterNode
  if (n.op === 'not') return notContains(nodeCondition(n.node))
  if (NO_VALUE.has(n.op)) return { op: n.op, value: '', to: '' }
  if (!('value' in n)) return undefined
  return is.array(n.value)
    ? rangeCondition(n.op, n.value)
    : { op: n.op, value: String(n.value), to: '' }
}

const rangeCondition = (op: string, [from, to]: readonly unknown[]): Condition | undefined =>
  op === 'between' || op === 'inRange'
    ? { op: 'between', value: String(from), to: String(to) }
    : undefined

const notContains = (inner: Condition | undefined): Condition | undefined =>
  inner?.op === 'contains' ? { ...inner, op: 'notContains' } : undefined

export interface ConditionFilterSignature {
  Element: HTMLDivElement
  Args: LocaleArgs & {
    column: UiColumn
    /** Default: the column's `meta.latticeUi.filter`. */
    kind?: ConditionKind
    /** With `@onChange`: the filter value. Else the column filter value is used. */
    value?: FilterNode
    onChange?: (node: FilterNode | undefined) => void
  }
}

/** A filter of one kind: the args of `ConditionFilter` with no `@kind`. */
export interface KindFilterSignature {
  Element: HTMLDivElement
  Args: Omit<ConditionFilterSignature['Args'], 'kind'>
}

export class ConditionFilter extends Component<ConditionFilterSignature> {
  // The local condition keeps an incomplete input (for example a range with one end).
  @tracked private local: LocalInput<Condition> | undefined

  get l() {
    return localeOf(this, this.args.localeText, this.args.locale)
  }

  get kind(): ConditionKind {
    const kind = this.args.kind ?? filterKind(this.args.column)
    return kind === 'set' ? 'text' : kind
  }

  /** The column type, when no `@kind` is given. */
  get type(): UiColumnType | undefined {
    return this.args.kind ? undefined : columnTypeOf(this.args.column)
  }

  get ops() {
    const type = this.type
    return type?.filterOps ? typeOps(type) : CONDITION_OPS[this.kind]
  }

  parse = (text: string): Scalar | undefined =>
    valueParser(this.kind, this.type, this.l.locale)(text)

  /** True when an input has text that does not read as a value. */
  invalid = (text: string) => text.trim() !== '' && this.parse(text) === undefined

  get current(): FilterNode | undefined {
    return this.args.onChange
      ? this.args.value
      : (this.args.column.getFilterValue?.() as FilterNode | undefined)
  }

  get condition(): Condition {
    const current = this.current
    if (this.local && !this.local.isOver(current)) return this.local.input
    return nodeCondition(current) ?? { op: this.ops[0]!, value: '', to: '' }
  }

  get options() {
    const l = this.l
    return this.ops.map(value => ({ value, label: conditionOpLabel(l, this.kind, value) }))
  }

  get hasValue() {
    return !NO_VALUE.has(this.condition.op)
  }

  get isRange() {
    return this.condition.op === 'between'
  }

  /** A typed number takes locale text (`1,500`), so its input is a text input. */
  get inputType() {
    if (this.kind === 'date') return 'date'
    return this.kind === 'number' && !this.type?.parse ? 'number' : 'text'
  }

  get inputMode() {
    return this.kind === 'bigint' ? 'numeric' : this.kind === 'number' ? 'decimal' : undefined
  }

  get label() {
    return this.l.t('ui.filter.label', { column: headerText(this.args.column) })
  }

  private write(next: Condition) {
    const node = conditionNode(this.args.column.id, this.kind, next, this.parse)
    this.local = new LocalInput(next, node)
    if (this.args.onChange) this.args.onChange(node)
    else this.args.column.setFilterValue?.(node)
  }

  onOp = (op: string) => {
    this.write({ ...this.condition, op })
  }

  onValue = (event: Event) => {
    this.write({ ...this.condition, value: (event.target as HTMLInputElement).value })
  }

  onTo = (event: Event) => {
    this.write({ ...this.condition, to: (event.target as HTMLInputElement).value })
  }

  <template>
    <div class='lt-filter lt-condition-filter' role='group' aria-label={{this.label}} ...attributes>
      <NativeSelect
        class='lt-filter-op'
        @value={{this.condition.op}}
        @onValueChange={{this.onOp}}
        aria-label={{this.l.t 'ui.filter.condition'}}
        as |s|
      >
        {{#each this.options as |o|}}
          <s.Option @value={{o.value}}>{{o.label}}</s.Option>
        {{/each}}
      </NativeSelect>
      {{#if this.hasValue}}
        <input
          class='lt-filter-value'
          type={{this.inputType}}
          inputmode={{this.inputMode}}
          aria-label={{this.l.t 'ui.filter.value'}}
          aria-invalid={{if (this.invalid this.condition.value) 'true'}}
          value={{this.condition.value}}
          {{asInput}}
          {{on 'input' this.onValue}}
        />
        {{#if this.isRange}}
          <input
            class='lt-filter-value'
            type={{this.inputType}}
            inputmode={{this.inputMode}}
            aria-label={{this.l.t 'ui.filter.valueTo'}}
            aria-invalid={{if (this.invalid this.condition.to) 'true'}}
            value={{this.condition.to}}
            {{asInput}}
            {{on 'input' this.onTo}}
          />
        {{/if}}
      {{/if}}
    </div>
  </template>
}

export const TextFilter: TOC<KindFilterSignature> = <template>
  <ConditionFilter
    @column={{@column}}
    @kind='text'
    @value={{@value}}
    @onChange={{@onChange}}
    @localeText={{@localeText}}
    @locale={{@locale}}
    ...attributes
  />
</template>

export const NumberFilter: TOC<KindFilterSignature> = <template>
  <ConditionFilter
    @column={{@column}}
    @kind='number'
    @value={{@value}}
    @onChange={{@onChange}}
    @localeText={{@localeText}}
    @locale={{@locale}}
    ...attributes
  />
</template>

export const DateFilter: TOC<KindFilterSignature> = <template>
  <ConditionFilter
    @column={{@column}}
    @kind='date'
    @value={{@value}}
    @onChange={{@onChange}}
    @localeText={{@localeText}}
    @locale={{@locale}}
    ...attributes
  />
</template>
