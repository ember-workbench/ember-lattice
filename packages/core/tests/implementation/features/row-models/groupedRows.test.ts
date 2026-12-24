// Rows that a grouping changed: pinned rows, "select all", the last value and the sort.
import { describe, expect, it } from 'vitest'
import {
  aggregationFns,
  columnFilteringFeature,
  columnGroupingFeature,
  constructTable,
  createFilteredRowModel,
  createGroupedRowModel,
  createSortedRowModel,
  filterFns,
  rowAggregationFeature,
  rowExpandingFeature,
  rowPinningFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFns,
} from '../../../../src/index.ts'
import { testFeatures } from '../../../fixtures/features.ts'
import type { ColumnDef, TableOptions } from '../../../../src/index.ts'

interface Order {
  id: string
  team?: string
  city?: string
  total?: number
  children?: Array<Order>
}

const features = testFeatures({
  aggregationFns,
  columnFilteringFeature,
  columnGroupingFeature,
  filterFns,
  filteredRowModel: createFilteredRowModel(),
  groupedRowModel: createGroupedRowModel(),
  rowAggregationFeature,
  rowExpandingFeature,
  rowPinningFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFns,
  sortedRowModel: createSortedRowModel(),
})

const columns: Array<ColumnDef<typeof features, Order>> = [
  { accessorKey: 'team', filterFn: 'equals' },
  { accessorKey: 'city' },
  { accessorKey: 'total', aggregationFn: 'last' },
]

const orders: Array<Order> = [
  { id: '1', team: 'red', city: 'Rome', total: 1 },
  { id: '2', team: 'blue', city: 'Oslo', total: 2 },
  { id: '3', team: 'red', city: 'Oslo', total: 3 },
]

function tableOf(options: Partial<TableOptions<typeof features, Order>> = {}) {
  return constructTable<typeof features, Order>({
    features,
    columns,
    data: orders,
    getRowId: row => row.id,
    getSubRows: row => row.children,
    ...options,
  })
}

describe('a pinned row that a filter removes from its group', () => {
  function pinnedTable() {
    const table = tableOf({
      initialState: { grouping: ['team'], expanded: true, rowPinning: { top: ['2'], bottom: [] } },
    })
    expect(table.getTopRows().map(row => row.id)).toEqual(['2'])
    table.setColumnFilters([{ id: 'team', value: 'red' }])
    return table
  }

  it('stays in the pinned rows', () => {
    expect(
      pinnedTable()
        .getTopRows()
        .map(row => row.id),
    ).toEqual(['2'])
  })

  it('stays in the pinned rows after the grouping ends', () => {
    const table = pinnedTable()
    table.getRowModel()
    table.setGrouping([])
    const [row] = table.getTopRows()
    expect(row!.id).toBe('2')
    expect(row!.parentId).toBeUndefined()
    expect(row!.depth).toBe(0)
  })
})

describe('"select all" after a change of the grouping, before the rows are read', () => {
  function regroupedTable() {
    const table = tableOf({
      enableSubRowSelection: () => true,
      initialState: { grouping: ['team'], expanded: true },
    })
    table.getRowModel()
    table.setGrouping(['city'])
    return table
  }

  it('selects all the rows', () => {
    const table = regroupedTable()
    table.toggleAllRowsSelected(true)
    expect(table.atoms.rowSelection.get()).toEqual({ 1: true, 2: true, 3: true })
  })

  it('tells that not all the rows are selected', () => {
    const table = regroupedTable()
    table.setRowSelection({ 1: true })
    expect(table.getIsAllRowsSelected()).toBe(false)
  })
})

describe('the last value of a group with groups in it', () => {
  it('is the value of the last row, not of the last group', () => {
    const table = tableOf({
      data: [
        { id: '1', team: 'red', city: 'Rome', total: 1 },
        { id: '2', team: 'red', city: 'Oslo', total: 2 },
        { id: '3', team: 'red', city: 'Rome', total: 3 },
      ],
      initialState: { grouping: ['team', 'city'] },
    })
    expect(table.getRowModel().rows[0]!.getValue('total')).toBe(3)
  })
})

describe('a sort by a column with two aggregations', () => {
  it.each(['basic', 'datetime', 'alphanumeric', 'text'] as const)(
    'keeps the order of the groups for %s, and sorts the rows in each group',
    sortFn => {
      const table = tableOf({
        columns: [
          { accessorKey: 'team' },
          { accessorKey: 'total', aggregationFn: ['sum', 'count'], sortFn },
        ],
        initialState: { grouping: ['team'], sorting: [{ id: 'total', desc: true }] },
      })
      const rows = table.getSortedRowModel().rows
      expect(rows.map(row => row.id)).toEqual(['team:red', 'team:blue'])
      expect(rows[0]!.subRows.map(row => row.id)).toEqual(['3', '1'])
    },
  )
})
