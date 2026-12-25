import { isArray, isNullOrUndefined, isPlainObject, isString } from '@sindresorhus/is'

/** The filter ops of a column type. The names are the leaf ops of the Lattice protocol. */
export type FilterOp =
  | 'eq'
  | 'ne'
  | 'lt'
  | 'lte'
  | 'gt'
  | 'gte'
  | 'in'
  | 'notIn'
  | 'contains'
  | 'startsWith'
  | 'endsWith'
  | 'blank'
  | 'notBlank'
  | 'between'

/** A filter value of a typed column: an op and its operand. A string operand is parsed first. */
export interface TypedFilter {
  op: FilterOp
  value?: unknown
}

const FILTER_OPS: ReadonlySet<string> = new Set<FilterOp>([
  'eq',
  'ne',
  'lt',
  'lte',
  'gt',
  'gte',
  'in',
  'notIn',
  'contains',
  'startsWith',
  'endsWith',
  'blank',
  'notBlank',
  'between',
])

/** True for an object with a known filter op. The engine gives filter values as `unknown`. */
export function isTypedFilter(value: unknown): value is TypedFilter {
  return isPlainObject(value) && isString(value['op']) && FILTER_OPS.has(value['op'])
}

/**
 * A column type: how one kind of value compares, shows as text, reads from text, filters and
 * aggregates. `compare`, `format` and `sum` get values that are not `null` or `undefined`.
 */
export interface ColumnType<T> {
  readonly name: string
  /** `true` when the input is a value of the type, not text to parse. */
  isValue(input: unknown): input is T
  /** Gives a negative number, zero or a positive number. */
  compare(a: T, b: T): number
  /** Shows the value as text in a locale (default: the runtime locale). Empty for no value. */
  format(value: T | null | undefined, locale?: string): string
  /**
   * Optional. Text of the value that is the same in all locales, such as `1234.5` for a number.
   * The text filter ops also test it, so `1234` finds `1,234`.
   */
  plain?(value: T): string
  /** Reads a value from text in a locale. Bad text gives `undefined`. It never throws. */
  parse(text: string, locale?: string): T | undefined
  /** The default filter ops, the first op first. */
  readonly filterOps: readonly FilterOp[]
  /** The default aggregation function name (an engine `aggregationFns` key). */
  readonly aggregate: 'sum' | 'count'
  /** An exact sum, when the type has one. `columnType` uses it as the aggregation. */
  sum?(values: readonly (T | null | undefined)[]): T | undefined
  /** All the values, in order, for a type with a closed set (an enum). Editors list them. */
  values?(): readonly T[]
}

const isEmpty = (v: unknown) => isNullOrUndefined(v) || v === ''

/** Turns a filter operand into a value of the type: it parses a string operand. */
function operand<T>(type: ColumnType<T>, input: unknown): T | undefined {
  if (type.isValue(input)) return input
  return isString(input) ? type.parse(input) : undefined
}

/** Compares the value with a filter operand. An operand that does not parse gives `undefined`. */
function compareTo<T>(type: ColumnType<T>, value: T, input: unknown): number | undefined {
  const o = operand(type, input)
  return o === undefined ? undefined : type.compare(value, o)
}

type TextOp = 'contains' | 'startsWith' | 'endsWith'
type OrderOp = 'eq' | 'ne' | 'lt' | 'lte' | 'gt' | 'gte'

/** One test on the order. An operand that does not parse is not equal, and has no order. */
function matchesOrder(op: OrderOp, order: number | undefined): boolean {
  if (order === undefined) return op === 'ne'
  switch (op) {
    case 'eq':
      return order === 0
    case 'ne':
      return order !== 0
    case 'lt':
      return order < 0
    case 'lte':
      return order <= 0
    case 'gt':
      return order > 0
    case 'gte':
      return order >= 0
  }
}

const isInList = <T>(type: ColumnType<T>, value: T, list: unknown) =>
  isArray(list) && list.some(x => compareTo(type, value, x) === 0)

/** An empty bound, or a bound that does not parse, is open. */
function matchesBetween<T>(type: ColumnType<T>, value: T, bounds: unknown): boolean {
  const [min, max] = isArray(bounds) ? bounds : []
  const lo = isEmpty(min) ? undefined : compareTo(type, value, min)
  const hi = isEmpty(max) ? undefined : compareTo(type, value, max)
  return (lo ?? 0) >= 0 && (hi ?? 0) <= 0
}

/** Tests the text in the runtime locale, and the plain text of the type. Case is ignored. */
function matchesText<T>(type: ColumnType<T>, value: T, op: TextOp, input: unknown): boolean {
  const needle = String(input ?? '').toLowerCase()
  const shown = type.format(value).toLowerCase()
  const texts = type.plain ? [shown, type.plain(value).toLowerCase()] : [shown]
  switch (op) {
    case 'contains':
      return texts.some(t => t.includes(needle))
    case 'startsWith':
      return texts.some(t => t.startsWith(needle))
    case 'endsWith':
      return texts.some(t => t.endsWith(needle))
  }
}

/** True for a value that a sort, a filter and a sum use: not blank, and of the type. */
const isTyped = <T>(type: ColumnType<T>, value: unknown): value is T =>
  !isEmpty(value) && type.isValue(value)

/** True when the value passes the filter. A value that is not blank fails only `blank`. */
export function matchesFilter<T>(
  type: ColumnType<T>,
  value: unknown,
  filter: TypedFilter,
): boolean {
  if (filter.op === 'blank') return isEmpty(value)
  if (filter.op === 'notBlank') return !isEmpty(value)
  if (!isTyped(type, value)) return false
  switch (filter.op) {
    case 'in':
      return isInList(type, value, filter.value)
    case 'notIn':
      return !isInList(type, value, filter.value)
    case 'between':
      return matchesBetween(type, value, filter.value)
    case 'contains':
    case 'startsWith':
    case 'endsWith':
      return matchesText(type, value, filter.op, filter.value)
    default:
      return matchesOrder(filter.op, compareTo(type, value, filter.value))
  }
}

