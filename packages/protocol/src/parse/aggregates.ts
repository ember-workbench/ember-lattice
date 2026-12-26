import { isString } from '@sindresorhus/is'
import { LIMITS } from '../limits'
import {
  AGGREGATE_FNS,
  GROUP_COUNT_KEY,
  type Aggregate,
  type AggregateFn,
  type ColumnType,
} from '../types'
import { BAD_STRING, badString, get, type Reader } from './reader'

/** Names that must never become an object key that the client controls. */
export const RESERVED_NAMES: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
])
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/

/** The default output key of an aggregate: `as`, else `fn(column)`. */
export function aggregateKey(a: Aggregate): string {
  return a.as ?? `${a.fn}(${a.column})`
}

export function aggregateFitsType(fn: AggregateFn, type: ColumnType): boolean {
  return fn === 'sum' || fn === 'avg' ? type === 'number' : true
}

const isAggregateFn = (fn: unknown): fn is AggregateFn =>
  isString(fn) && (AGGREGATE_FNS as readonly string[]).includes(fn)

const isOutputName = (s: string) => s.length <= 64 && IDENTIFIER.test(s) && !RESERVED_NAMES.has(s)

/** Reads a list of aggregates. No output key can be one of `taken`, or occur two times. */
export function parseAggregates(
  reader: Reader,
  input: unknown,
  path: string,
  taken: readonly string[],
): Aggregate[] | undefined {
  const items = reader.list(input, path, LIMITS.maxList)
  if (!items) return undefined
  const used = new Set<string>([...taken, GROUP_COUNT_KEY])
  return reader.each(items, (item, i) => {
    const p = `${path}[${i}]`
    const a = parseAggregate(reader, item, p)
    if (!a) return undefined
    const key = aggregateKey(a)
    if (used.has(key)) return reader.err(`${p}.as`, 'invalid', `duplicate output key "${key}"`)
    used.add(key)
    return a
  })
}

function parseAggregate(reader: Reader, input: unknown, path: string): Aggregate | undefined {
  const o = reader.obj(input, path, ['column', 'fn', 'as'])
  if (!o) return undefined
  const col = reader.column(get(o, 'column'), `${path}.column`)
  const fn = get(o, 'fn')
  if (!isAggregateFn(fn)) return reader.err(`${path}.fn`, 'invalid', 'unknown aggregate fn')
  if (!col) return undefined
  if (!col.aggregate?.includes(fn) || !aggregateFitsType(fn, col.type)) {
    const message = `"${fn}" is not allowed on "${col.name}"`
    return reader.err(`${path}.fn`, 'aggregate_not_allowed', message)
  }
  if (!Object.hasOwn(o, 'as')) return { column: col.name, fn }
  const as = outputName(reader, o['as'], `${path}.as`)
  return as === undefined ? undefined : { column: col.name, fn, as }
}

function outputName(reader: Reader, input: unknown, path: string): string | undefined {
  if (isString(input) && badString(input)) return reader.err(path, 'bad_string', BAD_STRING)
  if (!isString(input) || !isOutputName(input))
    return reader.err(path, 'invalid', 'must be an identifier of at most 64 characters')
  return input
}
