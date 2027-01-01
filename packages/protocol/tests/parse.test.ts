import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { LIMITS, parseRowsRequest, type AllowList, type ProtocolIssue } from '../src/index'

const allow: AllowList = [
  { name: 'id', type: 'number', key: true, filter: ['eq', 'in'], sort: true },
  {
    name: 'name',
    type: 'string',
    filter: ['eq', 'contains', 'blank', 'in'],
    sort: true,
    search: true,
  },
  {
    name: 'dept',
    type: 'string',
    filter: ['eq'],
    sort: true,
    group: true,
    aggregate: ['count', 'first'],
  },
  {
    name: 'salary',
    type: 'number',
    filter: ['gt', 'between'],
    sort: true,
    aggregate: ['sum', 'avg', 'max'],
  },
  { name: 'hired', type: 'date', filter: ['inRange', 'lt'], sort: true },
  { name: 'secret', type: 'string' },
]

const base = {
  v: 1,
  range: { start: 0, end: 10 },
  sort: [],
  filter: null,
  group: { by: [], keys: [] },
  aggregate: [],
}

function errors(input: unknown): ProtocolIssue[] {
  const r = parseRowsRequest(input, allow)
  if (r.ok) throw new Error('expected errors, got ok')
  return r.errors
}
function codes(input: unknown) {
  return errors(input).map(e => e.code)
}

describe('parseRowsRequest: valid input', () => {
  it('accepts the minimal request', () => {
    expect(parseRowsRequest(base, allow)).toEqual({ ok: true, value: base })
  })

  it('accepts a full request and returns a fresh copy', () => {
    const input = {
      ...base,
      range: { after: 'abc', limit: 50 },
      sort: [{ column: 'salary', dir: 'desc', nulls: 'first' }],
      filter: {
        op: 'and',
        nodes: [
          { column: 'name', op: 'contains', value: 'a' },
          { op: 'not', node: { column: 'name', op: 'blank' } },
          { column: 'salary', op: 'between', value: [1, 2] },
          { column: 'hired', op: 'inRange', value: ['2020-01-01', '2021-01-01'] },
          { op: 'or', nodes: [{ column: 'id', op: 'in', value: [1, 2, 3] }] },
        ],
      },
      search: 'ann',
      group: { by: ['dept'], keys: [] },
      aggregate: [{ column: 'salary', fn: 'sum', as: 'total_salary' }],
      pivot: { by: ['dept'], values: [{ column: 'salary', fn: 'max' }] },
      columns: ['name', 'salary'],
      count: true,
    }
    const r = parseRowsRequest(input, allow)
    expect(r).toEqual({ ok: true, value: input })
    if (r.ok) {
      expect(r.value).not.toBe(input)
      expect(r.value.filter).not.toBe(input.filter)
    }
  })

  it('accepts null group keys and typed keys', () => {
    const r = parseRowsRequest({ ...base, group: { by: ['dept'], keys: [null] } }, allow)
    expect(r.ok).toBe(true)
  })
})

