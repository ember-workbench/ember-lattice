// The columns tool panel: the APG tree pattern over the column groups. Each item is checked when
// its columns are visible. Drag an item, or press Alt+ArrowUp and Alt+ArrowDown, to reorder.
// Drop a column on a zone, or press Alt+G, Alt+V or Alt+P on it, to add it to the row groups, the
// values or the pivot columns. Press Alt+ArrowUp and Alt+ArrowDown on a zone chip to move it in
// its zone. The zone state has the shape of the wire request (`PivotState`).
import { fn as partial } from '@ember/helper'
import Component from '@glimmer/component'
import { cached, tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import type { TOC } from '@ember/component/template-only'
import { renderSettled } from '@ember/renderer'
import { Minus, X } from 'lucide'
import { asBadge } from '@ember-joinery/ember/components/badge'
import Button from '@ember-joinery/ember/components/button'
import Checkbox from '@ember-joinery/ember/components/checkbox'
import Icon from '@ember-joinery/ember/components/icon'
import NativeSelect from '@ember-joinery/ember/components/native-select'
import type { CheckedState } from '@ember-joinery/primitives'
import type { LatticeLocale } from '@ember-lattice/core'
import { AGGREGATE_FNS } from '@ember-lattice/protocol'
import type { ColumnVO } from '@ember-lattice/protocol'
import { columnTree, movedOrder, openNodes } from './column-tree.ts'
import type { TreeNode } from './column-tree.ts'
import { applyPivotState, columnVO, pivotStateOf } from './pivot-state.ts'
import type { PivotState } from './pivot-state.ts'
import {
  ZONES,
  withAggregate,
  withColumn,
  withMoved,
  withShowAs,
  withoutColumn,
  zoneKey,
  zoneView,
} from './pivot-zones.ts'
import type { ZoneKey } from './pivot-zones.ts'
import { localeOf } from './locale.ts'
import type { LocaleArgs } from './locale.ts'
import { headerText } from './types.ts'
import type { UiTable } from './types.ts'

export interface ColumnsPanelSignature {
  Element: HTMLDivElement
  Args: LocaleArgs & {
    table: UiTable
    /**
     * The zone state, for a server row model. With it, the panel does not write the table: it
     * calls `onPivotChange`. Without it, the panel reads and writes the table `grouping` and
     * `columnPivoting` state.
     */
    pivot?: PivotState
    onPivotChange?: (state: PivotState) => void
  }
}

const DRAG_TYPE = 'application/x-lattice-column'

/** The arrow keys that move a node or a chip one place. */
const STEPS = new Map<string, 1 | -1>([
  ['ArrowDown', 1],
  ['ArrowUp', -1],
])

/** The item that each key of the tree gives the focus to. */
const FOCUS_KEYS = new Map<string, (items: TreeNode[], at: number) => TreeNode | undefined>([
  ['ArrowDown', (items, at) => items[at + 1]],
  ['ArrowUp', (items, at) => items[at - 1]],
  ['Home', items => items[0]],
  ['End', items => items.at(-1)],
])

/** The state of the Joinery checkbox that shows the `aria-checked` of an item. */
const checkState = (checked: string): CheckedState =>
  checked === 'mixed' ? 'indeterminate' : checked === 'true'

/** One column in a drop zone. A value has its aggregate and "show values as". */
interface ZoneChipSignature {
  Element: HTMLSpanElement
  Args: {
    chip: ReturnType<typeof zoneView>['chips'][number]
    isValue: boolean
    l: LatticeLocale
    onAggregate: (vo: ColumnVO, aggFunc: string) => void
    onShowAs: (vo: ColumnVO, mode: string) => void
    onRemove: (vo: ColumnVO) => void
  }
}

const ZoneChip: TOC<ZoneChipSignature> = <template>
  <span
    class='lt-drop-chip'
    role='group'
    aria-label={{@chip.vo.displayName}}
    tabindex='0'
    aria-keyshortcuts='Alt+ArrowUp Alt+ArrowDown'
    data-chip-id={{@chip.id}}
    {{asBadge variant='secondary'}}
    ...attributes
  >
    {{@chip.vo.displayName}}
    {{#if @isValue}}
      <NativeSelect
        @size='sm'
        @value={{@chip.aggFunc}}
        @onValueChange={{partial @onAggregate @chip.vo}}
        aria-label={{@l.t 'ui.columnsPanel.aggregateOf' column=@chip.vo.displayName}}
        as |s|
      >
        {{#each AGGREGATE_FNS as |aggFn|}}
          <s.Option @value={{aggFn}}>{{aggFn}}</s.Option>
        {{/each}}
      </NativeSelect>
      <NativeSelect
        @size='sm'
        @value={{@chip.showAsValue}}
        @onValueChange={{partial @onShowAs @chip.vo}}
        aria-label={{@l.t 'ui.columnsPanel.showAs' column=@chip.vo.displayName}}
        as |s|
      >
        {{#each @chip.showAs as |m|}}
          <s.Option @value={{m.value}}>{{m.label}}</s.Option>
        {{/each}}
      </NativeSelect>
    {{/if}}
    <Button
      @variant='ghost'
      @size='icon-xs'
      type='button'
      aria-label={{@l.t 'ui.columnsPanel.remove' column=@chip.vo.displayName}}
      {{on 'click' (partial @onRemove @chip.vo)}}
    ><Icon @icon={{X}} /></Button>
  </span>
</template>

export class ColumnsPanel extends Component<ColumnsPanelSignature> {
  @tracked collapsed = new Set<string>()
  @tracked activeId: string | undefined
  private dragId: string | undefined

  get l() {
    return localeOf(this, this.args.localeText, this.args.locale)
  }

  get leafOrder(): string[] {
    return this.args.table.getAllLeafColumns().map(c => c.id)
  }

  @cached get roots(): TreeNode[] {
    return columnTree(this.args.table.getAllColumns(), this.leafOrder)
  }

  /** The items that show: the children of collapsed groups are left out. */
  @cached get items(): TreeNode[] {
    return openNodes(this.roots, this.collapsed)
  }

  get rows() {
    const active = this.activeId ?? this.items[0]?.column.id
    return this.items.map(node => ({
      node,
      id: node.column.id,
      label: headerText(node.column),
      checked: this.checked(node),
      expanded: node.children.length ? String(!this.collapsed.has(node.column.id)) : undefined,
      tabindex: node.column.id === active ? '0' : '-1',
    }))
  }

  get state(): PivotState {
    return this.args.pivot ?? pivotStateOf(this.args.table)
  }

  /** The Values and Pivot zones need a place for their state: `@pivot` or the engine. */
  get hasPivot() {
    return this.args.pivot !== undefined || this.args.table.setColumnPivoting !== undefined
  }

  get keyShortcuts() {
    return this.hasPivot ? 'Alt+G Alt+V Alt+P' : 'Alt+G'
  }

  get zones() {
    const state = this.state
    const l = this.l
    return ZONES.filter(z => z.key === 'rowGroupCols' || this.hasPivot).map(z =>
      zoneView(z, state, l),
    )
  }

  /** Writes a new state. Undefined is no change. */
  private write(next: PivotState | undefined) {
    if (!next) return
    if (this.args.pivot === undefined) applyPivotState(this.args.table, next)
    this.args.onPivotChange?.(next)
  }

  /** Adds a leaf column to a zone. */
  private addTo(key: ZoneKey, node: TreeNode) {
    if (node.children.length) return
    this.write(withColumn(this.state, key, columnVO(node.column)))
  }

  remove = (key: ZoneKey, vo: ColumnVO) => this.write(withoutColumn(this.state, key, vo.id))

  setAggregate = (vo: ColumnVO, aggFunc: string) =>
    this.write(withAggregate(this.state, vo.id, aggFunc))

  setShowAs = (vo: ColumnVO, mode: string) => this.write(withShowAs(this.state, vo.id, mode))

  /** Alt+ArrowUp and Alt+ArrowDown move a chip in its zone. A select keeps its own keys. */
  onChipKeyDown = (key: ZoneKey, vo: ColumnVO, event: KeyboardEvent) => {
    const delta = STEPS.get(event.key)
    if (!event.altKey || !delta || (event.target as Element).tagName === 'SELECT') return
    event.preventDefault()
    this.write(withMoved(this.state, key, vo.id, delta))
    // The zones render again: find the chip from the panel, after the render.
    const panel = (event.currentTarget as Element).closest('.lt-columns-panel')!
    const zone = ZONES.find(z => z.key === key)!.zone
    const find = () =>
      panel.querySelector<HTMLElement>(
        `[data-zone="${zone}"] [data-chip-id="${CSS.escape(vo.id)}"]`,
      )
    void renderSettled().then(() => find()?.focus())
  }

  setPivotMode = (checked: CheckedState) => {
    this.write({ ...this.state, pivotMode: checked === true })
  }

  private leafColumn(id: string) {
    return this.args.table.getColumn?.(id)
  }

  private checked(node: TreeNode): 'true' | 'false' | 'mixed' {
    const visible = node.leaves.filter(id => this.leafColumn(id)?.getIsVisible?.() ?? true).length
    if (visible === 0) return 'false'
    return visible === node.leaves.length ? 'true' : 'mixed'
  }

  private toggle(node: TreeNode) {
    const show = this.checked(node) !== 'true'
    for (const id of node.leaves) this.leafColumn(id)?.toggleVisibility?.(show)
  }

  /** Moves the leaves of `node` before (or after) the leaves of `target`. */
  private move(node: TreeNode, target: TreeNode, after: boolean) {
    const order = movedOrder(this.leafOrder, node, target, after)
    if (order) this.args.table.setColumnOrder?.(order)
  }

  private focus(tree: Element, id: string) {
    this.activeId = id
    const find = () =>
      tree.querySelector<HTMLElement>(`[role="treeitem"][data-column-id="${CSS.escape(id)}"]`)
    find()?.focus()
    // A reorder moves the element, and a moved element loses the focus: focus it again.
    void renderSettled().then(() => find()?.focus())
  }

  onClick = (node: TreeNode, event: MouseEvent) => {
    this.activeId = node.column.id
    if ((event.target as Element).closest('.lt-columns-label, .lt-columns-check')) this.toggle(node)
  }

  onKeyDown = (node: TreeNode, event: KeyboardEvent) => {
    const tree = (event.currentTarget as Element).closest('[role="tree"]')!
    if (
      this.addKey(node, event) ||
      this.moveKey(tree, node, event) ||
      this.treeKey(tree, node, event)
    )
      event.preventDefault()
  }

  /** Alt and the letter of a zone add the column to it. True when the key is one of them. */
  private addKey(node: TreeNode, event: KeyboardEvent): boolean {
    const zone = zoneKey(event)
    if (zone && (zone === 'rowGroupCols' || this.hasPivot)) this.addTo(zone, node)
    return zone !== undefined
  }

  /** Alt+ArrowUp and Alt+ArrowDown move the item over its sibling. */
  private moveKey(tree: Element, node: TreeNode, event: KeyboardEvent): boolean {
    const step = event.altKey ? STEPS.get(event.key) : undefined
    if (!step) return false
    const siblings = node.parent ? node.parent.children : this.roots
    const target = siblings[siblings.findIndex(n => n.column.id === node.column.id) + step]
    if (target) this.move(node, target, step === 1)
    this.focus(tree, node.column.id)
    return true
  }

  /** The keys of the APG tree pattern. */
  private treeKey(tree: Element, node: TreeNode, event: KeyboardEvent): boolean {
    const items = this.items
    const at = items.findIndex(n => n.column.id === node.column.id)
    const focus = (target: TreeNode | undefined) => target && this.focus(tree, target.column.id)
    const target = FOCUS_KEYS.get(event.key)
    if (target) {
      focus(target(items, at))
      return true
    }
    switch (event.key) {
      case 'ArrowRight':
        if (this.isCollapsed(node)) this.setCollapsed(node.column.id, false)
        else focus(node.children[0])
        return node.children.length > 0
      case 'ArrowLeft':
        if (node.children.length && !this.isCollapsed(node)) this.setCollapsed(node.column.id, true)
        else focus(node.parent)
        return true
      case ' ':
      case 'Enter':
        this.toggle(node)
        return true
      default:
        return false
    }
  }

  private isCollapsed(node: TreeNode) {
    return node.children.length > 0 && this.collapsed.has(node.column.id)
  }

  private setCollapsed(id: string, collapsed: boolean) {
    const next = new Set(this.collapsed)
    if (collapsed) next.add(id)
    else next.delete(id)
    this.collapsed = next
  }

  onDragStart = (node: TreeNode, event: DragEvent) => {
    this.dragId = node.column.id
    event.dataTransfer?.setData(DRAG_TYPE, node.column.id)
  }

  /** Allows a drop. */
  onDragOver = (event: DragEvent) => event.preventDefault()

  private dragged(): TreeNode | undefined {
    return this.items.find(n => n.column.id === this.dragId)
  }

  onDrop = (target: TreeNode, event: DragEvent) => {
    event.preventDefault()
    const node = this.dragged()
    if (node) this.move(node, target, false)
    this.dragId = undefined
  }

  onDropZone = (key: ZoneKey, event: DragEvent) => {
    event.preventDefault()
    const node = this.dragged()
    this.dragId = undefined
    if (node) this.addTo(key, node)
  }

  <template>
    <div
      class='lt-columns-panel'
      role='group'
      aria-label={{this.l.t 'ui.columnsPanel.label'}}
      ...attributes
    >
      <div class='lt-columns-tree' role='tree' aria-label={{this.l.t 'ui.columnsPanel.tree'}}>
        {{#each this.rows key='id' as |row|}}
          {{! eslint-disable-next-line ember/template-require-mandatory-role-attributes -- The state of an item is aria-checked. ARIA 1.2 does not require aria-selected. }}
          <div
            class='lt-columns-item'
            role='treeitem'
            aria-level={{row.node.level}}
            aria-checked={{row.checked}}
            aria-expanded={{row.expanded}}
            {{! eslint-disable-next-line ember/template-no-positive-tabindex -- It is 0 or -1. }}
            tabindex={{row.tabindex}}
            draggable='true'
            aria-keyshortcuts={{this.keyShortcuts}}
            data-column-id={{row.id}}
            {{on 'click' (partial this.onClick row.node)}}
            {{on 'keydown' (partial this.onKeyDown row.node)}}
            {{on 'dragstart' (partial this.onDragStart row.node)}}
            {{on 'dragover' this.onDragOver}}
            {{on 'drop' (partial this.onDrop row.node)}}
          >
            <Checkbox
              class='lt-columns-check'
              @as='span'
              @checked={{checkState row.checked}}
              @indeterminateIcon={{Minus}}
              aria-hidden='true'
            />
            <span class='lt-columns-label'>{{row.label}}</span>
          </div>
        {{/each}}
      </div>
      {{#if this.hasPivot}}
        <label class='lt-pivot-mode'>
          <Checkbox
            @checked={{this.state.pivotMode}}
            @onCheckedChange={{this.setPivotMode}}
            aria-label={{this.l.t 'ui.columnsPanel.pivotMode'}}
          />
          <span aria-hidden='true'>{{this.l.t 'ui.columnsPanel.pivotMode'}}</span>
        </label>
      {{/if}}
      {{#each this.zones key='key' as |zone|}}
        <div
          class='lt-drop-zone'
          role='group'
          aria-label={{zone.label}}
          data-zone={{zone.zone}}
          {{on 'dragover' this.onDragOver}}
          {{on 'drop' (partial this.onDropZone zone.key)}}
        >
          <span class='lt-drop-zone-title' aria-hidden='true'>{{zone.label}}</span>
          {{#each zone.chips key='id' as |chip|}}
            <ZoneChip
              @chip={{chip}}
              @isValue={{zone.isValues}}
              @l={{this.l}}
              @onAggregate={{this.setAggregate}}
              @onShowAs={{this.setShowAs}}
              @onRemove={{partial this.remove zone.key}}
              {{on 'keydown' (partial this.onChipKeyDown zone.key chip.vo)}}
            />
          {{else}}
            <span class='lt-drop-zone-hint'>{{zone.hint}}</span>
          {{/each}}
        </div>
      {{/each}}
    </div>
  </template>
}
