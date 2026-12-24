// The "group keys" option of `GroupFilter`: the filter of each source column stays here, and the
// table gets one filter, the group key paths of the rows that pass, on a column with the engine
// `filterFn_groupKeys`. Give `setFilter` and `getFilter` to `GroupFilter`. The paths follow a
// change of the filters, of the grouping and of the table data.
import { tracked } from '@glimmer/tracking'
import is from '@sindresorhus/is'
import type { FilterNode } from '@ember-lattice/protocol'
import { rowMatches } from './filter-fns.ts'
import type { UiTable } from '../types.ts'

/** A key that no row has: a path list that keeps no row (an empty list removes the filter). */
const NO_GROUP = Symbol('no group')

const pathId = (keys: readonly unknown[]) =>
  JSON.stringify(keys, (_k, v: unknown) => (is.bigint(v) ? `${v}n` : v))

export class GroupKeysFilter {
  @tracked private nodes: Record<string, FilterNode> = {}
  private readonly table: UiTable
  /** The column with `filterFn_groupKeys`. */
  private readonly columnId: string

  private data: unknown
  private readonly subscriptions: Array<{ unsubscribe(): void } | undefined>

  constructor(table: UiTable, columnId: string) {
    this.table = table
    this.columnId = columnId
    this.data = table.optionsStore?.get().data
    // New data can change the groups that pass: make the paths again.
    this.subscriptions = [
      table.optionsStore?.subscribe(options => {
        if (options.data === this.data) return
        this.data = options.data
        this.refresh()
      }),
      table.atoms.grouping?.subscribe?.(() => this.refresh()),
    ]
  }

  private refresh() {
    if (Object.keys(this.nodes).length) this.write()
  }

  /** Stops the updates on a data or a grouping change. Call it when the group filter goes away. */
  destroy() {
    for (const s of this.subscriptions) s?.unsubscribe()
  }

  private write() {
    this.table.getColumn?.(this.columnId)?.setFilterValue?.(this.paths())
  }

  getFilter = (columnId: string): FilterNode | undefined => this.nodes[columnId]

  setFilter = (columnId: string, node: FilterNode | undefined) => {
    const next = { ...this.nodes }
    if (node) next[columnId] = node
    else delete next[columnId]
    this.nodes = next
    this.write()
  }

  /**
   * The distinct group key paths of the core rows that pass all the source filters, to the
   * deepest filtered group level. `undefined` when no source column has a filter.
   */
  private paths(): unknown[][] | undefined {
    const nodes = Object.entries(this.nodes)
    if (nodes.length === 0) return undefined
    const grouping = this.table.atoms.grouping?.get() ?? []
    const levels = nodes.map(([id]) => grouping.indexOf(id))
    const keyIds = levels.includes(-1) ? grouping : grouping.slice(0, Math.max(...levels) + 1)
    const paths = new Map<string, unknown[]>()
    for (const row of this.rowsOf(nodes.map(([, node]) => node))) {
      const keys = keyIds.map(id => row.getValue(id))
      paths.set(pathId(keys), keys)
    }
    return paths.size ? [...paths.values()] : [[NO_GROUP]]
  }

  /** The core rows that pass all the filters. */
  private rowsOf(nodes: FilterNode[]) {
    const table = this.table
    const model = table.getCoreRowModel?.() ?? table.getRowModel()
    return (model.flatRows ?? model.rows).filter(row =>
      nodes.every(node => rowMatches(node, { getValue: id => row.getValue(id), table })),
    )
  }
}

/** The `@setFilter` and `@getFilter` of a `GroupFilter` that filters by group keys. */
export const groupKeysFilter = (table: UiTable, columnId: string) =>
  new GroupKeysFilter(table, columnId)
