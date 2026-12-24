// The floating filter: one input for a column, for a header row below the column headers. Text
// columns get `contains`. Number and date columns take an op prefix: `= 5`, `>= 5`, `< 2024-01-31`.
// It shows the current column filter, when the filter is one condition. A column with
// `meta.columnType` reads the value through the type `parse`.
import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { asInput } from '@ember-joinery/ember/components/input'
import type { FilterNode } from '@ember-lattice/protocol'
import { conditionNode, nodeCondition, valueParser } from './condition-filter.gts'
import { LocalInput } from './local-input.ts'
import { columnTypeOf, filterKind, headerText } from '../types.ts'
import type { UiColumn } from '../types.ts'
import { localeOf } from '../locale.ts'
import type { LocaleArgs } from '../locale.ts'

const SYMBOLS: ReadonlyArray<[symbol: string, op: string]> = [
  ['>=', 'gte'],
  ['<=', 'lte'],
  ['!=', 'ne'],
  ['=', 'eq'],
  ['>', 'gt'],
  ['<', 'lt'],
]

/**
 * The `FilterNode` of a floating filter text, or `undefined` for an empty or bad text. A typed
 * column reads the value in `locale`.
 */
export function parseFloating(
  column: UiColumn,
  text: string,
  locale?: string,
): FilterNode | undefined {
  const kind = filterKind(column)
  const trimmed = text.trim()
  if (kind === 'text' || kind === 'set') {
    return conditionNode(column.id, 'text', { op: 'contains', value: trimmed, to: '' })
  }
  const [symbol, op] = SYMBOLS.find(([s]) => trimmed.startsWith(s)) ?? ['', 'eq']
  const value = trimmed.slice(symbol.length)
  return conditionNode(
    column.id,
    kind,
    { op, value, to: '' },
    valueParser(kind, columnTypeOf(column), locale),
  )
}

/** The text of a filter node, as the floating filter shows it. */
export function floatingText(column: UiColumn, node: unknown): string {
  const c = nodeCondition(node)
  if (!c) return ''
  const kind = filterKind(column)
  if ((kind === 'text' || kind === 'set') && c.op === 'contains') return c.value
  const symbol = SYMBOLS.find(([, op]) => op === c.op)?.[0]
  return symbol ? `${symbol} ${c.value}` : ''
}

export interface FloatingFilterSignature {
  Element: HTMLInputElement
  Args: LocaleArgs & { column: UiColumn }
}

export class FloatingFilter extends Component<FloatingFilterSignature> {
  @tracked private local: LocalInput<string> | undefined

  get l() {
    return localeOf(this, this.args.localeText, this.args.locale)
  }

  get text() {
    const current = this.args.column.getFilterValue?.()
    if (this.local && !this.local.isOver(current)) return this.local.input
    return floatingText(this.args.column, current)
  }

  get label() {
    return this.l.t('ui.filter.label', { column: headerText(this.args.column) })
  }

  onInput = (event: Event) => {
    const text = (event.target as HTMLInputElement).value
    const node = parseFloating(this.args.column, text, this.l.locale)
    this.local = new LocalInput(text, node)
    this.args.column.setFilterValue?.(node)
  }

  <template>
    <input
      class='lt-floating-filter'
      type='text'
      aria-label={{this.label}}
      value={{this.text}}
      {{asInput}}
      {{on 'input' this.onInput}}
      ...attributes
    />
  </template>
}
