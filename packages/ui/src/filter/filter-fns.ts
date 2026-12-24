// The filter functions of the UI. Every filter UI writes a protocol `FilterNode` as the column
// filter value, so one filter function applies all of them, and a server gets the same tree.
// The row test is the protocol's own `matchesFilter`, so the client and a server keep the same rows.
import is from '@sindresorhus/is'
import { compareBigInt, constructFilterFn, toBigInt } from '@ember-lattice/core'
import { matchesFilter } from '@ember-lattice/protocol'
import type { AllowList, ColumnType, FilterLeaf, FilterNode } from '@ember-lattice/protocol'
import { toProtocol } from './protocol-value.ts'
import { filterKind } from '../types.ts'
import type { FilterKind, UiColumn, UiTable } from '../types.ts'

/** The engine row and table, as the filter function sees them. */
interface FilterRow {
  getValue(columnId: string): unknown
  table?: { getColumn?(id: string): UiColumn | undefined }
}

interface Prepared {
  /** The tree, with each BigInt leaf (the protocol has no `bigint`) as a test of a boolean key (`$bigint0`, ...). */
  node: FilterNode
  columns: string[]
  allowList: AllowList
  bigint: Array<{ key: string; leaf: FilterLeaf }>
}

const TYPES: Record<FilterKind, ColumnType> = {
  text: 'string',
  set: 'string',
  number: 'number',
  bigint: 'string',
  date: 'date',
}

const isBlank = (v: unknown) => v === undefined || v === null || v === ''

/** True when a BigInt value passes a leaf. Values that are not integers never match. */
export function bigintMatches(leaf: FilterLeaf, value: unknown): boolean {
  if (leaf.op === 'blank') return isBlank(value)
  if (leaf.op === 'notBlank') return !isBlank(value)
  const v = toBigInt(value)
  if (v === undefined) return false
  const cmp = (operand: unknown) => {
    const o = toBigInt(operand)
    return o === undefined ? undefined : compareBigInt(v, o)
  }
  const operand: unknown = 'value' in leaf ? leaf.value : undefined
  switch (leaf.op) {
    case 'eq':
      return cmp(operand) === 0
    case 'ne':
      return cmp(operand) !== 0
    case 'lt':
      return (cmp(operand) ?? 0) < 0
    case 'lte':
      return (cmp(operand) ?? 1) <= 0
    case 'gt':
      return (cmp(operand) ?? 0) > 0
    case 'gte':
      return (cmp(operand) ?? -1) >= 0
    case 'between':
    case 'inRange': {
      const [lo, hi] = is.array(operand) ? operand : []
      return (cmp(lo) ?? -1) >= 0 && (cmp(hi) ?? 1) <= 0
    }
    case 'in':
    case 'notIn':
      return (is.array(operand) ? operand : []).some(o => cmp(o) === 0) === (leaf.op === 'in')
    default:
      return false
  }
}

/** Puts a boolean key test in place of each BigInt leaf. */
function rewrite(
  node: FilterNode,
  isBigInt: (column: string) => boolean,
  out: Prepared['bigint'],
): FilterNode {
  if (node.op === 'and' || node.op === 'or')
    return { op: node.op, nodes: node.nodes.map(n => rewrite(n, isBigInt, out)) }
  if (node.op === 'not') return { op: 'not', node: rewrite(node.node, isBigInt, out) }
  if (!isBigInt(node.column)) return node
  const key = `$bigint${out.length}`
  out.push({ key, leaf: node })
  return { column: key, op: 'eq', value: true }
}

function columnsOf(node: FilterNode, out: Set<string>): Set<string> {
  if (node.op === 'and' || node.op === 'or') node.nodes.forEach(n => columnsOf(n, out))
  else if (node.op === 'not') columnsOf(node.node, out)
  else out.add(node.column)
  return out
}

