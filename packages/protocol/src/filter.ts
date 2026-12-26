import { cell, compareValues, type Value } from './compare'
import type { AllowList, ColumnSchema, ColumnType, FilterNode, FilterOp, Row } from './types'

/** `undefined` is the result of an op that the protocol does not have. */
type Tri = boolean | null | undefined
type Leaf = Extract<FilterNode, { column: string }>
type ValueLeaf = Extract<Leaf, { value: unknown }>

/** The ops that compare the cell with one value. */
const COMPARE = new Map<FilterOp, (c: number) => boolean>([
  ['eq', c => c === 0],
  ['ne', c => c !== 0],
  ['lt', c => c < 0],
  ['lte', c => c <= 0],
  ['gt', c => c > 0],
  ['gte', c => c >= 0],
])

/** The ops that look for a text in the cell. Both texts are in lower case. */
const TEXT = new Map<FilterOp, (cell: string, value: string) => boolean>([
  ['contains', (cell, value) => cell.includes(value)],
  ['startsWith', (cell, value) => cell.startsWith(value)],
  ['endsWith', (cell, value) => cell.endsWith(value)],
])

/** SQL three-valued logic: a comparison with null is unknown (`null`), and only `true` keeps a row. */
function test(node: FilterNode, row: Row, cols: Map<string, ColumnSchema>): Tri {
  if (node.op === 'and' || node.op === 'or') {
    // One `false` decides an `and`, and one `true` decides an `or`.
    const decides = node.op === 'or'
    let r: Tri = !decides
    for (const n of node.nodes) {
      const t = test(n, row, cols)
      if (t === decides) return t
      if (t === null) r = null
    }
    return r
  }
  if (node.op === 'not') {
    const t = test(node.node, row, cols)
    return t === null ? null : !t
  }
  return testLeaf(node, row, cols)
}

function testLeaf(node: Leaf, row: Row, cols: Map<string, ColumnSchema>): Tri {
  const v = cell(row, node.column)
  const blank = v === null || v === ''
  if (node.op === 'blank') return blank
  if (node.op === 'notBlank') return !blank
  return v === null
    ? null
    : testValue(node as ValueLeaf, v, cols.get(node.column)?.type ?? 'string')
}

function testValue(node: ValueLeaf, v: Value, type: ColumnType): boolean | undefined {
  const text = TEXT.get(node.op)
  if (text) return text(String(v).toLowerCase(), String(node.value).toLowerCase())
  const compare = COMPARE.get(node.op)
  if (compare) return compare(compareValues(v, node.value, type))
  return testList(node, v, type)
}

function testList(node: ValueLeaf, v: Value, type: ColumnType): boolean | undefined {
  const cmp = (x: Value) => compareValues(v, x, type)
  switch (node.op) {
    case 'in':
      return node.value.some(x => cmp(x) === 0)
    case 'notIn':
      return !node.value.some(x => cmp(x) === 0)
    case 'between':
      return cmp(node.value[0]) >= 0 && cmp(node.value[1]) <= 0
    case 'inRange':
      return cmp(node.value[0]) >= 0 && cmp(node.value[1]) < 0
    default:
      return undefined
  }
}

const columnMaps = new WeakMap<AllowList, Map<string, ColumnSchema>>()

/**
 * True when the filter tree keeps the row: the row test of `evaluate`, with SQL three-valued
 * logic. The allow-list gives the column types. Call `parseRowsRequest` first for input you do not
 * trust. A column that is not in the allow-list compares as a string.
 */
export function matchesFilter(node: FilterNode, row: Row, allowList: AllowList): boolean {
  let cols = columnMaps.get(allowList)
  if (!cols) {
    cols = new Map(allowList.map(c => [c.name, c]))
    columnMaps.set(allowList, cols)
  }
  return test(node, row, cols) === true
}
