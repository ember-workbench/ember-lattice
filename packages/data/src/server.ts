// The server row model (plan 5.2): lazy group levels, a block cache for each group node, server
// group, aggregate and pivot, the grand total and transactions by route (group path).
import { cached, tracked } from '@glimmer/tracking'
import is from '@sindresorhus/is'
import type { ColumnDef, ExpandedState, TableFeatures } from '@ember-lattice/core'
import {
  GROUP_COUNT_KEY,
  type Aggregate,
  type GroupKey,
  type PivotColumn,
  type RowsRequest,
  type Scalar,
  type Transaction,
} from '@ember-lattice/protocol'
import { BaseRowModel, type RowModelOptions } from './base.ts'
import { BlockState } from './block.ts'
import { BlockCache, checkBlockOptions } from './block-cache.ts'
import { CountRequest } from './count-request.ts'
import { toRowsRequest } from './request.ts'

export interface ServerRowModelOptions<
  TFeatures extends TableFeatures,
  Row extends object,
> extends RowModelOptions<TFeatures, Row> {
  /** Rows in one block of each group node. Default 100. */
  blockSize?: number
  /** Blocks in the cache of each group node. Default 10. */
  maxBlocks?: number
  /** The aggregates of group rows and of the grand total. Each value is under its column id. */
  aggregate?: ReadonlyArray<Omit<Aggregate, 'as'>>
  pivot?: RowsRequest['pivot']
  /**
   * Tree data (ADR 0022). A row with `$count > 0` has children, which load when the row expands.
   * `key` is the column of the row key (the AG Grid `getServerSideGroupKey`), and `label` is the
   * column that the group cell shows. The table grouping is not used.
   */
  tree?: { key: string; label: string }
}

/** A group row that a block of a node loaded: its local index and its group key. */
interface LoadedGroup {
  index: number
  key: GroupKey
}

/** One level of rows: the root, or the children of one group row. */
class GroupNode<Row> {
  readonly route: GroupKey[]
  /** The index of the group row in the parent node. It moves when the parent loads again. */
  index: number
  readonly cache: BlockCache<Row>
  readonly countRequest = new CountRequest<Row>()
  /** The rows of the level, or null before the first block loads. */
  @tracked count: number | null = null
  /** The loaded group rows of the level, by group row ID. */
  @tracked groups = new Map<string, LoadedGroup>()
  private childrenOf: (node: GroupNode<Row>) => GroupNode<Row>[]

  constructor(
    route: GroupKey[],
    index: number,
    cache: (node: GroupNode<Row>) => BlockCache<Row>,
    childrenOf: (node: GroupNode<Row>) => GroupNode<Row>[],
  ) {
    this.route = route
    this.index = index
    this.cache = cache(this)
    this.childrenOf = childrenOf
  }

  get level() {
    return this.route.length
  }

  /** Load the rows and the count again. The old rows stay until the new rows come. */
  invalidate() {
    this.cache.refresh(false)
    this.countRequest.invalidate()
  }

  /** The same, for the blocks whose request is from before the change `asOf`. */
  invalidateBefore(asOf: number) {
    for (const block of this.cache.blocks.values()) if (block.asOf < asOf) block.invalidate()
    this.countRequest.invalidate()
  }

  /** The expanded child nodes, in index order. They come from the table expanded state. */
  @cached get children(): GroupNode<Row>[] {
    return this.childrenOf(this)
  }
}

/** A plain column def fits each feature set: the feature options of a def are all optional. */
const asColumnDef = <TFeatures extends TableFeatures, Row extends object>(def: object) =>
  def as ColumnDef<TFeatures, Row>

const groupId = (route: readonly GroupKey[]) => `group:${JSON.stringify(route)}`

const sameRoute = (a: readonly GroupKey[], b: readonly GroupKey[]) =>
  a.length === b.length && a.every((k, i) => k === b[i])

export class ServerRowModel<
  TFeatures extends TableFeatures,
  Row extends object,
