import { evaluate, ProtocolValidationError } from '../evaluate'
import { LIMITS } from '../limits'
import type { FilterNode, IssueCode, Row, RowsRequest } from '../types'
import {
  peopleColumns,
  peopleRows,
  treeParentColumns,
  treeParentRows,
  treePathColumns,
  treePathRows,
  wideColumns,
  wideRows,
} from './dataset'
import type { ConformanceCase, ConformanceSuite } from './types'

export * from './check'
export type * from './types'

const base: RowsRequest = {
  v: 1,
  range: { start: 0, end: 100 },
  sort: [],
  filter: null,
  group: { by: [], keys: [] },
  aggregate: [],
}
const req = (r: Partial<RowsRequest>): RowsRequest => ({ ...base, ...r })
const where = (filter: FilterNode): RowsRequest => req({ filter })

const responseCases: [string, RowsRequest][] = [
  ['all rows, key order', base],
  ['filter eq string is case-sensitive', where({ column: 'name', op: 'eq', value: 'ann' })],
  ['filter eq number', where({ column: 'salary', op: 'eq', value: 95 })],
  ['filter ne excludes null', where({ column: 'salary', op: 'ne', value: 95 })],
  ['filter lt', where({ column: 'salary', op: 'lt', value: 75 })],
  ['filter lte', where({ column: 'salary', op: 'lte', value: 75 })],
  ['filter gt', where({ column: 'salary', op: 'gt', value: 100 })],
  ['filter gte', where({ column: 'salary', op: 'gte', value: 110 })],
  ['filter in', where({ column: 'id', op: 'in', value: [2, 4, 99] })],
  ['filter notIn excludes null', where({ column: 'salary', op: 'notIn', value: [50, 60] })],
  ['filter contains ignores case', where({ column: 'name', op: 'contains', value: 'E' })],
  ['filter startsWith ignores case', where({ column: 'name', op: 'startsWith', value: 'f' })],
  ['filter endsWith ignores case', where({ column: 'name', op: 'endsWith', value: 'N' })],
  ['filter blank matches null and empty string', where({ column: 'name', op: 'blank' })],
  ['filter notBlank', where({ column: 'name', op: 'notBlank' })],
  ['filter blank on a number', where({ column: 'salary', op: 'blank' })],
  ['filter blank on a boolean is null only', where({ column: 'active', op: 'blank' })],
  ['filter contains a literal _', where({ column: 'name', op: 'contains', value: '_' })],
  ['filter startsWith a literal %', where({ column: 'name', op: 'startsWith', value: '%' })],
  ['quick search with a literal %', req({ search: '%' })],
  ['filter between is inclusive', where({ column: 'salary', op: 'between', value: [60, 85] })],
  [
    'filter inRange is half-open',
    where({ column: 'hired', op: 'inRange', value: ['2019-01-15', '2020-03-01'] }),
  ],
  [
    'filter between dates',
    where({ column: 'hired', op: 'between', value: ['2019-01-15', '2020-03-01'] }),
  ],
  ['filter date-time is UTC', where({ column: 'hired', op: 'gte', value: '2021-11-30T00:00:00Z' })],
  ['filter boolean eq', where({ column: 'active', op: 'eq', value: false })],
  ['filter boolean ne excludes null', where({ column: 'active', op: 'ne', value: true })],
  [
    'filter not over null is unknown',
    where({ op: 'not', node: { column: 'salary', op: 'gt', value: 90 } }),
  ],
  [
    'filter or over null is unknown',
    where({
      op: 'not',
      node: {
        op: 'or',
        nodes: [
          { column: 'salary', op: 'lt', value: 70 },
          { column: 'salary', op: 'gte', value: 70 },
        ],
      },
    }),
  ],
  [
    'filter and, or, not',
    where({
      op: 'and',
      nodes: [
        {
          op: 'or',
          nodes: [
            { column: 'dept', op: 'eq', value: 'eng' },
            { column: 'dept', op: 'blank' },
          ],
        },
        { op: 'not', node: { column: 'active', op: 'eq', value: false } },
      ],
    }),
  ],
  ['quick search ignores case, search columns only', req({ search: 'S' })],
  [
    'quick search with filter',
    req({ search: 'e', filter: { column: 'salary', op: 'gt', value: 80 } }),
  ],
  ['sort asc puts nulls last', req({ sort: [{ column: 'salary', dir: 'asc' }] })],
  ['sort desc puts nulls last', req({ sort: [{ column: 'salary', dir: 'desc' }] })],
  ['sort asc nulls first', req({ sort: [{ column: 'salary', dir: 'asc', nulls: 'first' }] })],
  ['sort desc nulls first', req({ sort: [{ column: 'hired', dir: 'desc', nulls: 'first' }] })],
  ['sort strings by code unit', req({ sort: [{ column: 'name', dir: 'asc' }] })],
  ['sort booleans', req({ sort: [{ column: 'active', dir: 'desc' }] })],
  [
    'sort two columns, then the key',
    req({
      sort: [
        { column: 'dept', dir: 'asc', nulls: 'first' },
        { column: 'region', dir: 'desc' },
      ],
    }),
  ],
  ['projection keeps the key', req({ columns: ['name', 'salary'] })],
  ['offset middle page has no count', req({ range: { start: 3, end: 6 } })],
  ['offset page with count', req({ range: { start: 3, end: 6 }, count: true })],
  ['offset last page has count', req({ range: { start: 10, end: 20 } })],
  ['offset past the end', req({ range: { start: 50, end: 60 } })],
  ['cursor first page', req({ range: { limit: 4 }, sort: [{ column: 'name', dir: 'desc' }] })],
  [
    'group level 0 with every aggregate',
    req({
      group: { by: ['dept'], keys: [] },
      aggregate: [
        { column: 'salary', fn: 'sum' },
        { column: 'salary', fn: 'avg' },
        { column: 'salary', fn: 'min' },
        { column: 'salary', fn: 'max' },
        { column: 'salary', fn: 'count' },
        { column: 'name', fn: 'first' },
        { column: 'name', fn: 'last', as: 'lastName' },
        { column: 'hired', fn: 'min' },
      ],
    }),
  ],
  [
    'group rows sorted desc nulls first',
    req({
      group: { by: ['dept'], keys: [] },
      sort: [{ column: 'dept', dir: 'desc', nulls: 'first' }],
    }),
  ],
  [
    'group level 1 under a key',
    req({
      group: { by: ['dept', 'region'], keys: ['eng'] },
      aggregate: [{ column: 'salary', fn: 'sum' }],
    }),
  ],
  ['leaf rows under two keys', req({ group: { by: ['dept', 'region'], keys: ['ops', 'west'] } })],
  ['leaf rows under a null key', req({ group: { by: ['dept'], keys: [null] } })],
  [
    'group by boolean',
    req({ group: { by: ['active'], keys: [] }, aggregate: [{ column: 'salary', fn: 'avg' }] }),
  ],
  [
    'group with filter and paging',
    req({
      group: { by: ['region'], keys: [] },
      filter: { column: 'salary', op: 'gt', value: 60 },
      range: { start: 0, end: 2 },
    }),
  ],
  [
    'first and last follow the sort',
    req({
      sort: [{ column: 'salary', dir: 'desc', nulls: 'first' }],
      aggregate: [
        { column: 'salary', fn: 'first' },
        { column: 'salary', fn: 'last' },
      ],
      range: { start: 0, end: 2 },
    }),
  ],
  [
    'aggregates over no values',
    req({
      filter: { column: 'id', op: 'eq', value: 3 },
      aggregate: [
        { column: 'salary', fn: 'sum' },
        { column: 'salary', fn: 'avg' },
        { column: 'salary', fn: 'min' },
        { column: 'salary', fn: 'count' },
      ],
    }),
  ],
  [
    'pivot by region under dept groups',
    req({
      group: { by: ['dept'], keys: [] },
      aggregate: [{ column: 'salary', fn: 'sum' }],
      pivot: {
        by: ['region'],
        values: [
          { column: 'salary', fn: 'sum' },
          { column: 'salary', fn: 'count' },
        ],
      },
    }),
  ],
  [
    'pivot at the leaf level gives one row',
    req({ pivot: { by: ['active'], values: [{ column: 'salary', fn: 'max' }] } }),
  ],
]