describe('parseRowsRequest: allow-list errors', () => {
  it('rejects an unknown column everywhere', () => {
    expect(codes({ ...base, sort: [{ column: 'nope', dir: 'asc' }] })).toEqual(['unknown_column'])
    expect(codes({ ...base, filter: { column: 'nope', op: 'eq', value: 1 } })).toEqual([
      'unknown_column',
    ])
    expect(codes({ ...base, columns: ['nope'] })).toEqual(['unknown_column'])
    expect(codes({ ...base, group: { by: ['nope'], keys: [] } })).toEqual(['unknown_column'])
  })

  it('rejects prototype names as columns', () => {
    for (const column of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      expect(codes({ ...base, filter: { column, op: 'eq', value: 1 } })).toEqual(['unknown_column'])
    }
  })

  it('rejects an op that the column does not allow', () => {
    expect(codes({ ...base, filter: { column: 'secret', op: 'eq', value: 'x' } })).toEqual([
      'op_not_allowed',
    ])
    expect(codes({ ...base, filter: { column: 'dept', op: 'contains', value: 'x' } })).toEqual([
      'op_not_allowed',
    ])
  })

  it('rejects an op that does not fit the column type, even when allowed', () => {
    const bad: AllowList = [{ name: 'n', type: 'number', filter: ['contains', 'inRange'] }]
    const r1 = parseRowsRequest(
      { ...base, filter: { column: 'n', op: 'contains', value: 'x' } },
      bad,
    )
    const r2 = parseRowsRequest(
      { ...base, filter: { column: 'n', op: 'inRange', value: [1, 2] } },
      bad,
    )
    expect(r1.ok || r1.errors[0]!.code).toBe('op_not_allowed')
    expect(r2.ok || r2.errors[0]!.code).toBe('op_not_allowed')
  })

  it('rejects a value of the wrong type', () => {
    expect(codes({ ...base, filter: { column: 'salary', op: 'gt', value: '10' } })).toEqual([
      'invalid',
    ])
    expect(codes({ ...base, filter: { column: 'hired', op: 'lt', value: 'yesterday' } })).toEqual([
      'invalid',
    ])
    for (const value of ['0000-01-01', '0000-06-01T00:00:00Z', '10000-01-01', '+002020-01-01'])
      expect(codes({ ...base, filter: { column: 'hired', op: 'lt', value } }), value).toEqual([
        'invalid',
      ])
    for (const value of ['0001-01-01', '9999-12-31', '9999-12-31T23:59:59.999Z'])
      expect(
        parseRowsRequest({ ...base, filter: { column: 'hired', op: 'lt', value } }, allow).ok,
      ).toBe(true)
    expect(codes({ ...base, filter: { column: 'name', op: 'blank', value: 1 } })).toEqual([
      'unknown_key',
    ])
    expect(codes({ ...base, filter: { column: 'name', op: 'eq', value: null } })).toEqual([
      'invalid',
    ])
  })

  it('rejects an aggregate fn that the column does not allow', () => {
    expect(codes({ ...base, aggregate: [{ column: 'salary', fn: 'min' }] })).toEqual([
      'aggregate_not_allowed',
    ])
    expect(codes({ ...base, aggregate: [{ column: 'secret', fn: 'count' }] })).toEqual([
      'aggregate_not_allowed',
    ])
    expect(codes({ ...base, aggregate: [{ column: 'salary', fn: 'eval' }] })).toEqual(['invalid'])
  })

  it('rejects a sort or group on a column that does not allow it', () => {
    expect(codes({ ...base, sort: [{ column: 'secret', dir: 'asc' }] })).toEqual(['not_sortable'])
    expect(codes({ ...base, group: { by: ['name'], keys: [] } })).toEqual(['not_groupable'])
    expect(codes({ ...base, pivot: { by: ['name'], values: [] } })).toEqual(['not_groupable'])
  })

  it('rejects more keys than group columns, and keys of the wrong type', () => {
    expect(codes({ ...base, group: { by: ['dept'], keys: ['a', 'b'] } })).toEqual(['too_many_keys'])
    expect(codes({ ...base, group: { by: ['dept'], keys: [7] } })).toEqual(['invalid'])
  })

  it('rejects bad ranges', () => {
    expect(codes({ ...base, range: { start: 5, end: 2 } })).toEqual(['bad_range'])
    expect(codes({ ...base, range: { start: -1, end: 2 } })).toEqual(['bad_range'])
    expect(codes({ ...base, range: { start: 0.5, end: 2 } })).toEqual(['bad_range'])
    expect(codes({ ...base, range: { start: 0, end: LIMITS.maxPage + 1 } })).toEqual(['bad_range'])
    expect(codes({ ...base, range: { limit: 0 } })).toEqual(['bad_range'])
    expect(codes({ ...base, range: { after: 'a', before: 'b', limit: 5 } })).toEqual(['bad_range'])
    expect(codes({ ...base, range: { start: 0, end: 1, limit: 3 } })).toEqual(['unknown_key'])
  })

  it('needs a key column for cursor paging', () => {
    const r = parseRowsRequest({ ...base, range: { limit: 5 } }, [{ name: 'a', type: 'string' }])
    expect(r.ok || r.errors[0]!.code).toBe('bad_range')
  })

  it('rejects unsafe or duplicate output keys', () => {
    for (const as of ['__proto__', 'constructor', 'prototype', '$count', 'a b', '']) {
      expect(codes({ ...base, aggregate: [{ column: 'salary', fn: 'sum', as }] })).toEqual([
        'invalid',
      ])
    }
    expect(
      codes({
        ...base,
        aggregate: [
          { column: 'salary', fn: 'sum', as: 'x' },
          { column: 'salary', fn: 'avg', as: 'x' },
        ],
      }),
    ).toEqual(['invalid'])
  })

  it('reports every error with a path', () => {
    const e = errors({ ...base, sort: [{ column: 'nope', dir: 'up' }] })
    expect(e.map(x => x.path).sort()).toEqual(['sort[0].column', 'sort[0].dir'])
  })
})

