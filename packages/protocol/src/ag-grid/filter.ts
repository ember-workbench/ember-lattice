import { isBoolean, isNull, isNumber, isString } from '@sindresorhus/is'
import { LIMITS } from '../limits'
import type { ColumnType, FilterNode, Scalar } from '../types'
import { arr, fail, get, isAbsent, rec, str, type Rec } from './read'

/**
 * A filter that no row passes, for an empty set selection: Lattice `in` lists are never empty.
 * shortcut: the column must allow `blank` and `notBlank`; add a protocol `false` node if that is a problem.
 */
const nothing = (column: string): FilterNode => ({
  op: 'and',
  nodes: [
    { column, op: 'blank' },
    { column, op: 'notBlank' },
  ],
})

/** Join the non-null nodes. One node stays as it is; no nodes is no filter. */
function all(op: 'and' | 'or', nodes: (FilterNode | null)[]): FilterNode | null {
  const list = nodes.filter((n): n is FilterNode => n !== null)
  if (list.length === 0) return null
  return list.length === 1 ? list[0]! : { op, nodes: list }
}

/** The AG Grid filter options that are one Lattice op with one value. */
const VALUE_OPS = new Map<unknown, Extract<FilterNode, { value: Scalar }>['op']>([
  ['equals', 'eq'],
  ['notEqual', 'ne'],
  ['lessThan', 'lt'],
  ['lessThanOrEqual', 'lte'],
  ['greaterThan', 'gt'],
  ['greaterThanOrEqual', 'gte'],
  ['contains', 'contains'],
  ['startsWith', 'startsWith'],
  ['endsWith', 'endsWith'],
])

/** The `filterType` values of a leaf of the advanced model. */
const ADVANCED_KINDS = new Map<unknown, 'scalar' | 'date'>([
  ['text', 'scalar'],
  ['object', 'scalar'],
  ['number', 'scalar'],
  ['date', 'date'],
  ['dateString', 'date'],
  ['dateTime', 'date'],
  ['dateTimeString', 'date'],
])

/** One filter condition: an option such as `inRange`, and its values. */
interface Condition {
  type: unknown
  from?: unknown
  to?: unknown
  kind: 'scalar' | 'date'
}

function joinOp(type: unknown, what: string): 'and' | 'or' {
  if (type !== 'AND' && type !== 'OR') return fail(`${what} must be "AND" or "OR"`)
  return type === 'AND' ? 'and' : 'or'
}

function setType(type: unknown): 'isAnyOf' | 'isNoneOf' {
  if (type !== 'isAnyOf' && type !== 'isNoneOf')
    return fail('set type must be "isAnyOf" or "isNoneOf"')
  return type
}

const unknownFilter = (filterType: unknown) =>
  fail(
    filterType === 'bigint'
      ? 'bigint filters have no Lattice mapping'
      : `unknown filterType "${String(filterType)}"`,
  )

function toNumber(column: string, v: string): number {
  const n = Number(v)
  return v.trim() !== '' && Number.isFinite(n) ? n : fail(`"${v}" is not a number for "${column}"`)
}

function toBoolean(v: string): boolean {
  if (v !== 'true' && v !== 'false') return fail(`"${v}" is not a boolean`)
  return v === 'true'
}

/** Translates the two filter grammars of AG Grid into the Lattice filter tree. */
export class Translator {
  constructor(
    private readonly types: Map<string, ColumnType>,
    private readonly inclusive: boolean,
  ) {}

  /** AG Grid sends group keys and set values as strings. */
  coerce(column: string, v: string): Scalar {
    const type = this.types.get(column)
    if (type === 'number') return toNumber(column, v)
    return type === 'boolean' ? toBoolean(v) : v
  }

  filterModel(model: unknown): FilterNode | null {
    if (isAbsent(model)) return null
    const m = rec(model, 'filterModel')
    const ft = get(m, 'filterType')
    // The advanced model is one node: a join, or a leaf with a colId. The column model is keyed by colId.
    if (ft === 'join' || (isString(ft) && isString(get(m, 'colId')))) return this.advanced(m, 1)
    const keys = Object.keys(m)
    if (keys.length > LIMITS.maxList) fail('filterModel has too many columns')
    return all(
      'and',
      keys.map(colId => this.column(colId, m[colId], 1)),
    )
  }

