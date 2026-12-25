// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/features/row-sorting/sortFns.ts @ 9.3.1.
import type { CreatedSortFn, SortFnDef } from './rowSortingFeature.types.ts'
import type { RowData } from '../../types/type-utils.ts'
import type { TableFeatures } from '../../types/TableFeatures.ts'
import type { Row } from '../../types/Row.ts'

/**
 * Regular expression used to split mixed text and numeric chunks.
 *
 * The alphanumeric sort functions use these chunks for natural sorting of
 * strings like `item2` before `item10`.
 */
export const reSplitAlphaNumeric = /([0-9]+)/gm

/**
 * Builds a `SortFn` from a value-level comparator plus an optional
 * `resolveDataValue` normalizer.
 *
 * The `sort` comparator receives both rows' data values, each already passed
 * through `resolveDataValue` when one is defined. Keeping normalization in the
 * resolver means a variant of an existing sorting function only has to swap
 * the resolver, not re-implement the comparison.
 *
 * The definition is attached to the returned function, so a variant can be
 * created by spreading a built-in sorting function and overriding what
 * differs:
 *
 * ```ts
 * const stripDiacritics = (value: string) =>
 *   value.normalize('NFD').replace(/\p{Diacritic}/gu, '')
 *
 * const alphanumericIgnoreDiacritics = constructSortFn({
 *   ...sortFn_alphanumeric,
 *   resolveDataValue: (value) =>
 *     stripDiacritics(sortFn_alphanumeric.resolveDataValue!(value)),
 * })
 * ```
 */
/* @__NO_SIDE_EFFECTS__ */
export function constructSortFn<
  TFeatures extends TableFeatures = TableFeatures,
  TData extends RowData = RowData,
  TResolved = unknown,
>(def: SortFnDef<TFeatures, TData, TResolved>): CreatedSortFn<TFeatures, TData, TResolved> {
  const sortFn: CreatedSortFn<TFeatures, TData, TResolved> = Object.assign(
    <TRowFeatures extends TableFeatures, TRowData extends RowData>(
      rowA: Row<TRowFeatures, TRowData>,
      rowB: Row<TRowFeatures, TRowData>,
      columnId: string,
    ): number => {
      let dataValueA = rowA.getValue(columnId)
      let dataValueB = rowB.getValue(columnId)
      const resolveDataValue = sortFn.resolveDataValue
      if (resolveDataValue) {
        dataValueA = resolveDataValue(dataValueA)
        dataValueB = resolveDataValue(dataValueB)
      }
      // The def's comparator is typed against the factory's TFeatures/TData;
      // the caller's row generics are erased at this boundary.
      return sortFn.sort(
        dataValueA,
        dataValueB,
        rowA as unknown as Row<TFeatures, TData>,
        rowB as unknown as Row<TFeatures, TData>,
        columnId,
      )
    },
    def,
  )
  return sortFn
}

/**
 * Sorts rows with the built-in alphanumeric strategy.
 *
 * This comparator returns ascending-order results; descending order is applied by the sorting row model.
 */
export const sortFn_alphanumeric = /* @__PURE__ */ constructSortFn({
  resolveDataValue: dataValue => toString(dataValue).toLowerCase(),
  sort: (dataValueA: string, dataValueB: string) => compareAlphanumeric(dataValueA, dataValueB),
})

/**
 * Sorts rows with the built-in alphanumeric case sensitive strategy.
 *
 * This comparator returns ascending-order results; descending order is applied by the sorting row model.
 */
export const sortFn_alphanumericCaseSensitive = /* @__PURE__ */ constructSortFn({
  resolveDataValue: dataValue => toString(dataValue),
  sort: (dataValueA: string, dataValueB: string) => compareAlphanumeric(dataValueA, dataValueB),
})

// The text sort is more basic (less numeric support)
// but is much faster
/**
 * Sorts rows with the built-in text strategy.
 *
 * This comparator returns ascending-order results; descending order is applied by the sorting row model.
 */
export const sortFn_text = /* @__PURE__ */ constructSortFn({
  resolveDataValue: dataValue => toString(dataValue).toLowerCase(),
  sort: (dataValueA, dataValueB) => compareBasic(dataValueA, dataValueB),
})

// The text sort is more basic (less numeric support)
// but is much faster
/**
 * Sorts rows with the built-in text case sensitive strategy.
 *
 * This comparator returns ascending-order results; descending order is applied by the sorting row model.
 */
export const sortFn_textCaseSensitive = /* @__PURE__ */ constructSortFn({
  resolveDataValue: dataValue => toString(dataValue),
  sort: (dataValueA, dataValueB) => compareBasic(dataValueA, dataValueB),
})

/**
 * Sorts rows with the built-in datetime strategy.
 *
 * This comparator returns ascending-order results; descending order is applied by the sorting row model.
 */
export const sortFn_datetime = /* @__PURE__ */ constructSortFn({
  resolveDataValue: dataValue => toDateSortValue(dataValue),
  // Can handle nullish values
  // Use > and < because == (and ===) doesn't work with
  // Date objects (would require calling getTime()).
  sort: (dataValueA, dataValueB) => compareRelational(dataValueA, dataValueB),
})

/**
 * Sorts rows with the built-in basic strategy.
 *
 * This comparator returns ascending-order results; descending order is applied by the sorting row model.
 */
export const sortFn_basic = /* @__PURE__ */ constructSortFn({
  sort: (dataValueA, dataValueB) => compareBasic(dataValueA, dataValueB),
})