// The columns and the allow-list of a tree, made once for each filter value (the value object
// stays the same for all rows of one filter pass).
const prepared = new WeakMap<FilterNode, Prepared>()

function prepare(node: FilterNode, row: FilterRow): Prepared {
  let p = prepared.get(node)
  if (!p) {
    const kindOf = (name: string) => {
      const column = row.table?.getColumn?.(name)
      return column ? filterKind(column) : 'text'
    }
    const bigint: Prepared['bigint'] = []
    const tree = rewrite(node, name => kindOf(name) === 'bigint', bigint)
    const columns = [...columnsOf(tree, new Set())].filter(c => !c.startsWith('$bigint'))
    const allowList: AllowList = [
      ...columns.map(name => ({ name, type: TYPES[kindOf(name)] })),
      ...bigint.map(b => ({ name: b.key, type: 'boolean' as const })),
    ]
    p = { node: tree, columns, allowList, bigint }
    prepared.set(node, p)
  }
  return p
}

/** True when the tree keeps the engine row: the protocol's `matchesFilter`. */
export function rowMatches(node: FilterNode, row: FilterRow): boolean {
  const p = prepare(node, row)
  const record: Record<string, unknown> = {}
  for (const c of p.columns) record[c] = toProtocol(row.getValue(c))
  for (const b of p.bigint) record[b.key] = bigintMatches(b.leaf, row.getValue(b.leaf.column))
  return matchesFilter(p.node, record, p.allowList)
}

/**
 * The column filter function of every filter UI: the filter value is a `FilterNode`. Register it
 * as `node`: `tableFeatures({ ..., filterFns: latticeFilterFns })`, and give the column
 * `filterFn: 'node'`. An empty set filter (`in []`) stays a filter; only `undefined` removes it.
 */
export const filterFn_node = constructFilterFn({
  filter: (_value, filterValue, row) => rowMatches(filterValue as FilterNode, row),
  autoRemove: (value: unknown) => is.nullOrUndefined(value),
})

/** The filter functions to register in `tableFeatures({ filterFns })`. */
export const latticeFilterFns = { node: filterFn_node }

/** The global filter value: the quick filter text and the advanced filter tree. */
export interface GlobalFilterValue {
  quick?: string
  advanced?: FilterNode | null
}

const globalValue = (table: UiTable): GlobalFilterValue => {
  const value = table.atoms.globalFilter?.get()
  if (is.string(value)) return { quick: value }
  return is.plainObject(value) ? (value as GlobalFilterValue) : {}
}

/**
 * The global filter function: give it as the table option `globalFilterFn`. The engine calls it
 * for each column and keeps a row when one column passes. So a row passes when one column holds
 * the quick filter text and the advanced filter tree keeps the row.
 */
export const globalFilterFn = constructFilterFn({
  filter: (value, filterValue, row) => {
    const { quick, advanced } = filterValue as GlobalFilterValue
    if (advanced && !rowMatches(advanced, row)) return false
    return (
      !quick ||
      String(value ?? '')
        .toLowerCase()
        .includes(quick.toLowerCase())
    )
  },
})

function setGlobal(table: UiTable, next: GlobalFilterValue) {
  const empty = !next.quick && !next.advanced
  table.setGlobalFilter?.(empty ? undefined : next)
}

/** Sets the quick filter text. The advanced filter stays. */
export function setQuickFilter(table: UiTable, text: string) {
  setGlobal(table, { ...globalValue(table), quick: text })
}

/** Sets the advanced filter tree, or removes it with `null`. The quick filter stays. */
export function setAdvancedFilter(table: UiTable, node: FilterNode | null) {
  setGlobal(table, { ...globalValue(table), advanced: node })
}

/** The quick filter text of the table. */
export const quickFilterText = (table: UiTable): string => globalValue(table).quick ?? ''

/** The advanced filter tree of the table. */
export const advancedFilter = (table: UiTable): FilterNode | null =>
  globalValue(table).advanced ?? null