const walkCases: [string, RowsRequest][] = [
  ['cursor walk by key', req({ range: { limit: 5 } })],
  [
    'cursor walk with nulls and ties',
    req({
      range: { limit: 3 },
      sort: [
        { column: 'salary', dir: 'desc', nulls: 'first' },
        { column: 'dept', dir: 'asc' },
      ],
    }),
  ],
  ['cursor walk over group rows', req({ range: { limit: 2 }, group: { by: ['dept'], keys: [] } })],
  [
    'cursor walk with filter',
    req({ range: { limit: 2 }, filter: { column: 'salary', op: 'gte', value: 75 } }),
  ],
  [
    'cursor walk with a projection that leaves out a sort column',
    req({
      range: { limit: 3 },
      sort: [{ column: 'salary', dir: 'desc' }],
      columns: ['id', 'name'],
    }),
  ],
  // The key column is always in the row, so a walk stays correct without it in `columns`.
  [
    'cursor walk with a projection that leaves out the key',
    req({ range: { limit: 4 }, columns: ['name'] }),
  ],
]

/** Tree data (ADR 0022). Each case runs on `tree_parent` and on `tree_path`, with the same result. */
const tree = (keys: number[], r: Partial<RowsRequest> = {}) => req({ tree: { keys }, ...r })
const treeResponseCases: [string, RowsRequest][] = [
  ['tree roots with child counts', tree([])],
  ['tree children of a root', tree([2])],
  ['tree children two levels down', tree([2, 4])],
  ['tree children of a row with no children', tree([2, 5])],
  ['tree path that is not a real chain is empty', tree([1, 4])],
  ['tree path to a row that does not exist is empty', tree([99])],
  [
    'tree filter applies to the level and to the child counts',
    tree([2], { filter: { column: 'size', op: 'gt', value: 2 } }),
  ],
  ['tree quick search ignores case', tree([1, 7], { search: 'n' })],
  ['tree sort desc puts nulls last', tree([2, 4], { sort: [{ column: 'size', dir: 'desc' }] })],
  ['tree projection keeps the key and the child count', tree([2], { columns: ['name'] })],
  ['tree offset page with count', tree([], { range: { start: 1, end: 2 }, count: true })],
  ['tree cursor first page', tree([2, 4], { range: { limit: 2 } })],
]
const treeWalkCases: [string, RowsRequest][] = [
  [
    'tree cursor walk by name',
    tree([2, 4], { range: { limit: 2 }, sort: [{ column: 'name', dir: 'asc' }] }),
  ],
]
const treeErrorCases: [string, unknown, IssueCode][] = [
  ['reject tree with group by', tree([], { group: { by: ['size'], keys: [] } }), 'not_groupable'],
  [
    'reject tree with an aggregate',
    tree([], { aggregate: [{ column: 'size', fn: 'sum' }] }),
    'invalid',
  ],
  ['reject a tree key of the wrong type', { ...tree([]), tree: { keys: ['2'] } }, 'invalid'],
  ['reject a null tree key', { ...tree([]), tree: { keys: [null] } }, 'invalid'],
  ['reject a tree key that is not an integer', tree([1.5]), 'invalid'],
  [
    'reject a tree too deep',
    tree(Array.from({ length: LIMITS.maxTreeDepth + 1 }, (_, i) => i + 1)),
    'too_deep',
  ],
  ['reject an unknown key in tree', { ...tree([]), tree: { keys: [], depth: 2 } }, 'unknown_key'],
]

