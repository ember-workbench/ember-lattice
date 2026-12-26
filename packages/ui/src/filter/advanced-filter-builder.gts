// The advanced filter builder: AND and OR groups of conditions, nested up to 3 deep. "Apply"
// writes a protocol `FilterNode` to the table (`setAdvancedFilter`) and calls `@onApply`.
import { fn as partial } from '@ember/helper'
import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { X } from 'lucide'
import Button from '@ember-joinery/ember/components/button'
import Icon from '@ember-joinery/ember/components/icon'
import { asInput } from '@ember-joinery/ember/components/input'
import NativeSelect from '@ember-joinery/ember/components/native-select'
import type { FilterNode } from '@ember-lattice/protocol'
import {
  CONDITION_OPS,
  conditionNode,
  conditionOpLabel,
  nodeCondition,
} from './condition-filter.gts'
import type { ConditionKind } from './condition-filter.gts'
import { advancedFilter, setAdvancedFilter } from './filter-fns.ts'
import { sameFilter } from './local-input.ts'
import { filterKind, headerText } from '../types.ts'
import type { UiColumn, UiTable } from '../types.ts'
import { localeOf } from '../locale.ts'
import type { LocaleArgs } from '../locale.ts'

/** The deepest group level. The root group is level 1. */
export const MAX_DEPTH = 3

export class BuilderCondition {
  readonly kind = 'condition'
  @tracked column = ''
  @tracked op = ''
  @tracked value = ''
  @tracked to = ''
}

export class BuilderGroup {
  readonly kind = 'group'
  @tracked join: 'and' | 'or' = 'and'
  @tracked children: Array<BuilderGroup | BuilderCondition> = []
}

const conditionKind = (column: UiColumn | undefined): ConditionKind => {
  const kind = column ? filterKind(column) : 'text'
  return kind === 'set' ? 'text' : kind
}

/** The `FilterNode` of a group. Incomplete conditions and empty groups are left out. */
export function builderNode(
  group: BuilderGroup,
  columnOf: (id: string) => UiColumn | undefined,
): FilterNode | null {
  const nodes: FilterNode[] = []
  for (const child of group.children) {
    const node =
      child.kind === 'group'
        ? builderNode(child, columnOf)
        : conditionNode(child.column, conditionKind(columnOf(child.column)), child)
    if (node) nodes.push(node)
  }
  return nodes.length ? { op: group.join, nodes } : null
}

/** The editor part of a node, or undefined for a node that the builder cannot make (`in`). */
function builderPart(node: FilterNode): BuilderGroup | BuilderCondition | undefined {
  if (node.op === 'and' || node.op === 'or') {
    const children = node.nodes.map(builderPart)
    if (!children.every(child => child !== undefined)) return undefined
    const group = new BuilderGroup()
    group.join = node.op
    group.children = children
    return group
  }
  const c = nodeCondition(node)
  const leaf = node.op === 'not' ? node.node : node
  if (!c || !('column' in leaf)) return undefined
  return Object.assign(new BuilderCondition(), c, { column: leaf.column })
}

/** The root group of the filter of the table. An empty group when the builder cannot show it. */
function builderRoot(
  node: FilterNode | null,
  columnOf: (id: string) => UiColumn | undefined,
): BuilderGroup {
  if (!node) return new BuilderGroup()
  const root: FilterNode =
    node.op === 'and' || node.op === 'or' ? node : { op: 'and', nodes: [node] }
  const part = builderPart(root)
  const same = part instanceof BuilderGroup && sameFilter(builderNode(part, columnOf), root)
  return same ? part : new BuilderGroup()
}

const inc = (n: number) => n + 1
const asGroup = (c: BuilderGroup | BuilderCondition) => c as BuilderGroup
const asCondition = (c: BuilderGroup | BuilderCondition) => c as BuilderCondition

interface ConditionSignature {
  Args: LocaleArgs & {
    condition: BuilderCondition
    path: string
    columns: ReadonlyArray<UiColumn>
    onRemove: () => void
  }
}

class ConditionEditor extends Component<ConditionSignature> {
  get l() {
    return localeOf(this, this.args.localeText, this.args.locale)
  }

  get column() {
    return this.args.columns.find(c => c.id === this.args.condition.column)
  }

