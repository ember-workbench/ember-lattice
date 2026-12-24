import { isArray, isNumber, isPlainObject } from '@sindresorhus/is'
import type { IssueCode, ProtocolIssue, RowsRequest, RowsResponse } from '../types'
import type { ConformanceCase, WalkCase } from './types'

/** A server under test: it answers a request, or rejects it with errors. */
export type ConformanceHandler = (
  request: RowsRequest,
  dataset: string,
) =>
  RowsResponse | { errors: ProtocolIssue[] } | Promise<RowsResponse | { errors: ProtocolIssue[] }>

/** Run one case. Returns the list of differences; an empty list is a pass. */
export async function checkCase(
  c: ConformanceCase,
  handler: ConformanceHandler,
): Promise<string[]> {
  const faults = await faultsOf(c, r => handler(r, c.dataset))
  return faults.map(d => `${c.name}: ${d}`)
}

type Call = (request: RowsRequest) => ReturnType<ConformanceHandler>

async function faultsOf(c: ConformanceCase, call: Call): Promise<string[]> {
  if ('error' in c) return errorFaults(await call(c.request as RowsRequest), c.error)
  if ('expected' in c) {
    const res = await call(c.request)
    return 'errors' in res ? ['unexpected errors'] : compareResponse(res, c.expected)
  }
  return walkFaults(c, call)
}

function errorFaults(res: Awaited<ReturnType<Call>>, code: IssueCode): string[] {
  if (!('errors' in res)) return ['the server must reject the request']
  return res.errors.some(e => e.code === code) ? [] : [`no error with code "${code}"`]
}

/** Follow the cursors to the last page. */
async function walkFaults(c: WalkCase, call: Call): Promise<string[]> {
  const out: string[] = []
  const limit = (c.request.range as { limit: number }).limit
  let res = await call(c.request)
  for (let i = 0; ; i++) {
    if ('errors' in res) return [`unexpected errors on page ${i}`]
    if (i >= c.pages.length) return ['more pages than expected']
    out.push(...diff(res.rows, c.pages[i], `page ${i}`))
    const next = res.cursor?.next
    if (!next) {
      if (i !== c.pages.length - 1) out.push(`${c.pages.length} pages expected, got ${i + 1}`)
      if (res.count !== c.count) out.push(`the last page must have count ${c.count}`)
      return out
    }
    res = await call({ ...c.request, range: { after: next, limit } })
  }
}

/**
 * Compare a response with the expected one. Rules for every port:
 * - Rows come in the same order, and each row has the same keys.
 * - Numbers match within 1e-9, relative to the larger value (or absolute below 1).
 * - Cursor values are opaque: only the presence of `next` and `prev` must match.
 * - `count`, `total`, `pivotColumns` and `cursor` are present exactly when expected.
 */
export function compareResponse(actual: RowsResponse, expected: RowsResponse): string[] {
  const out = diff(actual.rows, expected.rows, 'rows')
  for (const k of ['count', 'total', 'pivotColumns'] as const)
    out.push(...diff(actual[k], expected[k], k))
  const presence = (r: RowsResponse) =>
    r.cursor === undefined
      ? 'none'
      : `next:${r.cursor.next !== undefined} prev:${r.cursor.prev !== undefined}`
  if (presence(actual) !== presence(expected))
    out.push(`cursor: expected ${presence(expected)}, got ${presence(actual)}`)
  return out
}

const isClose = (a: number, e: number) =>
  Math.abs(a - e) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(e))

function diff(a: unknown, e: unknown, path: string): string[] {
  if (isNumber(a) && isNumber(e)) return isClose(a, e) ? [] : [`${path}: expected ${e}, got ${a}`]
  if (isArray(a) && isArray(e)) return diffItems(a, e, path)
  if (isPlainObject(a) && isPlainObject(e)) return diffKeys(a, e, path)
  return a === e ? [] : [`${path}: expected ${JSON.stringify(e)}, got ${JSON.stringify(a)}`]
}

function diffItems(a: unknown[], e: unknown[], path: string): string[] {
  if (a.length !== e.length) return [`${path}: expected ${e.length} items, got ${a.length}`]
  return a.flatMap((x, i) => diff(x, e[i], `${path}[${i}]`))
}

function diffKeys(a: Record<string, unknown>, e: Record<string, unknown>, path: string): string[] {
  const ka = Object.keys(a).sort()
  const ke = Object.keys(e).sort()
  if (ka.join('\u0000') !== ke.join('\u0000'))
    return [`${path}: expected keys ${ke.join(',')}, got ${ka.join(',')}`]
  return ke.flatMap(k => diff(a[k], e[k], `${path}.${k}`))
}