> extends BaseRowModel<TFeatures, Row> {
  readonly blockSize: number
  private maxBlocks: number
  private options: ServerRowModelOptions<TFeatures, Row>
  @tracked private root: GroupNode<Row>
  /** The aggregates over all rows (the grand total row). */
  @tracked grandTotal: Record<string, unknown> | undefined = undefined
  @tracked pivotColumns: PivotColumn[] | undefined = undefined
  private groupIds = new WeakMap<Row, string>()
  private key: string | null = null
  /** The number of changes of the rows: each refresh, and each transaction that adds or removes. */
  private changes = 0
  /** The node of each expanded group row that rendered, by group row ID. */
  private childNodes = new Map<string, GroupNode<Row>>()
  /** The expanded state when the table has no row expanding feature. */
  @tracked private ownExpanded: Record<string, boolean> = {}
  /**
   * The columns that the model adds after the columns of the table: one header group for each
   * pivot key. A template-form grid reads them, because its table reads its columns from the
   * declarations (ADR 0028).
   */
  @tracked addedColumns: ReadonlyArray<ColumnDef<TFeatures, Row>> = []

  /**
   * A function that makes the model from a table, for `@rowModel` of a grid in the template form:
   * the grid makes the table from its declarations, then calls the function (ADR 0028). The grid
   * gives that table the `manual*` options. Give it the features of the query in `@features`.
   * The model has the row type of `source`, so the grid has it too.
   */
  static forGrid<TFeatures extends TableFeatures, Row extends object>(
    options: Omit<ServerRowModelOptions<TFeatures, Row>, 'table'>,
  ): (table: object) => ServerRowModel<TFeatures, Row> {
    return table => new this({ ...options, table } as ServerRowModelOptions<TFeatures, Row>)
  }

  constructor(options: ServerRowModelOptions<TFeatures, Row>) {
    super(options)
    this.options = options
    this.blockSize = options.blockSize ?? 100
    this.maxBlocks = options.maxBlocks ?? 10
    checkBlockOptions(this.blockSize, this.maxBlocks)
    this.root = this.node([], 0)
  }

  /** The expanded group rows: `table.state.expanded` when the table has the feature. */
  private get expanded(): ExpandedState {
    if (!this.hasExpanding) return this.ownExpanded
    return (this.table.store.state as { expanded?: ExpandedState }).expanded ?? {}
  }

  private get hasExpanding() {
    return is.function(Reflect.get(this.table, 'setExpanded'))
  }

  private isExpanded(id: string) {
    const expanded = this.expanded
    return expanded === true || expanded[id] === true
  }

  private setExpanded(id: string, open: boolean) {
    const next = (old: ExpandedState): Record<string, boolean> => {
      // shortcut: `true` (all expanded) becomes the loaded group rows; rows not loaded collapse.
      const all = old === true ? this.loadedGroupIds() : { ...old }
      if (open) all[id] = true
      else delete all[id]
      return all
    }
    if (this.hasExpanding) {
      const set = Reflect.get(this.table, 'setExpanded') as (
        updater: (old: ExpandedState) => ExpandedState,
      ) => void
      set.call(this.table, next)
    } else this.ownExpanded = next(this.ownExpanded)
  }

  private loadedGroupIds(): Record<string, boolean> {
    const ids: Record<string, boolean> = {}
    for (const node of this.nodes()) for (const id of node.groups.keys()) ids[id] = true
    return ids
  }

  /** The child nodes of the expanded group rows that `node` has loaded. */
  private childrenOf = (node: GroupNode<Row>): GroupNode<Row>[] => {
    const children: GroupNode<Row>[] = []
    for (const [id, group] of node.groups) {
      if (!this.isExpanded(id)) continue
      let child = this.childNodes.get(id)
      if (!child) {
        child = this.node([...node.route, group.key], group.index)
        this.childNodes.set(id, child)
      }
      child.index = group.index
      children.push(child)
    }
    return children.sort((a, b) => a.index - b.index)
  }

  private get groupBy(): readonly string[] {
    return this.query.grouping ?? []
  }

  get tree() {
    return this.groupBy.length > 0 || this.options.tree !== undefined
  }

  /** The group key and label of a row that can expand, or undefined. */
  private groupOf(node: GroupNode<Row>, row: Row): { key: GroupKey; label: unknown } | undefined {
    const tree = this.options.tree
    if (tree) {
      const count: unknown = Reflect.get(row, GROUP_COUNT_KEY)
      if (!is.number(count) || count <= 0) return undefined
      return { key: Reflect.get(row, tree.key) as GroupKey, label: Reflect.get(row, tree.label) }
    }
    const column = this.groupBy[node.level]
    if (column === undefined) return undefined
    const key = Reflect.get(row, column) as GroupKey
    return { key, label: key }
  }

  private node(route: GroupKey[], index: number): GroupNode<Row> {
    const make = (node: GroupNode<Row>) => {
      const { aggregate, pivot } = this.options
      return new BlockCache<Row>({
        blockSize: this.blockSize,
        maxBlocks: this.maxBlocks,
        request: block => {
          block.asOf = this.changes
          return toRowsRequest(this.query, {
            range: { start: block.start, end: block.start + this.blockSize },
            keys: node.route,
            // A tree route holds row keys, and a row key is never null.
            ...(this.options.tree && { tree: node.route as Scalar[] }),
            ...(aggregate && { aggregate }),
            ...(pivot && { pivot }),
            count: node.countRequest.wants(block),
          })
        },
        fetch: (request, signal) => this.source.getRows(request, signal),
        onLoad: (block, response) => {
          // The rows changed during the load: the answers that other blocks got after that win.
          const isOld = block.state === BlockState.Stale
          // The end of the level, when this response tells it: `node.count` can be from before.
          const isLast = response.rows.length < this.blockSize
          const end = response.count ?? (isLast ? block.start + response.rows.length : undefined)
          if (end !== undefined && !(isOld && node.countRequest.isKnown)) node.count = end
          if (response.count !== undefined && !isOld) node.countRequest.done()
          if (this.options.tree || node.level < this.groupBy.length) {
            const before = node.groups
            // The groups that this block had before, and the groups after the end, can be gone.
            const last = isOld ? Infinity : (end ?? Infinity)
            const groups = new Map(
              [...before].filter(
                ([, { index }]) =>
                  index < last && (index < block.start || index >= block.start + this.blockSize),
              ),
            )
            response.rows.forEach((row, i) => {
              const group = this.groupOf(node, row)
              if (!group) return
              // A tree row keeps its own row ID, so the expanded state names the row.
              const id = this.options.tree ? this.rowId(row) : groupId([...node.route, group.key])
              if (!this.options.tree) this.groupIds.set(row, id)
              // The group is in another block now.
              if (isOld && groups.has(id)) return
              groups.set(id, { index: block.start + i, key: group.key })
              if (!before.has(id)) this.comeBack(id, block.asOf)
            })
            node.groups = groups
          }
          if (node === this.root && block.index === 0) {
            this.grandTotal = response.total
            if (response.total) this.groupIds.set(response.total as Row, 'total')
            this.setPivotColumns(response.pivotColumns)
          }
        },
        onStale: () => this.schedule(),
        onPending: this.onPending,
      })
    }
    return new GroupNode<Row>(route, index, make, this.childrenOf)
  }

  /**
   * A group that was gone is in the rows again, as of a change. Its rows can be from before that
   * change. When the group only went to another block, its rows are not older.
   */
  private comeBack(id: string, asOf: number) {
    const child = this.childNodes.get(id)
    if (!child) return
    // A node with no rows has no row in view that loads it, so a new node takes its place.
    if (child.count === 0) this.childNodes.delete(id)
    else for (const node of this.nodes(child)) node.invalidateBefore(asOf)
    this.schedule()
  }

  /** The grand total as an engine row, so the columns of the table read and format it. */
  get totalRow() {
    const total = this.grandTotal as Row | undefined
    return total ? this.engineRow(total, -1) : undefined
  }

  /**
   * The pivot result columns become leaf columns of the table, after its own columns: one
   * header group for each pivot key, with a leaf for each value. The leaf ID is the field.
   */
  private setPivotColumns(columns: PivotColumn[] | undefined) {
    if (JSON.stringify(columns) === JSON.stringify(this.pivotColumns)) return
    this.pivotColumns = columns
    const groups = new Map<string, ColumnDef<TFeatures, Row>[]>()
    for (const column of columns ?? []) {
      const header = column.keys.map(k => (k === null ? '(blank)' : String(k))).join(' / ')
      const leaves = groups.get(header) ?? []
      leaves.push(
        asColumnDef<TFeatures, Row>({
          id: column.field,
          header: column.value,
          accessorFn: (row: Row) => Reflect.get(row, column.field) as unknown,
        }),
      )
      groups.set(header, leaves)
    }
    const pivot = [...groups].map(([header, leaves], i) =>
      asColumnDef<TFeatures, Row>({ id: `pivot:${i}`, header, columns: leaves }),
    )
    // The columns of the table now, without the pivot columns of the last change: an app can
    // change the columns after the model is made.
    const added = new Set<object>(this.addedColumns)
    const base = this.table.options.columns.filter(column => !added.has(column))
    this.addedColumns = pivot
    this.table.setOptions(old => ({ ...old, columns: [...base, ...pivot] }))
  }

  /** The display rows of a node: its own rows and the rows of its expanded children. */
  private lengthOf(node: GroupNode<Row>): number {
    let length = node.count ?? 1
    for (const child of node.children) length += this.lengthOf(child)
    return length
  }

  private countsKnown(node: GroupNode<Row>): boolean {
    return node.count !== null && node.children.every(c => this.countsKnown(c))
  }

  /** The node and the index in the node of a display row. */
  private locate(
    index: number,
    node: GroupNode<Row> = this.root,
  ): { node: GroupNode<Row>; local: number } {
    let pos = index
    for (const child of node.children) {
      if (pos <= child.index) return { node, local: pos }
      const rel = pos - child.index - 1
      const length = this.lengthOf(child)
      if (rel < length) return this.locate(rel, child)
      pos -= length
    }
    return { node, local: pos }
  }

  get displayCount(): number {
    return this.lengthOf(this.root)
  }

  get rowCount(): number | null {
    return this.countsKnown(this.root) ? this.displayCount : null
  }

  rowAt(index: number) {
    const { node, local } = this.locate(index)
    const row = node.cache.rowAt(local)
    return row === undefined ? undefined : this.engineRow(row, index, node.level)
  }

  protected override rowId(original: Row): string {
    return this.groupIds.get(original) ?? this.source.getRowId(original)
  }

  failedAt(index: number): boolean {
    const { node, local } = this.locate(index)
    return node.cache.blockOf(local)?.state === BlockState.Failed
  }

  levelAt(index: number): number {
    return this.locate(index).node.level + 1
  }

  groupAt(index: number) {
    const { node, local } = this.locate(index)
    const row = node.cache.rowAt(local)
    const group = row === undefined ? undefined : this.groupOf(node, row)
    if (row === undefined || !group) return undefined
    const count: unknown = Reflect.get(row, GROUP_COUNT_KEY)
    return {
      level: node.level + 1,
      expanded: this.isExpanded(this.rowId(row)),
      label: `${group.label === null ? '(blank)' : String(group.label)} (${String(count)})`,
    }
  }

  /** Expand or collapse the group row at a display index. Its rows load when they come in view. */
  toggleGroup(index: number) {
    const { node, local } = this.locate(index)
    const row = node.cache.rowAt(local)
    if (row === undefined || !this.groupOf(node, row)) return
    const id = this.rowId(row)
    const open = this.isExpanded(id)
    const child = open && this.childNodes.get(id)
    if (child) {
      // A group that opens again loads its rows again, and the rows of the open groups in it.
      for (const nested of this.nodes(child)) nested.invalidate()
      child.cache.refresh(true)
      this.childNodes.delete(id)
    }
    this.setExpanded(id, !open)
    this.schedule()
  }

  protected flush() {
    const key = this.queryKey
    if (key !== this.key) {
      if (this.key !== null) this.reset()
      this.key = key
    }
    // The local range of each node in view.
    const ranges = new Map<GroupNode<Row>, [number, number]>()
    const [start, end] = this.range
    for (let i = start; i < Math.max(end, start + 1); i++) {
      const { node, local } = this.locate(i)
      const r = ranges.get(node)
      ranges.set(node, r ? [Math.min(r[0], local), Math.max(r[1], local + 1)] : [local, local + 1])
    }
    for (const [node, [from, to]] of ranges) {
      node.cache.ensure(from, to)
      // An open group with no rows has no row in view that loads it. Its rows can be there again.
      for (const child of node.children) {
        if (child.count === 0 && child.index >= from && child.index < to) child.cache.ensure(0, 1)
      }
    }
  }

  private reset() {
    this.clear(this.root)
    this.childNodes.clear()
    this.root = this.node([], 0)
    this.grandTotal = undefined
  }

  private clear(node: GroupNode<Row>) {
    node.cache.refresh(true)
    for (const child of node.children) this.clear(child)
  }

  private nodes(node: GroupNode<Row> = this.root): GroupNode<Row>[] {
    return [node, ...node.children.flatMap(c => this.nodes(c))]
  }

  /** The root and each node that was made, also of a group that is not in the rows now. */
  private get allNodes(): GroupNode<Row>[] {
    return [this.root, ...this.childNodes.values()]
  }

  /** The rows of these nodes changed. */
  private invalidate(nodes: readonly GroupNode<Row>[]) {
    this.changes++
    for (const node of nodes) node.invalidate()
  }

  /** Load the rows again. Without `purge` the old rows stay on screen until the new rows come. */
  refresh({ purge = false }: { purge?: boolean } = {}) {
    if (purge) this.reset()
    else this.invalidate(this.allNodes)
    this.schedule()
  }

  retryFailed() {
    for (const node of this.nodes()) node.cache.retryFailed()
  }

  /** Apply a transaction to the node of its route. Adds and removes reload that node. */
  applyTransaction(tx: Transaction<Row>) {
    const route = tx.route ?? []
    const node = this.allNodes.find(n => sameRoute(n.route, route))
    if (!node) return
    if (tx.update?.length) node.cache.update(tx.update, row => this.rowId(row))
    if (tx.add?.length || tx.remove?.length) {
      this.invalidate([node])
      this.schedule()
    }
  }
}