  private column(colId: string, model: unknown, depth: number): FilterNode | null {
    if (depth > 3) fail('filter model is nested too deep')
    if (isAbsent(model)) return null
    const m = rec(model, `filterModel.${colId}`)
    const children = (models: unknown, what: string) =>
      arr(models, what).map(c => this.column(colId, c, depth + 1))
    if (get(m, 'filterType') === 'multi') {
      const models = get(m, 'filterModels')
      return isAbsent(models) ? null : all('and', children(models, 'filterModels'))
    }
    if (Object.hasOwn(m, 'operator')) {
      const op = joinOp(get(m, 'operator'), 'operator')
      return all(op, children(get(m, 'conditions'), 'conditions'))
    }
    return this.columnLeaf(colId, m)
  }

  private columnLeaf(colId: string, m: Rec): FilterNode | null {
    const type = get(m, 'type')
    const ft = get(m, 'filterType')
    switch (ft) {
      case 'set':
        return this.set(colId, arr(get(m, 'values'), 'values'), 'isAnyOf')
      case 'date': {
        const [from, to] = [get(m, 'dateFrom'), get(m, 'dateTo')]
        return this.simple(colId, { type, from, to, kind: 'date' })
      }
      case undefined:
      case 'text':
      case 'number':
        return this.simple(colId, { type, ...ends(m), kind: 'scalar' })
      default:
        return unknownFilter(ft)
    }
  }

  private advanced(m: Rec, depth: number): FilterNode | null {
    if (depth > LIMITS.maxFilterDepth)
      fail(`advanced filter depth is at most ${LIMITS.maxFilterDepth}`)
    if (get(m, 'filterType') !== 'join') return this.advancedLeaf(m)
    const op = joinOp(get(m, 'type'), 'join type')
    const conditions = arr(get(m, 'conditions'), 'conditions').map(c =>
      this.advanced(rec(c, 'condition'), depth + 1),
    )
    return all(op, conditions)
  }

  private advancedLeaf(m: Rec): FilterNode | null {
    const colId = str(get(m, 'colId'), 'colId')
    const type = get(m, 'type')
    const ft = get(m, 'filterType')
    if (ft === 'set') {
      const kind = setType(type)
      return this.set(colId, arr(get(m, 'values'), 'values'), kind)
    }
    if (ft === 'boolean') {
      const isValue = ['true', 'false'].some(v => v === type)
      return isValue
        ? { column: colId, op: 'eq', value: type === 'true' }
        : this.simple(colId, { type, kind: 'scalar' })
    }
    const kind = ADVANCED_KINDS.get(ft) ?? unknownFilter(ft)
    return this.simple(colId, { type, ...ends(m), kind })
  }

  private set(colId: string, values: unknown[], type: 'isAnyOf' | 'isNoneOf'): FilterNode | null {
    const hasNull = values.some(isNull)
    const keys = values.filter(v => !isNull(v)).map(v => this.coerce(colId, str(v, 'set value')))
    const any = type === 'isAnyOf'
    const nodes: FilterNode[] = []
    if (keys.length) nodes.push({ column: colId, op: any ? 'in' : 'notIn', value: keys })
    if (hasNull) nodes.push({ column: colId, op: any ? 'blank' : 'notBlank' })
    return any ? (all('or', nodes) ?? nothing(colId)) : all('and', nodes)
  }

  private simple(column: string, condition: Condition): FilterNode | null {
    const { type } = condition
    if (isAbsent(type) || type === 'empty') return null
    if (type === 'blank' || type === 'notBlank') return { column, op: type }
    const value = (v: unknown) => valueOf(column, v, condition.kind)
    const op = VALUE_OPS.get(type)
    if (op) return { column, op, value: value(condition.from) }
    if (type === 'notContains')
      return { op: 'not', node: { column, op: 'contains', value: value(condition.from) } }
    if (type === 'inRange') return this.range(column, value(condition.from), value(condition.to))
    // Date presets (today, last7Days, ...) depend on the clock and time zone; custom options run client code.
    return fail(`${column}: filter option "${String(type)}" has no Lattice mapping`)
  }

  private range(column: string, low: Scalar, high: Scalar): FilterNode {
    if (this.inclusive) return { column, op: 'between', value: [low, high] }
    return {
      op: 'and',
      nodes: [
        { column, op: 'gt', value: low },
        { column, op: 'lt', value: high },
      ],
    }
  }
}

const ends = (m: Rec) => ({ from: get(m, 'filter'), to: get(m, 'filterTo') })

function valueOf(column: string, v: unknown, kind: 'scalar' | 'date'): Scalar {
  if (kind === 'date') return str(v, `${column} date`).replace(' ', 'T')
  if (isString(v) || isNumber(v) || isBoolean(v)) return v
  return fail(`${column}: the filter value is missing`)
}