describe('parseRowsRequest: hostile input', () => {
  it('rejects non-objects and the wrong version', () => {
    for (const input of [null, undefined, 1, 'x', [], new Date(), Object.create({ v: 1 })]) {
      expect(parseRowsRequest(input, allow).ok).toBe(false)
    }
    expect(codes({ ...base, v: 2 })).toEqual(['invalid'])
  })

  it('rejects __proto__, constructor and other unknown keys on every object', () => {
    const polluted = JSON.parse('{"__proto__": {"polluted": true}}') as object
    expect(codes({ ...base, ...polluted })).toEqual(['unknown_key'])
    expect(
      codes(
        JSON.parse(
          JSON.stringify(base).replace('"v":1', '"v":1,"constructor":{"prototype":{"x":1}}'),
        ),
      ),
    ).toEqual(['unknown_key'])
    const leaf = JSON.parse(
      '{"column":"name","op":"eq","value":"a","__proto__":{"polluted":true}}',
    ) as unknown
    expect(codes({ ...base, filter: leaf })).toEqual(['unknown_key'])
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined()
  })

  it('limits filter depth', () => {
    let node: unknown = { column: 'name', op: 'eq', value: 'a' }
    for (let i = 0; i < LIMITS.maxFilterDepth; i++) node = { op: 'not', node }
    expect(codes({ ...base, filter: node })).toEqual(['too_deep'])
    // A very deep tree must fail fast, not overflow the stack.
    for (let i = 0; i < 100_000; i++) node = { op: 'not', node }
    expect(codes({ ...base, filter: node })).toEqual(['too_deep'])
  })

  it('accepts a filter at the depth limit', () => {
    let node: unknown = { column: 'name', op: 'eq', value: 'a' }
    for (let i = 0; i < LIMITS.maxFilterDepth - 1; i++) node = { op: 'not', node }
    expect(parseRowsRequest({ ...base, filter: node }, allow).ok).toBe(true)
  })

  it('limits the values in one filter, so SQL bind parameters stay under every database cap', () => {
    const half = Array.from({ length: LIMITS.maxFilterValues / 2 + 1 }, (_, i) => i)
    const two = {
      op: 'or',
      nodes: [
        { column: 'id', op: 'in', value: half },
        { column: 'id', op: 'in', value: half },
      ],
    }
    expect(codes({ ...base, filter: two })).toEqual(['too_long'])
  })

  it('limits list length and total node count', () => {
    const big = Array.from({ length: LIMITS.maxList + 1 }, (_, i) => i)
    expect(codes({ ...base, filter: { column: 'id', op: 'in', value: big } })).toEqual(['too_long'])
    const leaves = Array.from({ length: LIMITS.maxList }, () => ({
      column: 'name',
      op: 'eq',
      value: 'a',
    }))
    expect(codes({ ...base, filter: { op: 'or', nodes: leaves } })).toEqual(['too_long'])
    expect(
      codes({
        ...base,
        sort: Array.from({ length: LIMITS.maxSort + 1 }, () => ({ column: 'id', dir: 'asc' })),
      }),
    ).toEqual(['too_long'])
  })

  it('limits string length', () => {
    const long = 'x'.repeat(LIMITS.maxString + 1)
    expect(codes({ ...base, filter: { column: 'name', op: 'eq', value: long } })).toEqual([
      'too_long',
    ])
    expect(codes({ ...base, search: 'x'.repeat(LIMITS.maxSearch + 1) })).toEqual(['too_long'])
    expect(
      codes({ ...base, range: { after: 'x'.repeat(LIMITS.maxCursor + 1), limit: 1 } }),
    ).toEqual(['too_long'])
  })

  it('rejects a NUL character in every string, because Postgres cannot store it', () => {
    const nul = 'a\u0000b'
    const cases: unknown[] = [
      { ...base, filter: { column: 'name', op: 'eq', value: nul } },
      { ...base, filter: { column: 'name', op: 'in', value: ['ok', nul] } },
      { ...base, search: nul },
      { ...base, range: { after: nul, limit: 1 } },
      { ...base, range: { before: nul, limit: 1 } },
      { ...base, group: { by: ['dept'], keys: [nul] } },
      { ...base, aggregate: [{ column: 'salary', fn: 'sum', as: 'a\u0000' }] },
      { ...base, sort: [{ column: 'name\u0000', dir: 'asc' }] },
    ]
    for (const input of cases) expect(codes(input), JSON.stringify(input)).toEqual(['bad_string'])
  })

  it('rejects a lone UTF-16 surrogate in every string, because Ruby and Python reject it', () => {
    for (const bad of ['a\uD800b', 'a\uDC00', '\uDE00\uD83D']) {
      const cases: unknown[] = [
        { ...base, filter: { column: 'name', op: 'eq', value: bad } },
        { ...base, filter: { column: 'name', op: 'in', value: ['ok', bad] } },
        { ...base, search: bad },
        { ...base, range: { after: bad, limit: 1 } },
        { ...base, range: { before: bad, limit: 1 } },
        { ...base, group: { by: ['dept'], keys: [bad] } },
        { ...base, aggregate: [{ column: 'salary', fn: 'sum', as: `a${bad}` }] },
        { ...base, sort: [{ column: `name${bad}`, dir: 'asc' }] },
      ]
      for (const input of cases) expect(codes(input), JSON.stringify(input)).toEqual(['bad_string'])
    }
    expect(
      parseRowsRequest(
        { ...base, filter: { column: 'name', op: 'eq', value: 'a\uD83D\uDE00b' } },
        allow,
      ).ok,
    ).toBe(true)
  })

  it('rejects a date or date-time whose fields do not exist on the calendar', () => {
    const bad = [
      '2020-02-30',
      '2021-02-29',
      '1900-02-29',
      '2020-04-31',
      '2020-06-31',
      '2020-01-32',
      '2020-00-10',
      '2020-13-01',
      '2020-01-00',
      '2020-01-01T25:00:00Z',
      '2020-01-01T24:00:01Z',
      '2020-01-01T24:01Z',
      '2020-01-01T24:00:00.5Z',
      '2020-01-01T12:60:00Z',
      '2020-01-01T12:00:60Z',
      '2020-01-01T12:00:00+24:00',
      '2020-01-01T12:00:00+05:60',
      '2021-02-29T00:00:00Z',
    ]
    for (const value of bad)
      expect(codes({ ...base, filter: { column: 'hired', op: 'lt', value } }), value).toEqual([
        'invalid',
      ])
    const good = [
      '2000-02-29',
      '2024-02-29',
      '2020-04-30',
      '2020-12-31',
      '2020-01-01T23:59:59.999999999Z',
      '2020-01-01T24:00Z',
      '2020-01-01T24:00:00.000Z',
      '2020-01-01T12:00:00-23:59',
    ]
    for (const value of good)
      expect(
        parseRowsRequest({ ...base, filter: { column: 'hired', op: 'lt', value } }, allow).ok,
        value,
      ).toBe(true)
  })

  it('rejects empty and/or/in lists', () => {
    expect(codes({ ...base, filter: { op: 'and', nodes: [] } })).toEqual(['invalid'])
    expect(codes({ ...base, filter: { column: 'id', op: 'in', value: [] } })).toEqual(['invalid'])
  })

  it('caps the number of errors', () => {
    const unknown = Array.from({ length: LIMITS.maxErrors + 10 }, (_, i) => [`x${i}`, 1])
    expect(codes({ ...base, ...Object.fromEntries(unknown) })).toEqual(
      Array.from({ length: LIMITS.maxErrors }, () => 'unknown_key'),
    )
  })

  it('never throws on any input', () => {
    fc.assert(
      fc.property(fc.anything({ withNullPrototype: true, withObjectString: true }), input => {
        parseRowsRequest(input, allow)
      }),
      { numRuns: 500 },
    )
    fc.assert(
      fc.property(fc.jsonValue(), filter => {
        parseRowsRequest({ ...base, filter }, allow)
      }),
      { numRuns: 500 },
    )
  })
})
