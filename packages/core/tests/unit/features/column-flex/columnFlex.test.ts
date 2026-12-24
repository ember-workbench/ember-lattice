import { describe, expect, it } from 'vitest'
import {
  applyFlexWidths,
  autoSizeColumns,
  columnSizingFeature,
  columnVisibilityFeature,
  constructTable,
  flexWidths,
} from '../../../../src/index.ts'
import { testFeatures } from '../../../fixtures/features.ts'
import type { ColumnDef } from '../../../../src/index.ts'

const features = testFeatures({ columnSizingFeature, columnVisibilityFeature })
type Row = { a: string; b: string; c: string; d: string }
const columns: ColumnDef<typeof features, Row>[] = [
  { accessorKey: 'a', size: 100 },
  { accessorKey: 'b', flex: 1 },
  { accessorKey: 'c', flex: 2, maxSize: 150 },
  { accessorKey: 'd', flex: 1, minSize: 120 },
]
const table = () => constructTable({ features, data: [] as Row[], columns })

describe('flexWidths', () => {
  it('splits the free width by flex, in whole pixels that add up to the free width', () => {
    expect(
      flexWidths(
        [
          { id: 'x', flex: 1, minSize: 0, maxSize: Infinity },
          { id: 'y', flex: 2, minSize: 0, maxSize: Infinity },
        ],
        100,
      ),
    ).toEqual({ x: 33, y: 67 })
  })

  it('clamps to min and max size, and gives the rest to the other flex columns', () => {
    const sizes = flexWidths(
      [
        { id: 'b', flex: 1, minSize: 20, maxSize: Infinity },
        { id: 'c', flex: 2, minSize: 20, maxSize: 150 },
        { id: 'd', flex: 1, minSize: 120, maxSize: Infinity },
      ],
      500,
    )
    expect(sizes).toEqual({ b: 175, c: 150, d: 175 })
  })

  it('fills the free width when one column is too small and another is too large', () => {
    const [min, max] = [
      { minSize: 20, maxSize: Infinity },
      { minSize: 20, maxSize: 240 },
    ]
    expect(
      flexWidths(
        [
          { id: 'x', flex: 1, ...min, minSize: 160 },
          { id: 'y', flex: 5, ...max },
        ],
        300,
      ),
    ).toEqual({ x: 160, y: 140 })
    expect(
      flexWidths(
        [
          { id: 'x', flex: 1, ...min, minSize: 200 },
          { id: 'y', flex: 1, ...max, maxSize: 90 },
        ],
        300,
      ),
    ).toEqual({ x: 210, y: 90 })
  })
})

describe('applyFlexWidths', () => {
  it('sizes the visible flex columns from the available width', () => {
    const t = table()
    applyFlexWidths(t, 600)
    expect(t.getAllLeafColumns().map(c => c.getSize())).toEqual([100, 175, 150, 175])
    expect(t.getTotalSize()).toBe(600)
  })

  it('leaves hidden columns out', () => {
    const t = table()
    t.setColumnVisibility({ c: false })
    applyFlexWidths(t, 600)
    expect(t.getColumn('b')!.getSize()).toBe(250)
    expect(t.getColumn('d')!.getSize()).toBe(250)
  })

  it('keeps the min size when the free width is too small', () => {
    const t = table()
    applyFlexWidths(t, 50)
    expect(t.getColumn('b')!.getSize()).toBe(20)
    expect(t.getColumn('d')!.getSize()).toBe(120)
  })
})

describe('autoSizeColumns', () => {
  it('sets each size from the measured width, between min and max', () => {
    const t = table()
    const measured: Record<string, number> = { a: 87.4, b: 5, c: 900 }
    const sizes = autoSizeColumns(t, column => measured[column.id])
    expect(sizes).toEqual({ a: 88, b: 20, c: 150 })
    expect(t.getColumn('a')!.getSize()).toBe(88)
    expect(t.getColumn('d')!.getSize()).toBe(150)
  })

  it('sizes only the named columns', () => {
    const t = table()
    autoSizeColumns(t, () => 60, ['b'])
    expect(t.atoms.columnSizing.get()).toEqual({ b: 60 })
  })
})
