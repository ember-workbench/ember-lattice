import { readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  AGGREGATE_FNS,
  checkCase,
  compareResponse,
  conformanceCases,
  evaluate,
  FILTER_OPS,
  ProtocolValidationError,
  type ConformanceHandler,
  type ConformanceSuite,
  type RowsRequest,
} from '../src/index'

const snapshotPath = new URL('../conformance/cases.v1.json', import.meta.url)
const suite = conformanceCases()

/** The reference handler: the same contract a server meets over HTTP. */
const reference =
  (mutate?: (req: RowsRequest) => RowsRequest): ConformanceHandler =>
  (request, dataset) => {
    try {
      const d = suite.datasets[dataset]!
      return evaluate(mutate ? mutate(request) : request, d.rows, d.columns)
    } catch (e) {
      if (e instanceof ProtocolValidationError) return { errors: e.errors }
      throw e
    }
  }

describe('conformance suite', () => {
  it('equals the committed snapshot (run `pnpm --filter @ember-lattice/protocol conformance:export`)', () => {
    // The export: write the snapshot, which the rest of this test then reads back.
    if (process.env['UPDATE_CONFORMANCE'] === '1')
      writeFileSync(snapshotPath, `${JSON.stringify(suite, null, 2)}\n`)
    expect(JSON.parse(readFileSync(snapshotPath, 'utf8'))).toEqual(suite)
  })

  it('is plain JSON', () => {
    expect(JSON.parse(JSON.stringify(suite))).toEqual(suite)
  })

  it('has unique case names', () => {
    const names = suite.cases.map(c => c.name)
    expect(new Set(names).size).toBe(names.length)
  })

  it('covers every filter op, every aggregate fn, and paging, pivot and errors', () => {
    const text = JSON.stringify(suite.cases.map(c => c.request))
    for (const op of FILTER_OPS) expect(text, op).toContain(`"op":"${op}"`)
    for (const fn of AGGREGATE_FNS) expect(text, fn).toContain(`"fn":"${fn}"`)
    expect(suite.cases.some(c => 'pages' in c)).toBe(true)
    expect(suite.cases.some(c => 'error' in c)).toBe(true)
    expect(text).toContain('"pivot"')
    expect(text).toContain('"nulls":"first"')
  })

  it('passes with the reference evaluator', async () => {
    // The committed cases: `evaluate` also makes the expected rows of `suite`.
    const { cases } = JSON.parse(readFileSync(snapshotPath, 'utf8')) as ConformanceSuite
    expect(cases).toHaveLength(suite.cases.length)
    for (const c of cases) expect(await checkCase(c, reference()), c.name).toEqual([])
  })

  it('fails a server that puts nulls first by default', async () => {
    const bad = reference(r => ({
      ...r,
      sort: r.sort.map(s => ({ ...s, nulls: s.nulls ?? 'first' })),
    }))
    const failures = await Promise.all(suite.cases.map(c => checkCase(c, bad)))
    expect(failures.flat().length).toBeGreaterThan(0)
  })

  it('fails a server that accepts every request', async () => {
    const lax: ConformanceHandler = () => ({ rows: [] })
    const errorCases = suite.cases.filter(c => 'error' in c)
    for (const c of errorCases) expect((await checkCase(c, lax)).length, c.name).toBeGreaterThan(0)
  })

  it('fails a server that sends the wrong error code', async () => {
    const wrong: ConformanceHandler = () => ({
      errors: [{ path: '', code: 'invalid', message: '' }],
    })
    const c = suite.cases.find(x => 'error' in x && x.error === 'unknown_column')!
    expect(await checkCase(c, wrong)).not.toEqual([])
  })
})

describe('compareResponse', () => {
  it('allows float drift, ignores cursor values, and checks cursor presence', () => {
    expect(compareResponse({ rows: [{ a: 0.1 + 0.2 }] }, { rows: [{ a: 0.3 }] })).toEqual([])
    expect(compareResponse({ rows: [{ a: 0.31 }] }, { rows: [{ a: 0.3 }] })).not.toEqual([])
    expect(
      compareResponse({ rows: [], cursor: { next: 'x' } }, { rows: [], cursor: { next: 'y' } }),
    ).toEqual([])
    expect(
      compareResponse({ rows: [], cursor: {} }, { rows: [], cursor: { next: 'y' } }),
    ).not.toEqual([])
  })

  it('checks key sets, order and presence of count and total', () => {
    expect(compareResponse({ rows: [{ a: 1, b: 2 }] }, { rows: [{ a: 1 }] })).not.toEqual([])
    expect(
      compareResponse({ rows: [{ a: 2 }, { a: 1 }] }, { rows: [{ a: 1 }, { a: 2 }] }),
    ).not.toEqual([])
    expect(compareResponse({ rows: [], count: 0 }, { rows: [] })).not.toEqual([])
    expect(compareResponse({ rows: [] }, { rows: [], total: {} })).not.toEqual([])
  })
})
