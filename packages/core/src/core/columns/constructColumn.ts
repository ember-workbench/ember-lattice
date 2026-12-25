// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/core/columns/constructColumn.ts @ 9.3.1.
import { isDevelopingApp } from '@embroider/macros'
import type { Table_Internal } from '../../types/Table.ts'
import type { CellData, RowData } from '../../types/type-utils.ts'
import type { TableFeatures } from '../../types/TableFeatures.ts'
import type { AccessorFn, ColumnDef, ColumnDefResolved } from '../../types/ColumnDef.ts'
import type { Column } from '../../types/Column.ts'
import type { Column_CoreProperties } from './coreColumnsFeature.types.ts'

/**
 * Creates or retrieves the column prototype for a table.
 * The prototype is cached on the table and shared by all column instances.
 */
function getColumnPrototype<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): object {
  if (!table._columnPrototype) {
    table._columnPrototype = { table }
    const features = Object.values(table._features)
    for (let i = 0; i < features.length; i++) {
      features[i]!.assignColumnPrototype?.(table._columnPrototype, table)
    }
  }
  return table._columnPrototype
}

function keyAccessor<TData extends RowData, TValue extends CellData>(
  accessorKey: PropertyKey | undefined,
): AccessorFn<TData, TValue> | undefined {
  if (accessorKey === undefined) return undefined

  // Support deep accessor keys
  if (typeof accessorKey === 'string' && accessorKey.includes('.')) {
    return deepKeyAccessor(accessorKey)
  }

  return (originalRow: TData) =>
    (originalRow as Record<PropertyKey, unknown>)[accessorKey] as TValue
}

function deepKeyAccessor<TData extends RowData, TValue extends CellData>(
  accessorKey: string,
): AccessorFn<TData, TValue> {
  const keys = accessorKey.split('.')
  return (originalRow: TData) => {
    let result: unknown = originalRow

    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]!
      result = (result as Record<string, unknown> | null | undefined)?.[key]
      if (isDevelopingApp() && result === undefined) {
        console.warn(`"${key}" in deeply nested key "${accessorKey}" returned undefined.`)
      }
    }

    return result as TValue
  }
}

function missingIdError(hasAccessorFn: boolean): Error {
  if (!isDevelopingApp()) return new Error()
  return new Error(
    hasAccessorFn
      ? `coreColumnsFeature require an id when using an accessorFn`
      : `coreColumnsFeature require an id when using a non-string header`,
  )
}

/**
 * Constructs a column instance from normalized table internals.
 *
 * This wires core properties, feature prototype APIs, and instance data used by table rendering and row-model operations.
 */
export function constructColumn<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(
  table: Table_Internal<TFeatures, TData>,
  columnDef: ColumnDef<TFeatures, TData, TValue>,
  depth: number,
  parent?: Column<TFeatures, TData, TValue>,
): Column<TFeatures, TData, TValue> {
  const defaultColumn = table.getDefaultColumnDef()

  const resolvedColumnDef = {
    ...defaultColumn,
    ...columnDef,
  } as ColumnDefResolved<Record<never, never>, TData, TValue>

  const accessorKey = resolvedColumnDef.accessorKey
  const accessorKeyString = accessorKey === undefined ? undefined : String(accessorKey)

  const id =
    resolvedColumnDef.id ??
    accessorKeyString?.replaceAll('.', '_') ??
    (typeof resolvedColumnDef.header === 'string' ? resolvedColumnDef.header : undefined)

  // `ValueMember` stays deferred for a generic `TValue`. Only `AnyValue` selects the
  // `unknown` accessor, and `table_getAllColumns` gives `unknown` for that def.
  const accessorFn =
    (resolvedColumnDef.accessorFn as AccessorFn<TData, TValue> | undefined) ||
    keyAccessor<TData, TValue>(accessorKey as PropertyKey | undefined)

  if (!id) {
    throw missingIdError(!!resolvedColumnDef.accessorFn)
  }

  // Create column with shared prototype for memory efficiency
  const columnPrototype = getColumnPrototype(table)
  const column = Object.create(columnPrototype) as Column_CoreProperties<TFeatures, TData, TValue>

  // Only assign instance-specific properties
  column.accessorFn = accessorFn
  column.columnDef = resolvedColumnDef as ColumnDef<TFeatures, TData, TValue>
  column.columns = []
  column.depth = depth
  column.id = `${String(id)}`
  column.parent = parent

  // Initialize instance-specific data for features that need it
  const initFns = table._columnInstanceInitFns
  for (let i = 0; i < initFns.length; i++) {
    initFns[i]!(column as Column<TFeatures, TData, TValue>)
  }

  return column as Column<TFeatures, TData, TValue>
}
