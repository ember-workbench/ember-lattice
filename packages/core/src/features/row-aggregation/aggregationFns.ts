// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/features/row-aggregation/aggregationFns.ts @ 9.3.1.
import type { AggregationFnDef } from './rowAggregationFeature.types.ts'
import type { RowData } from '../../types/type-utils.ts'
import type { TableFeatures } from '../../types/TableFeatures.ts'

/**
 * Creates a typed context-based aggregation definition for a column or
 * aggregation-function registry.
 */
/* @__NO_SIDE_EFFECTS__ */
export function constructAggregationFn<
  TFeatures extends TableFeatures = TableFeatures,
  TData extends RowData = RowData,
  TValue = unknown,
  TResult = unknown,
>(
  definition: AggregationFnDef<TFeatures, TData, TValue, TResult>,
): AggregationFnDef<TFeatures, TData, TValue, TResult> {
  return definition
}

type RangeValue = Date | number

function isNumber(value: unknown): value is number {
  return typeof value === 'number'
}

function isValidDate(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime())
}

function getRangeKind(value: unknown): 'date' | 'number' | undefined {
  if (isNumber(value)) return 'number'
  if (isValidDate(value)) return 'date'
  return undefined
}

/** Comparable representation of a range value; `Date`s compare by time. */
function toRangeNumber(value: RangeValue): number {
  return value instanceof Date ? value.getTime() : value
}

/** The smallest and the largest of the values of one kind. The first valid value sets the kind. */
interface ValueRange {
  kind: 'date' | 'number' | undefined
  min: RangeValue | undefined
  max: RangeValue | undefined
  minNumber: number
  maxNumber: number
}

function emptyRange(): ValueRange {
  return { kind: undefined, min: undefined, max: undefined, minNumber: 0, maxNumber: 0 }
}

function addToRange(range: ValueRange, value: unknown): void {
  const kind = getRangeKind(value)
  if (!kind) return
  const valueNumber = toRangeNumber(value as RangeValue)
  if (range.kind === undefined) {
    range.kind = kind
    range.min = range.max = value as RangeValue
    range.minNumber = range.maxNumber = valueNumber
    return
  }
  if (kind !== range.kind) return
  if (valueNumber - range.minNumber < 0) {
    range.min = value as RangeValue
    range.minNumber = valueNumber
  }
  if (valueNumber - range.maxNumber > 0) {
    range.max = value as RangeValue
    range.maxNumber = valueNumber
  }
}

function rangeOfRows<TRow>(context: {
  rows: ReadonlyArray<TRow>
  getValue: (row: TRow) => unknown
}): ValueRange {
  const rows = context.rows
  const range = emptyRange()
  for (let i = 0; i < rows.length; i++) {
    addToRange(range, context.getValue(rows[i]!))
  }
  return range
}

function rangeOfValues(values: ReadonlyArray<unknown>): ValueRange {
  const range = emptyRange()
  for (let i = 0; i < values.length; i++) {
    addToRange(range, values[i])
  }
  return range
}

/**
 * Sums numeric selected-row values. Non-number values contribute zero. As in
 * the previous API, `NaN` is a number and therefore propagates through the sum.
 */
export const aggregationFn_sum = /* @__PURE__ */ constructAggregationFn<
  TableFeatures,
  RowData,
  unknown,
  number
>({
  aggregate: context => {
    const rows = context.rows
    let sum = 0
    for (let i = 0; i < rows.length; i++) {
      const value = context.getValue(rows[i]!)
      sum += typeof value === 'number' ? value : 0
    }
    return sum
  },
  merge: ({ subRowResults }) => {
    let sum = 0
    for (let i = 0; i < subRowResults.length; i++) {
      const value = subRowResults[i]
      if (isNumber(value)) sum += value
    }
    return sum
  },
})

/**
 * Finds the minimum numeric or Date value from the selected rows. Invalid value
 * types are ignored; `NaN` preserves the legacy numeric seeding behavior.
 */
export const aggregationFn_min = /* @__PURE__ */ constructAggregationFn<
  TableFeatures,
  RowData,
  unknown,
  RangeValue | undefined
>({
  aggregate: context => rangeOfRows(context).min,
  merge: ({ subRowResults }) => rangeOfValues(subRowResults).min,
})

/**
 * Finds the maximum numeric or Date value from the selected rows. Invalid value
 * types are ignored; `NaN` preserves the legacy numeric seeding behavior.
 */
export const aggregationFn_max = /* @__PURE__ */ constructAggregationFn<
  TableFeatures,
  RowData,
  unknown,
  RangeValue | undefined
>({
  aggregate: context => rangeOfRows(context).max,
  merge: ({ subRowResults }) => rangeOfValues(subRowResults).max,
})

/**
 * Finds the minimum and maximum numeric or Date values from the selected rows.
 * Empty inputs return
 * `[undefined, undefined]`, preserving the previous built-in result shape.
 */
