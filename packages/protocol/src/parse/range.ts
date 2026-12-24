import { isPlainObject, isSafeInteger } from '@sindresorhus/is'
import { LIMITS } from '../limits'
import type { RowsRequest } from '../types'
import { get, type Reader } from './reader'

type Range = RowsRequest['range']

export function parseRange(reader: Reader, input: unknown, hasKey: boolean): Range | undefined {
  const isOffset =
    isPlainObject(input) && (Object.hasOwn(input, 'start') || Object.hasOwn(input, 'end'))
  return isOffset ? offsetRange(reader, input) : cursorRange(reader, input, hasKey)
}

function offsetRange(reader: Reader, input: unknown): Range | undefined {
  const { start, end } = reader.obj(input, 'range', ['start', 'end'])!
  if (!isSafeInteger(start) || start < 0 || !isSafeInteger(end) || end < start)
    return reader.err('range', 'bad_range', 'needs integers with 0 <= start <= end')
  if (end - start > LIMITS.maxPage)
    return reader.err('range', 'bad_range', `at most ${LIMITS.maxPage} rows`)
  return { start, end }
}

const isLimit = (v: unknown): v is number => isSafeInteger(v) && v >= 1 && v <= LIMITS.maxPage

function cursorRange(reader: Reader, input: unknown, hasKey: boolean): Range | undefined {
  const o = reader.obj(input, 'range', ['after', 'before', 'limit'])
  if (!o) return undefined
  const limit = get(o, 'limit')
  if (!isLimit(limit)) {
    const message = `needs an integer from 1 to ${LIMITS.maxPage}`
    return reader.err('range.limit', 'bad_range', message)
  }
  const sides = (['after', 'before'] as const).filter(k => Object.hasOwn(o, k))
  if (sides.length === 2) return reader.err('range', 'bad_range', 'use after or before, not both')
  if (!hasKey) return reader.err('range', 'bad_range', 'cursor paging needs a key column')
  const side = sides[0]
  if (!side) return { limit }
  const cursor = reader.str(o[side], `range.${side}`, LIMITS.maxCursor)
  return cursor === undefined ? undefined : { limit, [side]: cursor }
}
