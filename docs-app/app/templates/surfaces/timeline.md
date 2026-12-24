# Timeline

`LatticeTimeline` shows bars on a number axis: one row for each item, with a bar from its start
to its end. Use it for a plan on an axis of points, or any axis of numbers. The app gives the
start and the end of each bar. The timeline does not place the bars.

<Example @name="surfaces-timeline" @title="A release plan on an axis of points" @fullWidth={{true}} />

## Arguments

| Argument       | Meaning                                                                            |
| -------------- | ---------------------------------------------------------------------------------- |
| `@items`       | The items. Each one is a `TimelineItem`.                                           |
| `@label`       | Required. The accessible name of the grid.                                         |
| `@scale`       | The px for one unit of the axis. Default: 24.                                      |
| `@step`        | The step of the ticks. Default: 1, 2 or 5 times a power of 10, 64 px or more.      |
| `@min`         | The first value of the axis. Default: 0, or a lower start.                         |
| `@max`         | The last value of the axis. Default: the highest end, range end, band end or mark. |
| `@rowHeight`   | The height of a row in px. Default: 32.                                            |
| `@headerWidth` | The width of the column of row titles in px. Default: 280.                         |
| `@itemHeader`  | The name of the column of row titles. Default: `Item`.                             |
| `@axisLabel`   | The name of the axis. It shows above the row titles. Default: `Position`.          |
| `@band`        | The band of the foot row: a span with marks, for example where a plan ends.        |
| `@selectedId`  | The ID of the selected item. Its bar gets `aria-selected="true"`.                  |
| `@onSelect`    | Called with the item when the user clicks a bar, or presses Enter or Space.        |
| `@overscan`    | The number of rows outside the view on each side. Default: 6.                      |
| `@localeText`  | Locale text for this timeline, such as `timeline.bar`. See Locale.                 |

The block gives the title of each row. With no block, the row title is the label of the item.

## Items

| Field         | Meaning                                                                             |
| ------------- | ----------------------------------------------------------------------------------- |
| `id`          | Required. The ID of the item.                                                       |
| `start`       | Required. The start of the bar on the axis.                                         |
| `end`         | Required. The end of the bar on the axis.                                           |
| `group`       | The group. The rows of one group are together, under a group row.                   |
| `label`       | The text on the bar. Default: the ID.                                               |
| `description` | The accessible text after the label. Default: the start and the end.                |
| `range`       | `{ from, to }`: a range line under the bar, for example the minimum to the maximum. |
| `after`       | The IDs of the items that this item waits on. A link goes from the end of each one. |
| `tone`        | A name for the style of the bar: `data-tone` on the bar. The app styles it.         |
| `critical`    | True for a bar on the critical path. The bar gets a thick border.                   |

A group comes in the place of its first item. An item with no group comes before the groups.

The accessible name of a bar is its label, then its description: `WI-4: 2 to 7`. So the name
always has the text that shows on the bar (WCAG 2.5.3). Give `description` for a longer text,
for example the title and the state of the item.

## Keys

The grid has one tab stop: a bar. ArrowDown and ArrowUp move to the next and the previous bar,
and skip the group rows. PageDown and PageUp move ten bars. Home and End move to the first and
the last bar. Enter and Space call `@onSelect`. The bar with the focus stays rendered when you
scroll away from it.

## Virtual rows

The rows are virtual: the timeline renders only the rows near the view. The ticks of the axis are
virtual too, on the horizontal virtualizer. A plan of 1,000 bars renders about 20 rows. The
links come from the place of each row, so a link to a row that does not render still shows.

## Style

The theme styles the frame, the bars, the links, the range lines and the band. The app styles
the tones. Set these variables on `.lt-timeline-root` or on a bar:

| Variable                    | Meaning                                     |
| --------------------------- | ------------------------------------------- |
| `--lt-timeline-bar-bg`      | The background of a bar.                    |
| `--lt-timeline-bar-border`  | The border of a bar.                        |
| `--lt-timeline-critical`    | The border of a bar on the critical path.   |
| `--lt-timeline-link`        | The color of the links and the range lines. |
| `--lt-timeline-band-bg`     | The background of the band.                 |
| `--lt-timeline-band-border` | The border of the band.                     |

## Test with the harness

`TimelineHarness` of `@ember-lattice/test-support` reads the bars, the groups, the links and the
band. It moves the focus with the keys, and selects a bar. Find a timeline with
`TimelineHarness.named(ember(), label)`.