export const aggregationFn_extent = /* @__PURE__ */ constructAggregationFn<
  TableFeatures,
  RowData,
  unknown,
  [RangeValue | undefined, RangeValue | undefined]
>({
  aggregate: context => {
    const { min, max } = rangeOfRows(context)
    return [min, max]
  },
  merge: ({ subRowResults }) => {
    const range = emptyRange()
    for (let i = 0; i < subRowResults.length; i++) {
      const [min, max] = subRowResults[i]!
      if (min === undefined || max === undefined) continue
      addToRange(range, min)
      addToRange(range, max)
    }
    return [range.min, range.max]
  },
})

/**
 * Averages number and number-like row values. Nullish and non-numeric values
 * are ignored; other values retain the legacy unary-plus coercion behavior.
 */
export const aggregationFn_mean = /* @__PURE__ */ constructAggregationFn<
  TableFeatures,
  RowData,
  unknown,
  number | undefined
>({
  aggregate: context => {
    const rows = context.rows
    let count = 0
    let sum = 0
    for (let i = 0; i < rows.length; i++) {
      const value = context.getValue(rows[i]!)
      if (value == null) continue
      const numberValue = typeof value === 'number' ? value : +value
      if (!Number.isNaN(numberValue)) {
        count++
        sum += numberValue
      }
    }
    return count ? sum / count : undefined
  },
})

/**
 * Computes the median of the numeric row values. Non-numeric values are
 * ignored, matching the `sum`/`min`/`max`/`mean` aggregations. Returns
 * `undefined` when no numeric values remain.
 */
export const aggregationFn_median = /* @__PURE__ */ constructAggregationFn<
  TableFeatures,
  RowData,
  unknown,
  number | undefined
>({
  aggregate: context => {
    const rows = context.rows
    const values: Array<number> = []
    for (let i = 0; i < rows.length; i++) {
      const value = context.getValue(rows[i]!)
      if (typeof value === 'number') values.push(value)
    }
    if (!values.length) return undefined
    values.sort((a, b) => a - b)
    const mid = Math.floor(values.length / 2)
    return values.length % 2 ? values[mid] : (values[mid - 1]! + values[mid]!) / 2
  },
})

/** Collects distinct row values using JavaScript `Set` semantics. */
export const aggregationFn_unique = /* @__PURE__ */ constructAggregationFn<
  TableFeatures,
  RowData,
  unknown,
  Array<unknown>
>({
  aggregate: context => {
    const rows = context.rows
    const values = new Set<unknown>()
    for (let i = 0; i < rows.length; i++) {
      values.add(context.getValue(rows[i]!))
    }
    return Array.from(values)
  },
})

/** Counts distinct row values using JavaScript `Set` semantics. */
export const aggregationFn_uniqueCount = /* @__PURE__ */ constructAggregationFn<
  TableFeatures,
  RowData,
  unknown,
  number
>({
  aggregate: context => {
    const rows = context.rows
    const values = new Set<unknown>()
    for (let i = 0; i < rows.length; i++) {
      values.add(context.getValue(rows[i]!))
    }
    return values.size
  },
})

/** Counts rows, independently of the column's values. */
export const aggregationFn_count = /* @__PURE__ */ constructAggregationFn<
  TableFeatures,
  RowData,
  unknown,
  number
>({
  aggregate: ({ rows }) => rows.length,
  merge: ({ subRowResults }) => {
    let count = 0
    for (let i = 0; i < subRowResults.length; i++) {
      const value = subRowResults[i]
      if (isNumber(value)) count += value
    }
    return count
  },
})

/** Returns the first row's value, including a nullish value. */
export const aggregationFn_first = /* @__PURE__ */ constructAggregationFn<
  TableFeatures,
  RowData,
  unknown,
  unknown
>({
  aggregate: context => (context.rows[0] ? context.getValue(context.rows[0]) : undefined),
  merge: ({ subRowResults }) => subRowResults[0],
})

/** Returns the last row's value, including a nullish value. */
export const aggregationFn_last = /* @__PURE__ */ constructAggregationFn<
  TableFeatures,
  RowData,
  unknown,
  unknown
>({
  aggregate: context => {
    const row = context.rows[context.rows.length - 1]
    return row ? context.getValue(row) : undefined
  },
  // Lattice: no `merge`. The last group does not always contain the last row.
})

/**
 * Full built-in registry. Register individual definitions for tree-shaking.
 *
 * @deprecated Import individual `aggregationFn_*` definitions instead for a
 * smaller bundle. This registry remains available for compatibility.
 */
export const aggregationFns = {
  sum: aggregationFn_sum,
  min: aggregationFn_min,
  max: aggregationFn_max,
  extent: aggregationFn_extent,
  mean: aggregationFn_mean,
  median: aggregationFn_median,
  unique: aggregationFn_unique,
  uniqueCount: aggregationFn_uniqueCount,
  count: aggregationFn_count,
  first: aggregationFn_first,
  last: aggregationFn_last,
}

export type BuiltInAggregationFn = keyof typeof aggregationFns