// Utils

// Generic, so that `>` and `<` compare the values the way JavaScript does, with no coercion here.
function compareBasic<T>(a: T, b: T) {
  if (a === b || isKeyedResult(a) || isKeyedResult(b)) return 0
  return a > b ? 1 : -1
}

function compareRelational<T>(a: T, b: T) {
  if (isKeyedResult(a) || isKeyedResult(b)) return 0
  return a > b ? 1 : a < b ? -1 : 0
}

/**
 * Lattice: a group has a map with no prototype as the value of a column with two or more
 * aggregations. `>` and `<` throw for such a map, thus these groups keep their order.
 */
function isKeyedResult(value: unknown) {
  return typeof value === 'object' && value !== null && !('valueOf' in value)
}

function toDateSortValue(value: unknown) {
  return value instanceof Date ? value.getTime() : value
}

function toString(a: unknown) {
  if (typeof a === 'number') {
    if (isNaN(a) || a === Infinity || a === -Infinity) {
      return ''
    }
    return String(a)
  }
  if (typeof a === 'string') {
    return a
  }
  return ''
}

// Mixed sorting is slow, but very inclusive of many edge cases.
// It handles numbers, mixed alphanumeric combinations, and even
// null, undefined, and Infinity
function compareAlphanumeric(aStr: string, bStr: string) {
  let ai = 0
  let bi = 0
  const aLen = aStr.length
  const bLen = bStr.length

  while (ai < aLen && bi < bLen) {
    const aIsNumeric = isDigit(aStr.charCodeAt(ai))
    const bIsNumeric = isDigit(bStr.charCodeAt(bi))

    // One is a string chunk, one is a number chunk — the string sorts first
    if (aIsNumeric !== bIsNumeric) {
      return aIsNumeric ? 1 : -1
    }

    const aEnd = findChunkEnd(aStr, ai, aIsNumeric)
    const bEnd = findChunkEnd(bStr, bi, bIsNumeric)
    const comparison = aIsNumeric
      ? compareNumbers(parseChunk(aStr, ai, aEnd), parseChunk(bStr, bi, bEnd))
      : compareTextChunks(aStr, ai, bStr, bi)
    if (comparison) {
      return comparison
    }

    ai = aEnd
    bi = bEnd
  }

  // One side is exhausted — compare the counts of remaining non-empty chunks
  return countRemainingChunks(aStr, ai) - countRemainingChunks(bStr, bi)
}

function isDigit(charCode: number) {
  return charCode >= 48 && charCode <= 57
}

function findChunkEnd(str: string, start: number, isNumeric: boolean) {
  let end = start + 1
  while (end < str.length && isDigit(str.charCodeAt(end)) === isNumeric) {
    end++
  }
  return end
}

/** Compares the text chunks that start at the two indexes. A chunk stops at a digit. */
function compareTextChunks(aStr: string, aStart: number, bStr: string, bStart: number) {
  for (let i = 0; ; i++) {
    const aCode = textCodeAt(aStr, aStart + i)
    const bCode = textCodeAt(bStr, bStart + i)

    if (aCode !== bCode) {
      return aCode > bCode ? 1 : -1
    }
    if (aCode === -1) {
      return 0
    }
  }
}

/** The character code in a text chunk, or -1 after its end, so a shorter chunk sorts first. */
function textCodeAt(str: string, index: number) {
  if (index >= str.length) return -1
  const code = str.charCodeAt(index)
  return isDigit(code) ? -1 : code
}

function compareNumbers(a: number, b: number) {
  return a > b ? 1 : a < b ? -1 : 0
}

/** The number that a chunk of digits is. */
function parseChunk(str: string, start: number, end: number) {
  let significantStart = start
  while (significantStart < end && str.charCodeAt(significantStart) === 48) {
    significantStart++
  }

  return end - significantStart <= 15
    ? parseSmallInt(str, significantStart, end)
    : // Preserve parseInt precision-collapse behavior for unusually large chunks.
      parseInt(str.slice(start, end), 10)
}

function parseSmallInt(str: string, start: number, end: number) {
  let result = 0
  for (let i = start; i < end; i++) {
    result = result * 10 + str.charCodeAt(i) - 48
  }
  return result
}

function countRemainingChunks(str: string, start: number) {
  let count = 0
  let index = start

  while (index < str.length) {
    count++
    index = findChunkEnd(str, index, isDigit(str.charCodeAt(index)))
  }

  return count
}

// Exports

/**
 * The built-in sorting function registry.
 *
 * Registering this full object opts out of tree-shaking: every built-in
 * sorting function ends up in your bundle. Prefer importing the `sortFn_*`
 * functions you actually use and registering just those in the `sortFns`
 * slot, or passing them directly to the `sortFn` column option.
 *
 * @deprecated Import individual `sortFn_*` functions instead for a smaller
 * bundle. This export still works and is not going away in v9, but built-in
 * name resolution (including `sortFn: 'auto'`) only finds functions you
 * register yourself.
 */
export const sortFns = {
  alphanumeric: sortFn_alphanumeric,
  alphanumericCaseSensitive: sortFn_alphanumericCaseSensitive,
  basic: sortFn_basic,
  datetime: sortFn_datetime,
  text: sortFn_text,
  textCaseSensitive: sortFn_textCaseSensitive,
}

export type BuiltInSortFn = keyof typeof sortFns
