// The set filter: the faceted unique values of a column, with counts, a search and "Select all".
// The values are a `LatticeList` listbox, so a long list is virtualized. The APG listbox pattern
// puts `aria-selected` on each option: an option holds no checkbox (axe: nested-interactive).
import Component from '@glimmer/component'
import { cached, tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import is from '@sindresorhus/is'
import { Minus } from 'lucide'
import Checkbox from '@ember-joinery/ember/components/checkbox'
import { asInput } from '@ember-joinery/ember/components/input'
import type { CheckedState } from '@ember-joinery/primitives'
import { DEFAULT_LOCALE_TEXT } from '@ember-lattice/core'
import { LatticeList } from '@ember-lattice/ember'
import type { FilterNode, Scalar } from '@ember-lattice/protocol'
import { toProtocol } from './protocol-value.ts'
import { columnTypeOf, headerText } from '../types.ts'
import { localeOf } from '../locale.ts'
import type { LocaleArgs } from '../locale.ts'
import type { UiColumn } from '../types.ts'

/** The ID of the blank values (null, undefined and the empty string). */
export const BLANK_ID = '__blank__'

export interface SetEntry {
  id: string
  label: string
  value: Scalar | null
  count: number
}

const isBlank = (v: unknown) => is.nullOrUndefined(v) || v === ''

/**
 * The entries of a faceted values map: blanks first, then by label. `format` gives the text of a
 * value that is not a scalar (an enum, for example): the text is its ID, its label and its value.
 * Without it, a `Date` has the ISO text of the protocol.
 */
export function setEntries(
  facets: Map<unknown, number>,
  format?: (value: unknown) => string,
  blanks: string = DEFAULT_LOCALE_TEXT['ui.filter.blanks'],
): SetEntry[] {
  const byId = new Map<string, SetEntry>()
  for (const [raw, count] of facets) {
    const value = format && is.object(raw) ? format(raw) : toProtocol(raw)
    const id = isBlank(value) ? BLANK_ID : String(value)
    const entry = byId.get(id)
    if (entry) entry.count += count
    else
      byId.set(id, {
        id,
        label: id === BLANK_ID ? blanks : String(value),
        value: id === BLANK_ID ? null : (value as Scalar),
        count,
      })
  }
  return [...byId.values()].sort(blanksFirst)
}

function blanksFirst(a: SetEntry, b: SetEntry): number {
  if (a.id === BLANK_ID) return -1
  return b.id === BLANK_ID ? 1 : a.label.localeCompare(b.label)
}

/** The filter of the selected entries: `in`, plus `blank` when the blanks are selected. */
export function setNode(column: string, selected: SetEntry[]): FilterNode {
  const values = selected.filter(e => e.id !== BLANK_ID).map(e => e.value as Scalar)
  const leaf: FilterNode = { column, op: 'in', value: values }
  if (!selected.some(e => e.id === BLANK_ID)) return leaf
  if (values.length === 0) return { column, op: 'blank' }
  return { op: 'or', nodes: [leaf, { column, op: 'blank' }] }
}

/** The selected IDs of a set filter node, or `undefined` when it is not a set node. */
export function nodeSelection(node: unknown): Set<string> | undefined {
  if (!is.plainObject(node)) return undefined
  const n = node as FilterNode
  if (n.op === 'in') return new Set(n.value.map(String))
  if (n.op === 'blank') return new Set([BLANK_ID])
  if (n.op === 'or' && n.nodes.length === 2 && n.nodes[1]!.op === 'blank') {
    const ids = nodeSelection(n.nodes[0])
    return ids && new Set([...ids, BLANK_ID])
  }
  return undefined
}

const entryId = (entry: SetEntry) => entry.id

export interface SetFilterSignature {
  Element: HTMLDivElement
  Args: LocaleArgs & {
    column: UiColumn
    /** With `@onChange`: the filter value. Else the column filter value is used. */
    value?: FilterNode
    onChange?: (node: FilterNode | undefined) => void
  }
}

export class SetFilter extends Component<SetFilterSignature> {
  @tracked search = ''

  get l() {
    return localeOf(this, this.args.localeText, this.args.locale)
  }

  @cached get entries(): SetEntry[] {
    const type = columnTypeOf(this.args.column)
    const l = this.l
    return setEntries(
      this.args.column.getFacetedUniqueValues?.() ?? new Map(),
      type && (value => type.format(value, l.locale)),
      l.t('ui.filter.blanks'),
    )
  }

  get visible(): SetEntry[] {
    const q = this.search.trim().toLowerCase()
    return q ? this.entries.filter(e => e.label.toLowerCase().includes(q)) : this.entries
  }

  get current(): unknown {
    return this.args.onChange ? this.args.value : this.args.column.getFilterValue?.()
  }

  /** The selected IDs. No filter: all are selected. */
  get selection(): Set<string> {
    return nodeSelection(this.current) ?? new Set(this.entries.map(entryId))
  }

  get allState(): CheckedState {
    const selected = this.visible.filter(e => this.selection.has(e.id)).length
    if (selected === 0) return false
    return selected === this.visible.length || 'indeterminate'
  }

  get label() {
    return this.l.t('ui.filter.label', { column: headerText(this.args.column) })
  }

  private write(selection: Set<string>) {
    const all = this.entries.every(e => selection.has(e.id))
    const node = all
      ? undefined
      : setNode(
          this.args.column.id,
          this.entries.filter(e => selection.has(e.id)),
        )
    if (this.args.onChange) this.args.onChange(node)
    else this.args.column.setFilterValue?.(node)
  }

  onSelectionChange = (selection: Set<string>) => this.write(selection)

  /** "Select all" applies to the visible values, as the search shows them. */
  onAll = (checked: CheckedState) => {
    const next = new Set(this.selection)
    for (const e of this.visible) {
      if (checked === true) next.add(e.id)
      else next.delete(e.id)
    }
    this.write(next)
  }

  onSearch = (event: Event) => {
    this.search = (event.target as HTMLInputElement).value
  }

  <template>
    <div class='lt-filter lt-set-filter' role='group' aria-label={{this.label}} ...attributes>
      <input
        class='lt-filter-search'
        type='search'
        aria-label={{this.l.t 'ui.filter.searchValues'}}
        placeholder={{this.l.t 'ui.filter.searchPlaceholder'}}
        value={{this.search}}
        {{asInput}}
        {{on 'input' this.onSearch}}
      />
      <label class='lt-set-filter-all'>
        <Checkbox
          @checked={{this.allState}}
          @onCheckedChange={{this.onAll}}
          @indeterminateIcon={{Minus}}
          aria-label={{this.l.t 'ui.filter.selectAll'}}
        />
        <span aria-hidden='true'>{{this.l.t 'ui.filter.selectAll'}}</span>
      </label>
      <LatticeList
        class='lt-set-filter-list'
        @items={{this.visible}}
        @label={{this.l.t 'ui.filter.values'}}
        @role='listbox'
        @multiselect={{true}}
        @getItemId={{entryId}}
        @estimateSize={{28}}
        @selection={{this.selection}}
        @onSelectionChange={{this.onSelectionChange}}
        as |entry|
      >
        <span class='lt-set-filter-value'>{{entry.label}}</span>
        <span class='lt-set-filter-count'>({{entry.count}})</span>
      </LatticeList>
    </div>
  </template>
}
