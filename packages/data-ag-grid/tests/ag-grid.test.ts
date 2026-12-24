import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  AgGridTranslationError,
  conformanceCases,
  evaluate,
  fromAgGrid,
  parseRowsRequest,
  toAgGrid,
  type FilterNode,
  type IServerSideGetRowsRequest,
  type LoadSuccessParams,
  type RowsRequest,
  type RowsResponse,
} from '@ember-lattice/protocol'
import { agGridDataSource, fromLoadSuccess, toAgGridRequest } from '../src/index.ts'

const { columns, rows } = conformanceCases().datasets['people']!

const base: RowsRequest = {
  v: 1,
  range: { start: 0, end: 100 },
  sort: [],
  filter: null,
  group: { by: [], keys: [] },
  aggregate: [],
}
const req = (r: Partial<RowsRequest>): RowsRequest => ({ ...base, ...r })
const signal = () => new AbortController().signal

/** The ids that a request selects on the conformance dataset. */
const idsOf = (request: RowsRequest) => {
  const parsed = parseRowsRequest(request, columns)
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors))
  return evaluate(parsed.value, rows, columns).rows.map(r => r['id'])
}

describe('toAgGridRequest', () => {
  it('maps range, sort, groups, keys and values', () => {
    const ag = toAgGridRequest(
      req({
        range: { start: 20, end: 40 },
        sort: [{ column: 'salary', dir: 'desc' }],
        group: { by: ['dept', 'region'], keys: ['eng'] },
        aggregate: [{ column: 'salary', fn: 'sum', as: 'salary' }],
      }),
    )
    expect(ag).toEqual({
      startRow: 20,
      endRow: 40,
      rowGroupCols: [
        { id: 'dept', displayName: 'dept', field: 'dept' },
        { id: 'region', displayName: 'region', field: 'region' },
      ],
      valueCols: [{ id: 'salary', displayName: 'salary', field: 'salary', aggFunc: 'sum' }],
      pivotCols: [],
      pivotMode: false,
      groupKeys: ['eng'],
      filterModel: null,
      sortModel: [{ colId: 'salary', sort: 'desc' }],
    })
  })

  it('maps pivot to pivotCols, valueCols and pivotMode', () => {
    const ag = toAgGridRequest(
      req({ pivot: { by: ['region'], values: [{ column: 'salary', fn: 'sum', as: 'salary' }] } }),
    )
    expect(ag.pivotMode).toBe(true)
    expect(ag.pivotCols).toEqual([{ id: 'region', displayName: 'region', field: 'region' }])
    expect(ag.valueCols).toEqual([
      { id: 'salary', displayName: 'salary', field: 'salary', aggFunc: 'sum' },
    ])
  })

  it('gives a column filter model when each column has its own simple filter', () => {
    const filter: FilterNode = {
      op: 'and',
      nodes: [
        { column: 'name', op: 'contains', value: 'a' },
        { column: 'dept', op: 'in', value: ['eng', 'ops'] },
        {
          op: 'or',
          nodes: [
            { column: 'salary', op: 'lt', value: 90 },
            { column: 'salary', op: 'gt', value: 110 },
          ],
        },
      ],
    }
    expect(toAgGridRequest(req({ filter }), { columns }).filterModel).toEqual({
      name: { filterType: 'text', type: 'contains', filter: 'a' },
      dept: { filterType: 'set', values: ['eng', 'ops'] },
      salary: {
        filterType: 'number',
        operator: 'OR',
        conditions: [
          { filterType: 'number', type: 'lessThan', filter: 90 },
          { filterType: 'number', type: 'greaterThan', filter: 110 },
        ],
      },
    })
  })

  it('gives an advanced filter model when the tree crosses columns', () => {
    const filter: FilterNode = {
      op: 'or',
      nodes: [
        { column: 'dept', op: 'eq', value: 'eng' },
        { column: 'active', op: 'eq', value: true },
      ],
    }
    expect(toAgGridRequest(req({ filter }), { columns }).filterModel).toEqual({
      filterType: 'join',
      type: 'OR',
      conditions: [
        { filterType: 'text', colId: 'dept', type: 'equals', filter: 'eng' },
        { filterType: 'boolean', colId: 'active', type: 'true' },
      ],
    })
  })

  it('takes the filter type of a range from its values when there is no allow-list', () => {
    const filter: FilterNode = { column: 'salary', op: 'between', value: [80, 90] }
    expect(toAgGridRequest(req({ filter })).filterModel).toEqual({
      salary: {
        filterType: 'number',
        operator: 'AND',
        conditions: [
          { filterType: 'number', type: 'greaterThanOrEqual', filter: 80 },
          { filterType: 'number', type: 'lessThanOrEqual', filter: 90 },
        ],
      },
    })
  })

  it('takes the filter type of a column from the first condition that has a value', () => {
    const filter: FilterNode = {
      op: 'or',
      nodes: [
        { column: 'salary', op: 'blank' },
        { column: 'salary', op: 'gt', value: 110 },
      ],
    }
    expect(toAgGridRequest(req({ filter })).filterModel).toEqual({
      salary: {
        filterType: 'number',
        operator: 'OR',
        conditions: [
          { filterType: 'number', type: 'blank' },
          { filterType: 'number', type: 'greaterThan', filter: 110 },
        ],
      },
    })
  })

  it('keeps the column model of a boolean column that starts with a condition with no value', () => {
    const blankOr = (op: 'eq' | 'ne'): FilterNode => ({
      op: 'or',
      nodes: [
        { column: 'active', op: 'blank' },
        { column: 'active', op, value: true },
      ],
    })
    const model = (type: string) => ({
      active: {
        filterType: 'text',
        operator: 'OR',
        conditions: [
          { filterType: 'text', type: 'blank' },
          { filterType: 'text', type, filter: true },
        ],
      },
    })
    expect(toAgGridRequest(req({ filter: blankOr('ne') })).filterModel).toEqual(model('notEqual'))
    expect(toAgGridRequest(req({ filter: blankOr('eq') })).filterModel).toEqual(model('equals'))
  })

  it('gives an advanced model for what a column model cannot hold', () => {
    const model = (filter: FilterNode) => toAgGridRequest(req({ filter }), { columns }).filterModel
    const lt: FilterNode = { column: 'salary', op: 'lt', value: 90 }
    const gt: FilterNode = { column: 'salary', op: 'gt', value: 110 }
    const number = { filterType: 'number', colId: 'salary' }
    // A range in an OR: an AND in an OR.
    expect(
      model({ op: 'or', nodes: [{ column: 'salary', op: 'inRange', value: [1, 2] }, gt] }),
    ).toEqual({
      filterType: 'join',
      type: 'OR',
      conditions: [
        {
          filterType: 'join',
          type: 'AND',
          conditions: [
            { ...number, type: 'greaterThanOrEqual', filter: 1 },
            { ...number, type: 'lessThan', filter: 2 },
          ],
        },
        { ...number, type: 'greaterThan', filter: 110 },
      ],
    })
    // The same column two times at the top level.
    expect(model({ op: 'and', nodes: [lt, gt] })).toEqual({
      filterType: 'join',
      type: 'AND',
      conditions: [
        { ...number, type: 'lessThan', filter: 90 },
        { ...number, type: 'greaterThan', filter: 110 },
      ],
    })
    // A set filter in a join of one column, and a notIn.
    expect(
      model({
        op: 'or',
        nodes: [
          { column: 'dept', op: 'in', value: ['eng'] },
          { column: 'dept', op: 'notIn', value: ['ops'] },
        ],
      }),
    ).toEqual({
      filterType: 'join',
      type: 'OR',
      conditions: [
        { filterType: 'set', colId: 'dept', type: 'isAnyOf', values: ['eng'] },
        { filterType: 'set', colId: 'dept', type: 'isNoneOf', values: ['ops'] },
      ],
    })
    // A date keeps its value under `filter` in the advanced model.
    expect(
      model({
        op: 'or',
        nodes: [
          { column: 'hired', op: 'gt', value: '2020-01-01' },
          { op: 'not', node: { column: 'name', op: 'contains', value: 'o' } },
        ],
      }),
    ).toEqual({
      filterType: 'join',
      type: 'OR',
      conditions: [
        { filterType: 'date', colId: 'hired', type: 'greaterThan', filter: '2020-01-01' },
        { filterType: 'text', colId: 'name', type: 'notContains', filter: 'o' },
      ],
    })
  })

  it('gives a boolean filter its value as the type, and rejects its other operators', () => {
    const model = (filter: FilterNode) => toAgGridRequest(req({ filter }), { columns }).filterModel
    expect(model({ column: 'active', op: 'eq', value: true })).toEqual({
      filterType: 'boolean',
      colId: 'active',
      type: 'true',
    })
    expect(() => model({ column: 'active', op: 'ne', value: true })).toThrow(/boolean filter/)
  })

  it('checks the range, the search and the values in that order', () => {
    const twice = [
      { column: 'salary', fn: 'sum', as: 'salary' },
      { column: 'salary', fn: 'avg', as: 'salary' },
    ] as RowsRequest['aggregate']
    const run = (r: Partial<RowsRequest>) => () => toAgGridRequest(req(r))
    expect(run({ aggregate: twice })).toThrow(/one aggregate/)
    expect(run({ aggregate: twice, search: 'x' })).toThrow(/quick search/)
    expect(run({ range: { limit: 1 }, search: 'x' })).toThrow(/cursor ranges/)
  })

  it('rejects what AG Grid cannot express, with a clear error', () => {
    const bad = (r: Partial<RowsRequest>) => () => toAgGridRequest(req(r))
    expect(bad({ range: { after: 'c', limit: 10 } })).toThrow(/cursor/)
    expect(bad({ search: 'x' })).toThrow(/search/)
    expect(bad({ sort: [{ column: 'a', dir: 'asc', nulls: 'first' }] })).toThrow(/nulls/)
    expect(bad({ group: { by: ['dept'], keys: [null] } })).toThrow(/null/)
    expect(bad({ aggregate: [{ column: 'salary', fn: 'sum' }] })).toThrow(/as/)
    expect(bad({ filter: { op: 'not', node: { column: 'a', op: 'lt', value: 1 } } })).toThrow(
      AgGridTranslationError,
    )
  })
})

