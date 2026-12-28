# Locale

Lattice shows its own text in English: aria labels, live-region messages, menus, panels,
filters, editors and the sheet UI. You can replace each string through one map, the locale text.
The numbers in the text, the plurals and the column type formats follow one locale.

## Set the locale for the app

Call `setLatticeLocale` with the owner of the app. Each Lattice surface of that owner reads the
locale. The app needs no config and no service. Call it again to change the text: the surfaces
render again.

```ts
import { setLatticeLocale } from '@ember-lattice/core'

export default class ApplicationRoute extends Route {
  beforeModel() {
    setLatticeLocale(getOwner(this)!, {
      locale: 'de-DE',
      text: {
        'ui.statusBar.total': 'Gesamt: {count}',
        'ui.columnMenu.sortAscending': 'Aufsteigend sortieren',
        'editing.pastedCells.one': '{count} Zelle eingefügt.',
        'editing.pastedCells.other': '{count} Zellen eingefügt.',
      },
    })
  }
}
```

A key that the map does not give keeps its English default. The type of `text` is
`LatticeLocaleTextOverride`, so TypeScript finds a key that does not exist.

## Replace the text of one component

Each component with text takes a `@localeText` arg. It replaces the owner text for that
component and for the parts that it renders.

```hbs
<:toolbar as |grid|>
  <Toolbar @table={{grid.table}} @localeText={{this.toolbarText}} />
</:toolbar>
```

A plain class has no owner. Give the owner to `EditController`. Then the controller messages use
the owner text:

```ts
new EditController({ onCellEdit, owner: getOwner(this) })
```

## Params and plurals

A param is a name in braces, such as `{column}`. A component gives each param by its name, so
a translation can put the param in a different position. A number param shows in the locale:
`1234` is `1.234` in `de-DE`.

A plural key has two forms, `.one` and `.other`. Lattice selects the form with
`Intl.PluralRules` for the locale. A locale with more forms can also give `.zero`, `.two`,
`.few` and `.many`, for example `editing.pastedCells.few` for Polish. When a form is missing,
Lattice uses `.other`.

## Numbers and dates

The locale goes to the column types of `@ember-lattice/column-types`. The filters read typed
text in the locale (`1.500` in `de-DE` is 1500). The set filter shows the values in the locale.
An `EditController` with an `owner` reads pasted text in the locale. The sparkline name shows
its numbers in the locale. The grid shows its cell text and the numbers in its messages in
the locale.

The locale of the owner applies to all surfaces. A `@locale` arg on a component (or the
`locale` option of `EditController`) replaces it for that component.

## Right to left

The locale text does not change the direction. Set `dir="rtl"` on the page or on a parent of the
grid, as before. The pinned columns and the keys follow the direction.

## Limits

- The row numbers and the board lane counts show Latin digits in each locale.
- In the engine form, a column with no `header` shows its ID.
- An auto column makes its header from the data key with English casing (`owner_name` gives
  `Owner name`). Declare the column with a `@label` to translate it.
- `<g.SelectionColumn>` and `<g.RowNumberColumn>` get the locale of the grid. In the engine
  form, `rowNumberColumn` and `selectionColumn` have no owner. Give them
  `locale: latticeLocale(owner)` or a `header` to translate their header.

## Keys

The map is `DEFAULT_LOCALE_TEXT` in `@ember-lattice/core`. A test checks that this table and the
map agree.