let deep: unknown = { column: 'name', op: 'blank' }
for (let i = 0; i < LIMITS.maxFilterDepth; i++) deep = { op: 'not', node: deep }

/** The last item is the dataset, `people` when absent. */
const errorCases: [string, unknown, IssueCode, string?][] = [
  ['reject unknown column', where({ column: 'password', op: 'eq', value: 'x' }), 'unknown_column'],
  [
    'reject op not allowed',
    where({ column: 'region', op: 'contains', value: 'x' }),
    'op_not_allowed',
  ],
  ['reject value of wrong type', where({ column: 'salary', op: 'gt', value: '100' }), 'invalid'],
  [
    'reject aggregate not allowed',
    req({ aggregate: [{ column: 'dept', fn: 'max' }] }),
    'aggregate_not_allowed',
  ],
  [
    'reject sum on a string',
    req({ aggregate: [{ column: 'name', fn: 'sum' }] }),
    'aggregate_not_allowed',
  ],
  [
    'reject sort on an unknown column',
    req({ sort: [{ column: 'nope', dir: 'asc' }] }),
    'unknown_column',
  ],
  ['reject group not allowed', req({ group: { by: ['name'], keys: [] } }), 'not_groupable'],
  [
    'reject too many keys',
    req({ group: { by: ['dept'], keys: ['eng', 'west'] } }),
    'too_many_keys',
  ],
  ['reject end before start', req({ range: { start: 5, end: 1 } }), 'bad_range'],
  ['reject a page too big', req({ range: { start: 0, end: LIMITS.maxPage + 1 } }), 'bad_range'],
  ['reject a filter too deep', { ...base, filter: deep }, 'too_deep'],
  [
    'reject a list too long',
    where({
      column: 'id',
      op: 'in',
      value: Array.from({ length: LIMITS.maxList + 1 }, (_, i) => i),
    }),
    'too_long',
  ],
  ['reject an unknown key', { ...base, sql: 'DROP TABLE people' }, 'unknown_key'],
  [
    'reject a __proto__ key',
    JSON.parse(`{"__proto__":{"admin":true},${JSON.stringify(base).slice(1)}`),
    'unknown_key',
  ],
  ['reject a bad cursor', req({ range: { after: '%%%', limit: 2 } }), 'bad_cursor'],
  [
    'reject a NUL character in a string',
    where({ column: 'name', op: 'eq', value: 'a\u0000b' }),
    'bad_string',
  ],
  [
    'reject a date with year 0000',
    where({ column: 'hired', op: 'gt', value: '0000-01-01' }),
    'invalid',
  ],
  ['reject a lone surrogate', where({ column: 'name', op: 'eq', value: 'a\uD800b' }), 'bad_string'],
  [
    'reject a date that does not exist',
    where({ column: 'hired', op: 'gt', value: '2021-02-29' }),
    'invalid',
  ],
  [
    'reject a pivot with too many distinct values',
    req({ pivot: { by: ['bucket'], values: [{ column: 'id', fn: 'count' }] } }),
    'pivot_too_wide',
    'wide',
  ],
  ['reject tree data on a table with no tree column', tree([]), 'invalid'],
]