// Leaves the people allow-list accepts. Each one has an AG Grid mapping.
const leaf: fc.Arbitrary<FilterNode> = fc.oneof(
  fc.record({
    column: fc.constant('salary'),
    op: fc.constantFrom('eq', 'ne', 'lt', 'lte', 'gt', 'gte'),
    value: fc.integer({ min: 60, max: 140 }),
  }) as fc.Arbitrary<FilterNode>,
  fc.record({
    column: fc.constant('name'),
    op: fc.constantFrom('eq', 'ne', 'contains', 'startsWith', 'endsWith'),
    value: fc.constantFrom('a', 'An', 'bob', 'e'),
  }) as fc.Arbitrary<FilterNode>,
  fc
    .constantFrom('contains', 'startsWith')
    .map((): FilterNode => ({ op: 'not', node: { column: 'name', op: 'contains', value: 'o' } })),
  fc.record({
    column: fc.constantFrom('dept', 'region'),
    op: fc.constant('in'),
    value: fc.uniqueArray(fc.constantFrom('eng', 'ops', 'sales', 'west', 'east'), {
      minLength: 1,
    }),
  }) as fc.Arbitrary<FilterNode>,
  fc.record({
    column: fc.constant('salary'),
    op: fc.constant('between'),
    value: fc.tuple(fc.integer({ min: 60, max: 100 }), fc.integer({ min: 100, max: 140 })),
  }) as fc.Arbitrary<FilterNode>,
  fc.record({
    column: fc.constant('hired'),
    op: fc.constantFrom('lt', 'gt', 'gte'),
    value: fc.constantFrom('2019-01-01', '2020-06-15', '2021-12-31'),
  }) as fc.Arbitrary<FilterNode>,
  fc.record({
    column: fc.constant('hired'),
    op: fc.constant('inRange'),
    value: fc.constant(['2019-01-01', '2021-01-01']),
  }) as fc.Arbitrary<FilterNode>,
  fc.record({
    column: fc.constant('dept'),
    op: fc.constant('notIn'),
    value: fc.constant(['eng']).map(v => [...v]),
  }) as fc.Arbitrary<FilterNode>,
  fc.record({
    column: fc.constant('active'),
    op: fc.constant('eq'),
    value: fc.boolean(),
  }) as fc.Arbitrary<FilterNode>,
  fc.record({
    column: fc.constantFrom('name', 'dept', 'salary'),
    op: fc.constantFrom('blank'),
  }) as fc.Arbitrary<FilterNode>,
)
const tree: fc.Arbitrary<FilterNode> = fc.oneof(
  leaf,
  fc.record({
    op: fc.constantFrom('and', 'or'),
    nodes: fc.array(
      fc.oneof(
        leaf,
        fc.record({
          op: fc.constant('or'),
          nodes: fc.array(leaf, { minLength: 2, maxLength: 3 }),
        }) as fc.Arbitrary<FilterNode>,
      ),
      { minLength: 2, maxLength: 4 },
    ),
  }) as fc.Arbitrary<FilterNode>,
)

