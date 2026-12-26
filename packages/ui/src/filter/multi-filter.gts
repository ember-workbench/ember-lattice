// The multi filter: a condition filter and a set filter on one column, joined with `and` (or
// `or`). Each part keeps its own node; the column filter is the join of the parts that are set.
import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import is from '@sindresorhus/is'
import type { FilterNode } from '@ember-lattice/protocol'
import { ConditionFilter, nodeCondition } from './condition-filter.gts'
import { LocalInput } from './local-input.ts'
import { SetFilter, nodeSelection } from './set-filter.gts'
import { headerText } from '../types.ts'
import type { UiColumn } from '../types.ts'
import { localeOf } from '../locale.ts'
import type { LocaleArgs } from '../locale.ts'

interface Parts {
  condition?: FilterNode
  set?: FilterNode
}

/** The parts of a column filter that `write` made. */
function splitParts(value: unknown): Parts {
  if (!is.plainObject(value)) return {}
  const node = value as FilterNode
  if (nodeSelection(node)) return { set: node }
  if (nodeCondition(node)) return { condition: node }
  if ((node.op !== 'and' && node.op !== 'or') || node.nodes.length !== 2) return {}
  const [condition, set] = node.nodes
  return nodeCondition(condition) && nodeSelection(set) ? { condition, set } : {}
}

export interface MultiFilterSignature {
  Element: HTMLDivElement
  Args: LocaleArgs & {
    column: UiColumn
    /** How the parts join. Default: `and`. */
    join?: 'and' | 'or'
  }
}

export class MultiFilter extends Component<MultiFilterSignature> {
  @tracked private local: LocalInput<Parts> | undefined

  get parts(): Parts {
    const current = this.args.column.getFilterValue?.()
    if (this.local && !this.local.isOver(current)) return this.local.input
    return splitParts(current)
  }

  get l() {
    return localeOf(this, this.args.localeText, this.args.locale)
  }

  get label() {
    return this.l.t('ui.filter.label', { column: headerText(this.args.column) })
  }

  get conditionLabel() {
    return this.l.t('ui.filter.conditionPart', { column: headerText(this.args.column) })
  }

  get valuesLabel() {
    return this.l.t('ui.filter.valuesPart', { column: headerText(this.args.column) })
  }

  private write(parts: Parts) {
    const nodes = [parts.condition, parts.set].filter((n): n is FilterNode => n !== undefined)
    const node = nodes.length > 1 ? { op: this.args.join ?? 'and', nodes } : nodes[0]
    this.local = new LocalInput(parts, node)
    this.args.column.setFilterValue?.(node)
  }

  onCondition = (node: FilterNode | undefined) => {
    this.write({ ...this.parts, condition: node })
  }

  onSet = (node: FilterNode | undefined) => {
    this.write({ ...this.parts, set: node })
  }

  <template>
    <div class='lt-filter lt-multi-filter' role='group' aria-label={{this.label}} ...attributes>
      <ConditionFilter
        @column={{@column}}
        @kind='text'
        @value={{this.parts.condition}}
        @onChange={{this.onCondition}}
        @localeText={{@localeText}}
        @locale={{@locale}}
        aria-label={{this.conditionLabel}}
      />
      <SetFilter
        @column={{@column}}
        @value={{this.parts.set}}
        @onChange={{this.onSet}}
        @localeText={{@localeText}}
        @locale={{@locale}}
        aria-label={{this.valuesLabel}}
      />
    </div>
  </template>
}