| Key                                    | English default                                                            |
| -------------------------------------- | -------------------------------------------------------------------------- |
| `ui.statusBar.label`                   | `Grid status`                                                              |
| `ui.statusBar.total`                   | `Total: {count}`                                                           |
| `ui.statusBar.filtered`                | `Filtered: {count}`                                                        |
| `ui.statusBar.selected`                | `Selected: {count}`                                                        |
| `ui.toolbar.label`                     | `Grid tools`                                                               |
| `ui.toolbar.density`                   | `Density`                                                                  |
| `ui.toolbar.densityCompact`            | `Compact`                                                                  |
| `ui.toolbar.densityNormal`             | `Normal`                                                                   |
| `ui.toolbar.densityComfortable`        | `Comfortable`                                                              |
| `ui.quickFilter.label`                 | `Search all columns`                                                       |
| `ui.quickFilter.placeholder`           | `Search`                                                                   |
| `ui.sideBar.label`                     | `Tool panels`                                                              |
| `ui.sideBar.columns`                   | `Columns`                                                                  |
| `ui.sideBar.filters`                   | `Filters`                                                                  |
| `ui.columnsPanel.label`                | `Column tools`                                                             |
| `ui.columnsPanel.tree`                 | `Columns`                                                                  |
| `ui.columnsPanel.pivotMode`            | `Pivot mode`                                                               |
| `ui.columnsPanel.rowGroups`            | `Row groups`                                                               |
| `ui.columnsPanel.rowGroupsHint`        | `Drag a column here to group the rows`                                     |
| `ui.columnsPanel.values`               | `Values`                                                                   |
| `ui.columnsPanel.valuesHint`           | `Drag a column here to aggregate it`                                       |
| `ui.columnsPanel.columnLabels`         | `Column labels`                                                            |
| `ui.columnsPanel.columnLabelsHint`     | `Drag a column here to pivot`                                              |
| `ui.columnsPanel.aggregateOf`          | `Aggregate of {column}`                                                    |
| `ui.columnsPanel.showAs`               | `Show {column} as`                                                         |
| `ui.columnsPanel.remove`               | `Remove {column}`                                                          |
| `ui.columnsPanel.noCalculation`        | `No calculation`                                                           |
| `ui.columnsPanel.percentOfGrandTotal`  | `% of grand total`                                                         |
| `ui.columnsPanel.percentOfRowTotal`    | `% of row total`                                                           |
| `ui.columnsPanel.percentOfColumnTotal` | `% of column total`                                                        |
| `ui.columnMenu.trigger`                | `{column} column menu`                                                     |
| `ui.columnMenu.sortAscending`          | `Sort ascending`                                                           |
| `ui.columnMenu.sortDescending`         | `Sort descending`                                                          |
| `ui.columnMenu.clearSort`              | `Clear sort`                                                               |
| `ui.columnMenu.pinStart`               | `Pin to start`                                                             |
| `ui.columnMenu.pinEnd`                 | `Pin to end`                                                               |
| `ui.columnMenu.noPin`                  | `No pin`                                                                   |
| `ui.columnMenu.autoSizeThis`           | `Autosize this column`                                                     |
| `ui.columnMenu.autoSizeAll`            | `Autosize all columns`                                                     |
| `ui.columnMenu.groupBy`                | `Group by {column}`                                                        |
| `ui.columnMenu.hide`                   | `Hide column`                                                              |
| `ui.columnMenu.filter`                 | `Filter…`                                                                  |
| `ui.columnMenu.filterTitle`            | `Filter {column}`                                                          |
| `ui.contextMenu.label`                 | `Cell actions`                                                             |
| `ui.contextMenu.copy`                  | `Copy`                                                                     |
| `ui.contextMenu.copyWithHeaders`       | `Copy with headers`                                                        |
| `ui.contextMenu.paste`                 | `Paste`                                                                    |
| `ui.headerEdit.input`                  | `Column name`                                                              |
| `ui.headerEdit.rename`                 | `Rename {column}`                                                          |
| `ui.find.label`                        | `Find in grid`                                                             |
| `ui.find.input`                        | `Find`                                                                     |
| `ui.find.count`                        | `{position} of {count}`                                                    |
| `ui.find.previous`                     | `Previous match`                                                           |
| `ui.find.next`                         | `Next match`                                                               |
| `ui.filter.label`                      | `Filter {column}`                                                          |
| `ui.filter.conditionPart`              | `Filter {column} by condition`                                             |
| `ui.filter.valuesPart`                 | `Filter {column} by values`                                                |
| `ui.filter.condition`                  | `Condition`                                                                |
| `ui.filter.value`                      | `Filter value`                                                             |
| `ui.filter.valueTo`                    | `Filter value to`                                                          |
| `ui.filter.searchValues`               | `Search values`                                                            |
| `ui.filter.searchPlaceholder`          | `Search`                                                                   |
| `ui.filter.selectAll`                  | `Select all`                                                               |
| `ui.filter.values`                     | `Values`                                                                   |
| `ui.filter.blanks`                     | `(Blanks)`                                                                 |
| `ui.filter.groupFilter`                | `Group filter`                                                             |
| `ui.filter.groupFilterColumn`          | `Filter column`                                                            |
| `ui.filter.op.contains`                | `Contains`                                                                 |
| `ui.filter.op.notContains`             | `Does not contain`                                                         |
| `ui.filter.op.eq`                      | `Equals`                                                                   |
| `ui.filter.op.ne`                      | `Does not equal`                                                           |
| `ui.filter.op.startsWith`              | `Starts with`                                                              |
| `ui.filter.op.endsWith`                | `Ends with`                                                                |
| `ui.filter.op.lt`                      | `Less than`                                                                |
| `ui.filter.op.lte`                     | `Less than or equal`                                                       |
| `ui.filter.op.gt`                      | `Greater than`                                                             |
| `ui.filter.op.gte`                     | `Greater than or equal`                                                    |
| `ui.filter.op.between`                 | `Between`                                                                  |
| `ui.filter.op.blank`                   | `Blank`                                                                    |
| `ui.filter.op.notBlank`                | `Not blank`                                                                |
| `ui.filter.dateOp.eq`                  | `On`                                                                       |
| `ui.filter.dateOp.ne`                  | `Not on`                                                                   |
| `ui.filter.dateOp.lt`                  | `Before`                                                                   |
| `ui.filter.dateOp.gt`                  | `After`                                                                    |
| `ui.filter.dateOp.gte`                 | `On or after`                                                              |
| `ui.advancedFilter.label`              | `Advanced filter`                                                          |
| `ui.advancedFilter.condition`          | `Condition`                                                                |
| `ui.advancedFilter.column`             | `Column`                                                                   |
| `ui.advancedFilter.value`              | `Value`                                                                    |
| `ui.advancedFilter.valueTo`            | `Value to`                                                                 |
| `ui.advancedFilter.removeCondition`    | `Remove condition`                                                         |
| `ui.advancedFilter.group`              | `Group {path}`                                                             |
| `ui.advancedFilter.conditionAt`        | `Condition {path}`                                                         |
| `ui.advancedFilter.join`               | `Join`                                                                     |
| `ui.advancedFilter.joinAnd`            | `All (AND)`                                                                |
| `ui.advancedFilter.joinOr`             | `Any (OR)`                                                                 |
| `ui.advancedFilter.addCondition`       | `Add condition`                                                            |
| `ui.advancedFilter.addGroup`           | `Add group`                                                                |
| `ui.advancedFilter.removeGroup`        | `Remove group`                                                             |
| `ui.advancedFilter.apply`              | `Apply`                                                                    |
| `ui.advancedFilter.clear`              | `Clear`                                                                    |
| `editing.savedCell`                    | `Saved {column}`                                                           |
| `editing.saveCellFailed`               | `The save of {column} failed: {error}`                                     |
| `editing.savedRow`                     | `Saved the row`                                                            |
| `editing.saveRowFailed`                | `The save of the row failed: {error}`                                      |
| `editing.saveFailed`                   | `The save failed`                                                          |
| `editing.pastedCells.one`              | `Pasted {count} cell.`                                                     |
| `editing.pastedCells.other`            | `Pasted {count} cells.`                                                    |
| `editing.refusedValues.one`            | `{count} value was refused.`                                               |
| `editing.refusedValues.other`          | `{count} values were refused.`                                             |
| `editing.richSelect.options`           | `Options`                                                                  |
| `charts.sparkline.noData`              | `Trend: no data`                                                           |
| `charts.sparkline.label`               | `Trend: minimum {min}, maximum {max}, last {last}`                         |
| `charts.chart.line`                    | `Line chart`                                                               |
| `charts.chart.area`                    | `Area chart`                                                               |
| `charts.chart.bar`                     | `Bar chart`                                                                |
| `charts.chart.description`             | `{type} of {series} by {category}, {points}.`                              |
| `charts.chart.points.one`              | `{count} point`                                                            |
| `charts.chart.points.other`            | `{count} points`                                                           |
| `charts.chart.category`                | `Category`                                                                 |
| `sheet.formula`                        | `Formula`                                                                  |
| `sheet.functions`                      | `Functions`                                                                |
| `sheet.cancelEdit`                     | `Cancel the edit`                                                          |
| `sheet.acceptEdit`                     | `Save the edit`                                                            |
| `sheet.insertFunction`                 | `fx: Insert a function`                                                    |
| `sheet.commonFunctions`                | `Common`                                                                   |
| `sheet.allFunctions`                   | `All functions`                                                            |
| `sheet.pointCell`                      | `Click a cell, or drag across cells`                                       |
| `sheet.pointMore`                      | `Type a comma to add more cells`                                           |
| `sheet.tabs`                           | `Sheets`                                                                   |
| `sheet.sheetName`                      | `Sheet name`                                                               |
| `sheet.addSheet`                       | `Add sheet`                                                                |
| `sheet.newSheetName`                   | `Sheet{number}`                                                            |
| `sheet.otherUsers`                     | `Other users`                                                              |
| `sheet.peerEditing`                    | `{place}, editing`                                                         |
| `sheet.peerLock`                       | `Locked: {name} is editing this cell.`                                     |
| `sheet.peerCursor`                     | `{name} is on this cell.`                                                  |
| `sheet.peerSelection`                  | `{name} selected this cell.`                                               |
| `sheet.messages`                       | `Sheet messages`                                                           |
| `sheet.rowHeader`                      | `Row`                                                                      |
| `sheet.remoteChange`                   | `Another user changed {cell}. Press Escape to see the new value.`          |
| `sheet.validation.oneOf`               | `The value must be one of: {values}`                                       |
| `sheet.validation.range`               | `The value must be a number from {min} to {max}`                           |
| `sheet.validation.invalid`             | `The value is not valid`                                                   |
| `grid.totalRow`                        | `Total`                                                                    |
| `grid.collapse`                        | `Collapse`                                                                 |
| `grid.expand`                          | `Expand`                                                                   |
| `grid.details`                         | `Details`                                                                  |
| `grid.rowMoved`                        | `Moved row {from} to row {to}`                                             |
| `grid.groupLabel`                      | `{value} ({count})`                                                        |
| `grid.pasteRefused`                    | `Paste refused: some rows are not loaded.`                                 |
| `grid.rowCount.one`                    | `{count} row`                                                              |
| `grid.rowCount.other`                  | `{count} rows`                                                             |
| `grid.sortedAscending`                 | `Sorted by {column}, ascending`                                            |
| `grid.sortedDescending`                | `Sorted by {column}, descending`                                           |
| `grid.sortRemoved`                     | `Sort removed from {column}`                                               |
| `grid.loading`                         | `Loading…`                                                                 |
| `grid.noRows`                          | `No rows`                                                                  |
| `grid.resizeColumn`                    | `Resize {column}`                                                          |
| `grid.resizeRow`                       | `Resize row {row}`                                                         |
| `grid.editRow`                         | `Edit row {row}`                                                           |
| `grid.selectRow`                       | `Select row`                                                               |
| `grid.selectedHeader`                  | `Selected`                                                                 |
| `grid.rowNumberHeader`                 | `Row`                                                                      |
| `grid.messages`                        | `Grid messages`                                                            |
| `grid.status`                          | `Grid status`                                                              |
| `list.loading`                         | `Loading…`                                                                 |
| `board.dropped`                        | `Dropped {card} in {lane}, position {position} of {total}.`                |
| `board.moveFailed`                     | `Could not move {card}. It is back in {lane}.`                             |
| `board.moveCanceled`                   | `Move canceled. {card} is back in {lane}, position {position} of {total}.` |
| `board.moveCanceledRemoved`            | `Move canceled. {card} is not on the board.`                               |
| `board.pickedUp`                       | `Picked up {card}. Use the arrow keys to move it.`                         |
| `board.moved`                          | `{card}: {lane}, position {position} of {total}.`                          |
| `board.cell`                           | `{lane}, {swimlane}`                                                       |
| `timeline.items`                       | `Item`                                                                     |
| `timeline.axis`                        | `Position`                                                                 |
| `timeline.bar`                         | `{label}: {description}`                                                   |
| `timeline.span`                        | `{start} to {end}`                                                         |
