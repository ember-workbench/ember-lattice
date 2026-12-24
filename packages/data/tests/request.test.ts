import { describe, expect, it } from 'vitest'
import { evaluate, type AllowList } from '@ember-lattice/protocol'
import { columnFilterNode, toRowsRequest } from '../src/request.ts'

const allow: AllowList = [
  { name: 'id', type: 'number', key: true, sort: true, filter: ['eq', 'in'] },
  { name: 'name', type: 'string', sort: true, filter: ['contains', 'eq'], search: true },
  { name: 'team', type: 'string', group: true, filter: ['eq', 'in'] },
  { name: 'salary', type: 'number', filter: ['gt', 'between'], aggregate: ['sum'] },
]
const rows = [
  { id: 1, name: 'Ada', team: 'a', salary: 10 },
  { id: 2, name: 'Bob', team: 'b', salary: 20 },
  { id: 3, name: 'Cid', team: 'a', salary: 30 },
]

describe('toRowsRequest', () => {
  it('maps sorting, filters, the global filter and grouping to a valid request', () => {
    const req = toRowsRequest(
      {
        sorting: [{ id: 'name', desc: true }],
        columnFilters: [
          { id: 'team', value: 'a' },
          { id: 'salary', value: { op: 'gt', value: 5 } },
        ],
        globalFilter: 'a',
        grouping: [],
      },
      { range: { start: 0, end: 10 } },
    )
    expect(req).toEqual({
      v: 1,
      range: { start: 0, end: 10 },
      sort: [{ column: 'name', dir: 'desc' }],
      filter: {
        op: 'and',
        nodes: [
          { column: 'team', op: 'contains', value: 'a' },
          { column: 'salary', op: 'gt', value: 5 },
        ],
      },
      search: 'a',
      group: { by: [], keys: [] },
      aggregate: [],
    })
  })

  it('makes requests that the protocol parser accepts', () => {
    const req = toRowsRequest(
      { sorting: [{ id: 'id', desc: true }], columnFilters: [{ id: 'team', value: ['a'] }] },
      { range: { start: 0, end: 2 }, count: true },
    )
    expect(evaluate(req, rows, allow).rows.map(r => r['id'])).toEqual([3, 1])
  })

  it('leaves out the optional keys when they have no value', () => {
    const req = toRowsRequest({ globalFilter: '' }, { range: { start: 0, end: 1 } })
    expect(Object.keys(req)).toEqual(['v', 'range', 'sort', 'filter', 'group', 'aggregate'])
    expect(req.filter).toBeNull()
  })

  it('sends the group path and the aggregates as column ids', () => {
    const req = toRowsRequest(
      { grouping: ['team'] },
      {
        range: { start: 0, end: 10 },
        keys: ['a'],
        aggregate: [{ column: 'salary', fn: 'sum' }],
      },
    )
    expect(req.group).toEqual({ by: ['team'], keys: ['a'] })
    expect(req.aggregate).toEqual([{ column: 'salary', fn: 'sum', as: 'salary' }])
  })

  it('sends a tree path, and no group levels, for tree data', () => {
    const req = toRowsRequest({ grouping: ['team'] }, { tree: [1, 2] })
    expect(req.tree).toEqual({ keys: [1, 2] })
    expect(req.group).toEqual({ by: [], keys: [] })
    expect(toRowsRequest({}, {}).tree).toBeUndefined()
  })

  it('sends the quick and the advanced filter of the UI package', () => {
    const advanced = {
      op: 'or',
      nodes: [
        { column: 'team', op: 'eq', value: 'a' },
        { op: 'not', node: { column: 'salary', op: 'gt', value: 5 } },
      ],
    }
    const both = toRowsRequest(
      { globalFilter: { quick: 'ada', advanced }, columnFilters: [{ id: 'team', value: ['a'] }] },
      {},
    )
    expect(both.search).toBe('ada')
    expect(both.filter).toEqual({
      op: 'and',
      nodes: [{ column: 'team', op: 'in', value: ['a'] }, advanced],
    })
    const one = toRowsRequest({ globalFilter: { quick: '', advanced } }, {})
    expect(one.search).toBeUndefined()
    expect(one.filter).toEqual(advanced)
    const none = toRowsRequest({ globalFilter: { quick: 'x', advanced: null } }, {})
    expect([none.search, none.filter]).toEqual(['x', null])
    expect(toRowsRequest({ globalFilter: 5 }, {}).search).toBeUndefined()
  })

  it('sets each optional key that has a value, and the first 100 rows by default', () => {
    const pivot = { by: ['team'], values: [] }
    const req = toRowsRequest({}, { pivot, columns: ['id'], count: true })
    expect(req).toEqual({
      v: 1,
      range: { start: 0, end: 100 },
      sort: [],
      filter: null,
      group: { by: [], keys: [] },
      aggregate: [],
      pivot,
      columns: ['id'],
      count: true,
    })
  })

  it('uses the pagination state when no range is given', () => {
    const req = toRowsRequest({ pagination: { pageIndex: 2, pageSize: 25 } }, {})
    expect(req.range).toEqual({ start: 50, end: 75 })
  })
})