/**
 * The conformance suite as plain JSON. The expected values come from the reference evaluator, and
 * a test checks them against the committed `conformance/cases.v1.json`. Servers in other languages
 * read that file.
 */
export function conformanceCases(): ConformanceSuite {
  const datasets = {
    people: { columns: peopleColumns, rows: peopleRows },
    wide: { columns: wideColumns, rows: wideRows },
    tree_parent: { columns: treeParentColumns, rows: treeParentRows },
    tree_path: { columns: treePathColumns, rows: treePathRows },
  }
  const dataset = 'people'
  const run = (r: RowsRequest, d: keyof typeof datasets = dataset) =>
    evaluate(r, datasets[d].rows, datasets[d].columns)
  type Name = keyof typeof datasets
  const response = (name: string, request: RowsRequest, d: Name = dataset) => ({
    name,
    dataset: d,
    request,
    expected: run(request, d),
  })
  const walk = (name: string, request: RowsRequest, d: Name = dataset) => {
    const pages: Row[][] = []
    let res = run(request, d)
    pages.push(res.rows)
    while (res.cursor?.next) {
      res = run(
        {
          ...request,
          range: { after: res.cursor.next, limit: (request.range as { limit: number }).limit },
        },
        d,
      )
      pages.push(res.rows)
    }
    return { name, dataset: d, request, pages, count: res.count! }
  }
  const error = (name: string, request: unknown, code: IssueCode, d: Name = dataset) => {
    const codes = errorCodes(() => run(request as RowsRequest, d))
    if (!codes.includes(code))
      throw new Error(`conformance case "${name}": evaluator gave ${codes.join(', ')}`)
    return { name, dataset: d, request, error: code }
  }
  const trees = ['tree_parent', 'tree_path'] as const
  const cases: ConformanceCase[] = [
    ...responseCases.map(([name, request]) => response(name, request)),
    ...walkCases.map(([name, request]) => walk(name, request)),
    ...errorCases.map(([name, request, code, d]) => error(name, request, code, d as Name)),
    ...trees.flatMap(d => [
      ...treeResponseCases.map(([name, request]) => response(`${name} (${d})`, request, d)),
      ...treeWalkCases.map(([name, request]) => walk(`${name} (${d})`, request, d)),
      ...treeErrorCases.map(([name, request, code]) => error(`${name} (${d})`, request, code, d)),
    ]),
  ]
  // A JSON round trip: plain data only, and an own `__proto__` key stays a key.
  return JSON.parse(
    JSON.stringify({
      version: 1,
      datasets,
      cases,
    }),
  ) as ConformanceSuite
}

function errorCodes(f: () => unknown): IssueCode[] {
  try {
    f()
    return []
  } catch (e) {
    if (e instanceof ProtocolValidationError) return e.errors.map(x => x.code)
    throw e
  }
}
