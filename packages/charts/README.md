# @ember-lattice/charts

Sparklines and integrated charts for Lattice, through the Joinery chart add-on.

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## Sparklines

`LineSparkline`, `AreaSparkline`, `ColumnSparkline` and `BarSparkline` are full cells for
`LatticeGrid`. The cell value must be an array of numbers. The cell ignores the other items.

```ts
import { LineSparkline } from '@ember-lattice/charts'

const column = {
  id: 'trend',
  header: 'Trend',
  accessorKey: 'trend',
  meta: { lattice: { cell: LineSparkline, cellKind: 'cheap' } },
}
```

- Each sparkline is an SVG with `role="img"`. Its `aria-label` tells the minimum, the maximum and
  the last value, for example `Trend: minimum 1, maximum 9, last 5`.
- A sparkline keeps no state, so `cellKind: 'cheap'` is correct.
- A column or a bar starts at the zero line. A negative value goes down (a column) or to the
  left (a bar).
- The color is `--chart-1`.
- 1,000 line sparklines of 20 points render in about 70 ms (Chrome, Apple M4).

`Sparkline` is the base component. It takes `@value` and `@type`.

## LatticeChart

`LatticeChart` draws rows with `@ember-joinery/chart`: plain rows (`@data`) or the rows of a
table (`@table`). Declare the chart in its block: `<c.Category>` gives the column of the x-axis
labels, and each `<c.Series>` gives one series. The declarations render no element.

```gts
import { LatticeChart } from '@ember-lattice/charts'

<template>
  <LatticeChart @data={{months}} @type='bar' @label='Sales by month' as |c|>
    <c.Category @column='month' @label='Month' />
    <c.Series @column='sales' @label='Sales' @color='var(--chart-3)' />
    <c.Series @column='cost' @label='Cost' />
  </LatticeChart>
</template>
```

| Declaration            | Effect                                                                 |
| ---------------------- | ---------------------------------------------------------------------- |
| `<c.Category @column>` | The column of the x-axis labels. Default: the first other visible one. |
| `<c.Category @label>`  | The category name. Default: the column header.                         |
| `<c.Series @column>`   | One series, in template order: the ID of a number column.              |
| `<c.Series @label>`    | The series name. Default: the column header.                           |
| `<c.Series @color>`    | The series color, a CSS color. Default: `var(--chart-<n>)`.            |

| Argument    | Effect                                                                  |
| ----------- | ----------------------------------------------------------------------- |
| `@data`     | The rows. Each column reads the key of its ID.                          |
| `@table`    | A table, in place of `@data`. The chart follows its current rows.       |
| `@type`     | `line`, `area` or `bar`.                                                |
| `@label`    | The caption and the SVG title. It is necessary for accessibility.       |
| `@rowIds`   | A selected range: only these rows, in table order.                      |
| `@columns`  | The engine form: the ids of the series columns, in place of `c.Series`. |
| `@category` | The engine form: the x-axis column, in place of `c.Category`.           |

The engine form gives `@columns` (and `@category`) in place of the declarations. The column
header names each series, and the place of the series gives its color. Do not mix the two forms
in one chart.