/**
 * A tree of typed filters on one column: `and`, `or` and `not` nodes with typed leaves. The UI
 * writes one, for example a set filter with "(Blanks)": `in` or `blank`.
 */
export type TypedFilterTree =
  | TypedFilter
  | { op: 'and' | 'or'; nodes: readonly TypedFilterTree[] }
  | { op: 'not'; node: TypedFilterTree }

const isJoin = (v: unknown): v is { op: 'and' | 'or'; nodes: readonly unknown[] } =>
  isPlainObject(v) && (v['op'] === 'and' || v['op'] === 'or') && isArray(v['nodes'])

const isNot = (v: unknown): v is { op: 'not'; node: unknown } =>
  isPlainObject(v) && v['op'] === 'not' && isPlainObject(v['node'])

/** A leaf that needs a value and has none. */
const isEmptyLeaf = (leaf: Record<PropertyKey, unknown>) =>
  leaf['op'] !== 'blank' && leaf['op'] !== 'notBlank' && isEmpty(leaf['value'])

/** True for a typed filter or a tree of them. */
export function isTypedFilterTree(value: unknown): value is TypedFilterTree {
  if (isJoin(value)) return value.nodes.every(isTypedFilterTree)
  if (isNot(value)) return isTypedFilterTree(value.node)
  return isTypedFilter(value)
}

/** True when the value passes a tree: `and` needs all leaves, `or` one, `not` none. */
export function matchesFilterTree<T>(
  type: ColumnType<T>,
  value: unknown,
  tree: TypedFilterTree,
): boolean {
  if ('nodes' in tree) {
    const test = (n: TypedFilterTree) => matchesFilterTree(type, value, n)
    return tree.op === 'and' ? tree.nodes.every(test) : tree.nodes.some(test)
  }
  if ('node' in tree) return !matchesFilterTree(type, value, tree.node)
  return matchesFilter(type, value, tree)
}

/** The part of an engine row that a typed sort or filter reads. */
interface ValueRow {
  getValue(columnId: string): unknown
}

/** The part of an engine aggregation context that a typed aggregation reads. */
interface AggregateContext {
  readonly rows: readonly ValueRow[]
  // Method syntax: the engine's `getValue` takes its own row type.
  getValue(row: ValueRow): unknown
}

/** What `columnType` adds to a column def. */
export interface TypedColumnParts<T> {
  sortFn: (a: ValueRow, b: ValueRow, columnId: string) => number
  sortUndefined: 'last'
  filterFn: ((row: ValueRow, columnId: string, filter: unknown) => boolean) & {
    autoRemove: (filter: unknown) => boolean
  }
  aggregationFn: { aggregate(context: AggregateContext): unknown }
  meta: { columnType: ColumnType<T> }
}

/** The result of `columnType`: the def, with the typed parts that the def does not set. */
export type TypedColumnDef<T, D extends { meta?: object }> = Omit<
  TypedColumnParts<T>,
  keyof D | 'meta'
> &
  Omit<D, 'meta'> & { meta: NonNullable<D['meta']> & { columnType: ColumnType<T> } }

/**
 * Adds a column type to a column def: `sortFn`, `filterFn`, `aggregationFn` and
 * `meta.columnType`. The aggregation is the type `sum`, or else a count of the values that are
 * not blank. Values in `def` win, so a def can still set its own functions.
 * A `null` value sorts as the largest value. The engine sorts `undefined` last.
 */
// `object &` keeps the constraint from being a weak type. A def such as `{ accessorKey }` has no
// key in common with `{ meta?: object }` alone, so `D` would fall back to the constraint.
export function columnType<T, D extends object & { meta?: object }>(
  type: ColumnType<T>,
  def: D,
): TypedColumnDef<T, D> {
  const compare = (a: unknown, b: unknown) => {
    const aIsTyped = isTyped(type, a)
    const bIsTyped = isTyped(type, b)
    if (aIsTyped && bIsTyped) return type.compare(a, b)
    return Number(bIsTyped) - Number(aIsTyped)
  }
  const sum = type.sum?.bind(type)
  return {
    sortFn: (a: ValueRow, b: ValueRow, columnId: string) =>
      compare(a.getValue(columnId), b.getValue(columnId)),
    sortUndefined: 'last' as const,
    filterFn: Object.assign(
      // A value that is not a typed filter (or a tree of them) does not filter the rows.
      (row: ValueRow, columnId: string, filter: unknown) =>
        !isTypedFilterTree(filter) || matchesFilterTree(type, row.getValue(columnId), filter),
      {
        // A tree stays: only an empty leaf removes the filter.
        autoRemove: (filter: unknown) =>
          !isPlainObject(filter) || (!isJoin(filter) && !isNot(filter) && isEmptyLeaf(filter)),
      },
    ),
    // An inline definition, not a registry name: the type cannot know the table's registry.
    aggregationFn: {
      aggregate: (context: AggregateContext) => {
        const values = context.rows.map(r => context.getValue(r))
        // A value that is not of the type has no part in the sum, as in a sort and a filter.
        return sum
          ? sum(values.filter((v): v is T => isTyped(type, v)))
          : values.filter(v => !isEmpty(v)).length
      },
    },
    ...def,
    meta: { ...def.meta, columnType: type },
  }
}