  get kind() {
    return conditionKind(this.column)
  }

  get columnOptions() {
    return this.args.columns.map(c => ({ id: c.id, label: headerText(c) }))
  }

  get opOptions() {
    const l = this.l
    return CONDITION_OPS[this.kind].map(value => ({
      value,
      label: conditionOpLabel(l, this.kind, value),
    }))
  }

  get hasValue() {
    return this.args.condition.op !== 'blank' && this.args.condition.op !== 'notBlank'
  }

  get isRange() {
    return this.args.condition.op === 'between'
  }

  get inputType() {
    return this.kind === 'number' ? 'number' : this.kind === 'date' ? 'date' : 'text'
  }

  onColumn = (column: string) => {
    const c = this.args.condition
    c.column = column
    // A new column kind can have other ops: keep the op only when it is still there.
    if (!CONDITION_OPS[this.kind].includes(c.op)) c.op = CONDITION_OPS[this.kind][0]!
  }

  onOp = (op: string) => (this.args.condition.op = op)
  onValue = (event: Event) => (this.args.condition.value = (event.target as HTMLInputElement).value)
  onTo = (event: Event) => (this.args.condition.to = (event.target as HTMLInputElement).value)

  <template>
    <div
      class='lt-af-condition'
      role='group'
      aria-label={{this.l.t 'ui.advancedFilter.conditionAt' path=(position @path)}}
      data-path={{@path}}
    >
      <NativeSelect
        @value={{@condition.column}}
        @onValueChange={{this.onColumn}}
        aria-label={{this.l.t 'ui.advancedFilter.column'}}
        as |s|
      >
        {{#each this.columnOptions as |o|}}
          <s.Option @value={{o.id}}>{{o.label}}</s.Option>
        {{/each}}
      </NativeSelect>
      <NativeSelect
        @value={{@condition.op}}
        @onValueChange={{this.onOp}}
        aria-label={{this.l.t 'ui.advancedFilter.condition'}}
        as |s|
      >
        {{#each this.opOptions as |o|}}
          <s.Option @value={{o.value}}>{{o.label}}</s.Option>
        {{/each}}
      </NativeSelect>
      {{#if this.hasValue}}
        <input
          type={{this.inputType}}
          aria-label={{this.l.t 'ui.advancedFilter.value'}}
          value={{@condition.value}}
          {{asInput}}
          {{on 'input' this.onValue}}
        />
        {{#if this.isRange}}
          <input
            type={{this.inputType}}
            aria-label={{this.l.t 'ui.advancedFilter.valueTo'}}
            value={{@condition.to}}
            {{asInput}}
            {{on 'input' this.onTo}}
          />
        {{/if}}
      {{/if}}
      <Button
        @variant='ghost'
        @size='icon-sm'
        type='button'
        aria-label={{this.l.t 'ui.advancedFilter.removeCondition'}}
        {{on 'click' @onRemove}}
      ><Icon @icon={{X}} /></Button>
    </div>
  </template>
}

interface GroupSignature {
  Args: LocaleArgs & {
    group: BuilderGroup
    path: string
    depth: number
    columns: ReadonlyArray<UiColumn>
    onRemove?: () => void
  }
}

const childPath = (path: string, index: number) =>
  path === 'root' ? String(index) : `${path}.${index}`

/** The 1-based position of a part, for its name: `root` is `1`, `1.0` is `1.2.1`. */
const position = (path: string) =>
  path === 'root' ? '1' : ['1', ...path.split('.').map(i => String(Number(i) + 1))].join('.')

class GroupEditor extends Component<GroupSignature> {
  get l() {
    return localeOf(this, this.args.localeText, this.args.locale)
  }

  get canNest() {
    return this.args.depth < MAX_DEPTH
  }

  get position() {
    return position(this.args.path)
  }

  get rows() {
    return this.args.group.children.map((child, index) => ({
      child,
      path: childPath(this.args.path, index),
      isGroup: child.kind === 'group',
    }))
  }

  onJoin = (join: string) => {
    this.args.group.join = join as 'and' | 'or'
  }

  addCondition = () => {
    const c = new BuilderCondition()
    const first = this.args.columns[0]
    c.column = first?.id ?? ''
    c.op = CONDITION_OPS[conditionKind(first)][0]!
    this.args.group.children = [...this.args.group.children, c]
  }

  addGroup = () => {
    this.args.group.children = [...this.args.group.children, new BuilderGroup()]
  }

  remove = (child: BuilderGroup | BuilderCondition) => {
    this.args.group.children = this.args.group.children.filter(c => c !== child)
  }

  <template>
    <div
      class='lt-af-group'
      role='group'
      aria-label={{this.l.t 'ui.advancedFilter.group' path=this.position}}
      data-path={{@path}}
    >
      <NativeSelect
        @value={{@group.join}}
        @onValueChange={{this.onJoin}}
        aria-label={{this.l.t 'ui.advancedFilter.join'}}
        as |s|
      >
        <s.Option @value='and'>{{this.l.t 'ui.advancedFilter.joinAnd'}}</s.Option>
        <s.Option @value='or'>{{this.l.t 'ui.advancedFilter.joinOr'}}</s.Option>
      </NativeSelect>
      {{#each this.rows as |row|}}
        {{#if row.isGroup}}
          <GroupEditor
            @group={{asGroup row.child}}
            @path={{row.path}}
            @depth={{inc @depth}}
            @columns={{@columns}}
            @onRemove={{partial this.remove row.child}}
            @localeText={{@localeText}}
            @locale={{@locale}}
          />
        {{else}}
          <ConditionEditor
            @condition={{asCondition row.child}}
            @path={{row.path}}
            @columns={{@columns}}
            @onRemove={{partial this.remove row.child}}
            @localeText={{@localeText}}
            @locale={{@locale}}
          />
        {{/if}}
      {{/each}}
      <div class='lt-af-actions'>
        <Button
          @variant='outline'
          @size='sm'
          type='button'
          data-action='add-condition'
          {{on 'click' this.addCondition}}
        >
          {{this.l.t 'ui.advancedFilter.addCondition'}}
        </Button>
        <Button
          @variant='outline'
          @size='sm'
          type='button'
          data-action='add-group'
          disabled={{if this.canNest false true}}
          {{on 'click' this.addGroup}}
        >
          {{this.l.t 'ui.advancedFilter.addGroup'}}
        </Button>
        {{#if @onRemove}}
          <Button
            @variant='ghost'
            @size='sm'
            type='button'
            data-action='remove'
            {{on 'click' @onRemove}}
          >{{this.l.t 'ui.advancedFilter.removeGroup'}}</Button>
        {{/if}}
      </div>
    </div>
  </template>
}

export interface AdvancedFilterBuilderSignature {
  Element: HTMLFormElement
  Args: LocaleArgs & {
    table: UiTable
    /** Called with the tree on "Apply", and with `null` on "Clear". */
    onApply?: (node: FilterNode | null) => void
  }
}

export class AdvancedFilterBuilder extends Component<AdvancedFilterBuilderSignature> {
  get l() {
    return localeOf(this, this.args.localeText, this.args.locale)
  }

  get columns() {
    return this.args.table.getAllLeafColumns()
  }

  private columnOf = (id: string) => this.columns.find(c => c.id === id)

  root = builderRoot(advancedFilter(this.args.table), this.columnOf)

  private write(node: FilterNode | null) {
    setAdvancedFilter(this.args.table, node)
    this.args.onApply?.(node)
  }

  apply = (event: Event) => {
    event.preventDefault()
    this.write(builderNode(this.root, this.columnOf))
  }

  clear = () => {
    this.root.children = []
    this.write(null)
  }

  <template>
    <form
      class='lt-advanced-filter'
      aria-label={{this.l.t 'ui.advancedFilter.label'}}
      {{on 'submit' this.apply}}
      ...attributes
    >
      <GroupEditor
        @group={{this.root}}
        @path='root'
        @depth={{1}}
        @columns={{this.columns}}
        @localeText={{@localeText}}
        @locale={{@locale}}
      />
      <div class='lt-af-footer'>
        <Button type='submit' data-action='apply'>{{this.l.t 'ui.advancedFilter.apply'}}</Button>
        <Button
          @variant='outline'
          type='button'
          data-action='clear'
          {{on 'click' this.clear}}
        >{{this.l.t 'ui.advancedFilter.clear'}}</Button>
      </div>
    </form>
  </template>
}