describe('round trip with fromAgGrid and toAgGrid', () => {
  it('fromAgGrid(toAgGridRequest(r)) selects the same rows as r', () => {
    fc.assert(
      fc.property(tree, filter => {
        const back = fromAgGrid(toAgGridRequest(req({ filter }), { columns }), { columns })
        expect(idsOf(back)).toEqual(idsOf(req({ filter })))
      }),
      { numRuns: 300 },
    )
  })

  it('keeps range, sort, groups and values through fromAgGrid', () => {
    fc.assert(
      fc.property(
        fc.record({
          start: fc.nat(1000),
          size: fc.integer({ min: 1, max: 500 }),
          sort: fc.uniqueArray(
            fc.record({
              column: fc.constantFrom('name', 'salary', 'hired'),
              dir: fc.constantFrom('asc', 'desc'),
            }),
            { selector: s => s.column },
          ),
          by: fc.uniqueArray(fc.constantFrom('dept', 'region'), { maxLength: 2 }),
        }),
        ({ start, size, sort, by }) => {
          const r = req({
            range: { start, end: start + size },
            sort: sort as RowsRequest['sort'],
            group: { by, keys: by.slice(0, 1).map(() => 'eng') },
            aggregate: [{ column: 'salary', fn: 'sum', as: 'salary' }],
          })
          expect(fromAgGrid(toAgGridRequest(r), { columns })).toEqual(r)
        },
      ),
    )
  })

  it('fromLoadSuccess(toAgGrid(response)) gives the response back', () => {
    const response: RowsResponse = {
      rows: [{ dept: 'eng', west_salary: 10, east_salary: 20 }],
      count: 1,
      pivotColumns: [
        { field: 'west_salary', keys: ['west'], value: 'salary' },
        { field: 'east_salary', keys: ['east'], value: 'salary' },
      ],
      total: { west_salary: 10, east_salary: 20 },
    }
    const agReq = toAgGridRequest(
      req({ pivot: { by: ['region'], values: [{ column: 'salary', fn: 'sum', as: 'salary' }] } }),
    )
    expect(fromLoadSuccess(toAgGrid(response, agReq), agReq)).toEqual(response)
  })

  it('splits a pivot field into one key for each pivot column', () => {
    const agReq = toAgGridRequest(
      req({
        pivot: {
          by: ['region', 'dept'],
          values: [{ column: 'base_salary', fn: 'sum', as: 'base_salary' }],
        },
      }),
    )
    const out = fromLoadSuccess(
      { rowData: [], pivotResultFields: ['west_eng_x_base_salary'] },
      agReq,
    )
    expect(out.pivotColumns).toEqual([
      { field: 'west_eng_x_base_salary', keys: ['west', 'eng_x'], value: 'base_salary' },
    ])
  })
})

