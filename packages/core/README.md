# @ember-lattice/core

The Lattice engine: columns, rows, state atoms, features and the row model pipeline, in Ember-native code.

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## How to extend ColumnMeta / TableMeta / FilterFns / SortFns / AggregationFns / FilterMeta

These interfaces are empty in Lattice. Add your own keys with a `declare module` augmentation.

TypeScript merges two declarations of an interface only when the type parameters have the same names. `ColumnMeta` and `TableMeta` use type parameter names that start with `_`. Use the same names in your augmentation:

```ts
import '@ember-lattice/core'
import type { CellData, RowData, TableFeatures } from '@ember-lattice/core'

declare module '@ember-lattice/core' {
  interface ColumnMeta<
    _TFeatures extends TableFeatures,
    _TData extends RowData,
    _TValue extends CellData = CellData,
  > {
    align?: 'start' | 'end'
  }

  interface TableMeta<_TFeatures extends TableFeatures, _TData extends RowData> {
    updateData: (rowIndex: number, columnId: string, value: unknown) => void
  }
}
```

`FilterFns`, `SortFns`, `AggregationFns` and `FilterMeta` have no type parameters:

```ts
import '@ember-lattice/core'
import type {
  AggregationFnDef,
  FilterFn,
  RowData,
  SortFn,
  TableFeatures,
} from '@ember-lattice/core'

declare module '@ember-lattice/core' {
  interface FilterFns {
    fuzzy: FilterFn<TableFeatures, RowData>
  }

  interface SortFns {
    byLength: SortFn<TableFeatures, RowData>
  }

  interface AggregationFns {
    median: AggregationFnDef<TableFeatures, RowData, unknown, unknown>
  }

  interface FilterMeta {
    itemRank: number
  }
}
```

A feature set can also declare these types in a type-only slot, for example `tableFeatures({ ..., columnMeta: {} as MyColumnMeta })`. The slot wins over the global interface.

## Lattice features

These features are not in the TanStack port, and not in `stockFeatures`. Add them to `features`
to use them. ADR 0019 gives the decisions.

- `columnPivotingFeature`: the `columnPivoting` state (`enabled`, `by`, `values`) and
  `table.getPivotResult()`. The result rows and columns are the same as the protocol
  `evaluate()` gives. A pivot value can have `showAs` (`percentOfGrandTotal`,
  `percentOfRowTotal` or `percentOfColumnTotal`).
- `calculatedColumnsFeature`: a column def with `expression`, such as `price * qty`. Errors are
  `ExpressionError` values.
- `valueCacheFeature`: keeps accessor results for each row object, so a data change runs the
  accessors of the changed rows only. Call `table.invalidateRowValues(row)` after a change to a
  row object in place.

These are functions:

- `applyFlexWidths(table, width)` sizes the columns with `flex` from the available width.
- `autoSizeColumns(table, measure)` sizes columns from measured content widths.
- `sortFn_bigint` and `filterFn_bigint*` sort and filter `bigint` values.
- `filterFn_groupKeys` keeps the rows in the chosen groups (a list of group key paths).
