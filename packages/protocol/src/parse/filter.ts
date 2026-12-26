import { isPlainObject, isString } from '@sindresorhus/is'
import { LIMITS } from '../limits'
import {
  FILTER_OPS,
  type ColumnSchema,
  type ColumnType,
  type FilterNode,
  type FilterOp,
} from '../types'
import { get, type Reader, type Rec } from './reader'

const SCALAR_OPS = new Set<FilterOp>([
  'eq',
  'ne',
  'lt',
  'lte',
  'gt',
  'gte',
  'contains',
  'startsWith',
  'endsWith',
])
const TEXT_OPS = new Set<FilterOp>(['contains', 'startsWith', 'endsWith'])
const ORDER_OPS = new Set<FilterOp>(['lt', 'lte', 'gt', 'gte', 'between'])

/** True when the op makes sense for the column type. */
export function opFitsType(op: FilterOp, type: ColumnType): boolean {
  if (TEXT_OPS.has(op)) return type === 'string'
  if (op === 'inRange') return type === 'date'
  if (ORDER_OPS.has(op)) return type !== 'boolean'
  return true
}

const allows = (col: ColumnSchema, op: FilterOp) =>
  col.filter?.includes(op) === true && opFitsType(op, col.type)

const isFilterOp = (op: unknown): op is FilterOp =>
  isString(op) && (FILTER_OPS as readonly string[]).includes(op)

/** Reads one filter tree. It stops at the first limit that the tree exceeds. */
export class FilterParser {
  private nodes = 0
  private values = 0
  private stopped = false

  constructor(private readonly reader: Reader) {}

  node(input: unknown, path: string, depth: number): FilterNode | undefined {
    if (this.stopped || this.exceeds(path, depth)) return undefined
    if (!isPlainObject(input)) return this.reader.err(path, 'invalid', 'must be an object')
    const op = get(input, 'op')
    if (op === 'and' || op === 'or') return this.join(input, op, path, depth)
    return op === 'not' ? this.not(input, path, depth) : this.leaf(input, op, path)
  }

  private not(input: Rec, path: string, depth: number): FilterNode | undefined {
    const o = this.reader.obj(input, path, ['op', 'node'])!
    const node = this.node(get(o, 'node'), `${path}.node`, depth + 1)
    return node && { op: 'not', node }
  }

  private stop(path: string, code: 'too_deep' | 'too_long', message: string): true {
    this.reader.err(path, code, message)
    this.stopped = true
    return true
  }

  private exceeds(path: string, depth: number): boolean {
    if (depth > LIMITS.maxFilterDepth)
      return this.stop(path, 'too_deep', `filter depth is at most ${LIMITS.maxFilterDepth}`)
    if (++this.nodes > LIMITS.maxFilterNodes)
      return this.stop('filter', 'too_long', `at most ${LIMITS.maxFilterNodes} filter nodes`)
    return false
  }

  private join(input: Rec, op: 'and' | 'or', path: string, depth: number): FilterNode | undefined {
    const o = this.reader.obj(input, path, ['op', 'nodes'])!
    const nodes = this.reader.list(get(o, 'nodes'), `${path}.nodes`, LIMITS.maxList, 1)
    if (!nodes) return undefined
    const out: FilterNode[] = []
    for (let i = 0; i < nodes.length && !this.stopped; i++) {
      const n = this.node(nodes[i], `${path}.nodes[${i}]`, depth + 1)
      if (n) out.push(n)
    }
    return out.length === nodes.length ? { op, nodes: out } : undefined
  }

  private leaf(input: Rec, op: unknown, path: string): FilterNode | undefined {
    if (!isFilterOp(op)) {
      this.reader.obj(input, path, ['column', 'op', 'value'])
      return this.reader.err(`${path}.op`, 'invalid', 'unknown op')
    }
    const noValue = op === 'blank' || op === 'notBlank'
    this.reader.obj(input, path, noValue ? ['column', 'op'] : ['column', 'op', 'value'])
    const col = this.reader.column(get(input, 'column'), `${path}.column`)
    if (!col) return undefined
    if (!allows(col, op)) {
      const message = `op "${op}" is not allowed on "${col.name}"`
      return this.reader.err(`${path}.op`, 'op_not_allowed', message)
    }
    if (noValue) return { column: col.name, op }
    const value = this.value(get(input, 'value'), op, col, `${path}.value`)
    return value === undefined ? undefined : ({ column: col.name, op, value } as FilterNode)
  }

  private value(raw: unknown, op: FilterOp, col: ColumnSchema, path: string) {
    return SCALAR_OPS.has(op)
      ? this.reader.scalar(raw, col.type, path)
      : this.list(raw, op, col, path)
  }

  /** The values of `in` and `notIn`, or the two ends of a range. */
  private list(raw: unknown, op: FilterOp, col: ColumnSchema, path: string) {
    const [min, max] = op === 'in' || op === 'notIn' ? [1, LIMITS.maxList] : [2, 2]
    const items = this.reader.list(raw, path, max, min)
    if (!items) return undefined
    this.values += items.length
    if (this.values > LIMITS.maxFilterValues) {
      this.stop(path, 'too_long', `at most ${LIMITS.maxFilterValues} values in one filter`)
      return undefined
    }
    return this.reader.each(items, (v, i) => this.reader.scalar(v, col.type, `${path}[${i}]`))
  }
}