describe('pivot fields of value columns that end the same way', () => {
  const pivotColumns = (by: string[], field: string) => {
    const agReq = toAgGridRequest(
      req({
        pivot: {
          by,
          values: [
            { column: 'salary', fn: 'sum', as: 'salary' },
            { column: 'base_salary', fn: 'sum', as: 'base_salary' },
          ],
        },
      }),
    )
    return fromLoadSuccess({ rowData: [], pivotResultFields: [field] }, agReq).pivotColumns
  }

  it('takes the longest value column', () => {
    expect(pivotColumns(['region'], 'west_base_salary')).toEqual([
      { field: 'west_base_salary', keys: ['west'], value: 'base_salary' },
    ])
    expect(pivotColumns(['region'], 'west_salary')).toEqual([
      { field: 'west_salary', keys: ['west'], value: 'salary' },
    ])
  })

  it('takes the value column that leaves a key for each pivot column', () => {
    expect(pivotColumns(['region', 'dept'], 'west_base_salary')).toEqual([
      { field: 'west_base_salary', keys: ['west', 'base'], value: 'salary' },
    ])
  })

  it('rejects a field that ends with no value column', () => {
    expect(() => pivotColumns(['region'], 'west_bonus')).toThrow(/no value column/)
  })
})

describe('tree data (ADR 0022)', () => {
  it('toAgGridRequest maps the tree path to string groupKeys with no row group columns', () => {
    const ag = toAgGridRequest(req({ tree: { keys: [2, 4] } }))
    expect(ag.groupKeys).toEqual(['2', '4'])
    expect(ag.rowGroupCols).toEqual([])
  })

  it('round trips through fromAgGrid with treeData', () => {
    const tree = conformanceCases().datasets['tree_parent']!
    const back = fromAgGrid(toAgGridRequest(req({ tree: { keys: [2, 4] } })), {
      columns: tree.columns,
      treeData: true,
    })
    expect(back.tree).toEqual({ keys: [2, 4] })
  })

  it('agGridDataSource gives each tree row $count from the AG Grid callbacks', async () => {
    const source = agGridDataSource<{ id: number; kids: number }>({
      getRowId: row => String(row.id),
      tree: { getChildCount: row => row.kids },
      getRows: ({ success }) =>
        success({
          rowData: [
            { id: 1, kids: 2 },
            { id: 2, kids: 0 },
          ],
        }),
    })
    expect(source.capabilities.tree).toBe(true)
    const res = await source.getRows(req({ tree: { keys: [] } }), signal())
    expect(res.rows).toEqual([
      { id: 1, kids: 2, $count: 2 },
      { id: 2, kids: 0, $count: 0 },
    ])
  })
})