describe('columnFilterNode', () => {
  it('keeps the trees that the filter UI writes', () => {
    const blankOr = {
      op: 'or',
      nodes: [
        { column: 'a', op: 'in', value: ['x'] },
        { column: 'a', op: 'blank' },
      ],
    }
    expect(columnFilterNode('a', blankOr)).toEqual(blankOr)
    const notContains = { op: 'not', node: { column: 'a', op: 'contains', value: 'x' } }
    expect(columnFilterNode('a', notContains)).toEqual(notContains)
    expect(columnFilterNode('a', { op: 'and', nodes: [blankOr, notContains] })).toEqual({
      op: 'and',
      nodes: [blankOr, notContains],
    })
    // A leaf with no column is on the column of the filter.
    expect(columnFilterNode('a', { op: 'not', node: { op: 'blank' } })).toEqual({
      op: 'not',
      node: { column: 'a', op: 'blank' },
    })
    expect(columnFilterNode('a', { op: 'and', nodes: [{ op: 'eq' }] })).toBeNull()
    expect(columnFilterNode('a', { op: 'or', nodes: 1 })).toBeNull()
    expect(columnFilterNode('a', { op: 'not' })).toBeNull()
  })

  it('maps each value shape to one leaf', () => {
    expect(columnFilterNode('a', 'x')).toEqual({ column: 'a', op: 'contains', value: 'x' })
    expect(columnFilterNode('a', 3)).toEqual({ column: 'a', op: 'eq', value: 3 })
    expect(columnFilterNode('a', true)).toEqual({ column: 'a', op: 'eq', value: true })
    expect(columnFilterNode('a', [1, 2])).toEqual({ column: 'a', op: 'in', value: [1, 2] })
    expect(columnFilterNode('a', { op: 'blank' })).toEqual({ column: 'a', op: 'blank' })
    expect(columnFilterNode('a', { op: 'between', value: [1, 2] })).toEqual({
      column: 'a',
      op: 'between',
      value: [1, 2],
    })
    expect(columnFilterNode('a', { op: 'gte', value: '2' })).toEqual({
      column: 'a',
      op: 'gte',
      value: '2',
    })
    expect(columnFilterNode('a', { op: 'notIn', value: [1, null, 'x'] })).toEqual({
      column: 'a',
      op: 'notIn',
      value: [1, 'x'],
    })
    expect(columnFilterNode('a', [null, {}])).toBeNull()
    for (const bad of [
      { op: 'eq' },
      { op: 'eq', value: [1] },
      { op: 'in', value: 1 },
      { op: 'between', value: [1] },
      { op: 'inRange', value: [1, null] },
      { op: 'nope', value: 1 },
      { value: 1 },
      new Date(0),
    ]) {
      expect(columnFilterNode('a', bad), JSON.stringify(bad)).toBeNull()
    }
    expect(columnFilterNode('a', '')).toBeNull()
    expect(columnFilterNode('a', null)).toBeNull()
    expect(columnFilterNode('a', [])).toBeNull()
  })
})