describe('agGridDataSource', () => {
  it('calls an AG Grid server function and gives a RowsResponse', async () => {
    const seen: IServerSideGetRowsRequest[] = []
    const source = agGridDataSource<{ id: number }>({
      getRowId: row => String(row.id),
      getRows: ({ request, success }) => {
        seen.push(request)
        success({ rowData: [{ id: 1 }], rowCount: 7 })
      },
    })
    const res = await source.getRows(req({ range: { start: 0, end: 10 } }), signal())
    expect(res).toEqual({ rows: [{ id: 1 }], count: 7 })
    expect(seen[0]).toMatchObject({ startRow: 0, endRow: 10 })
    expect(source.capabilities).toMatchObject({ pivot: true, group: true, transactions: false })
  })

  it('rejects when the server function calls fail', async () => {
    const source = agGridDataSource({ getRowId: String, getRows: ({ fail }) => fail() })
    await expect(source.getRows(base, signal())).rejects.toThrow(/fail/)
  })

  it('rejects a cursor range before it calls the server', async () => {
    let called = false
    const source = agGridDataSource({
      getRowId: String,
      getRows: () => {
        called = true
      },
    })
    await expect(source.getRows(req({ range: { limit: 5 } }), signal())).rejects.toThrow(
      AgGridTranslationError,
    )
    expect(called).toBe(false)
  })

  it('with url, POSTs the AG Grid request and reads LoadSuccessParams', async () => {
    const calls: { url: string; init: RequestInit }[] = []
    const fake = ((url: string, init: RequestInit) => {
      calls.push({ url, init })
      const body: LoadSuccessParams = { rowData: [{ id: 2 }], rowCount: 1 }
      return Promise.resolve(new Response(JSON.stringify(body)))
    }) as typeof fetch
    const source = agGridDataSource({ url: '/ssrm', getRowId: String, fetch: fake })
    const s = signal()
    expect(await source.getRows(base, s)).toEqual({ rows: [{ id: 2 }], count: 1 })
    expect(calls[0]!.url).toBe('/ssrm')
    expect(calls[0]!.init.signal).toBe(s)
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual(toAgGridRequest(base))
  })

  it('with url, rejects an HTTP error and a body with no rowData', async () => {
    const respond = (body: unknown, status: number) =>
      (() => Promise.resolve(new Response(JSON.stringify(body), { status }))) as typeof fetch
    const failing = agGridDataSource({ url: '/x', getRowId: String, fetch: respond({}, 500) })
    await expect(failing.getRows(base, signal())).rejects.toThrow(/500/)
    const empty = agGridDataSource({ url: '/x', getRowId: String, fetch: respond({}, 200) })
    await expect(empty.getRows(base, signal())).rejects.toThrow(/rowData/)
  })
})
