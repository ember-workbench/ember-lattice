# @ember-lattice/theme

The styles for the Lattice grid, list, board, editing, UI components and charts. They use the Joinery tokens, so all Joinery themes and the
dark mode of Joinery work with no more configuration. Part of
[Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## Load the CSS

Load the Joinery tokens and a Joinery theme first. Then load `lattice.css`:

```css
@import '@ember-joinery/ember/tokens.css';
@import '@ember-joinery/ember/themes/zinc.css';
@import '@ember-joinery/ember/joinery.css';
@import '@ember-lattice/theme/lattice.css';
```

- All rules are in the `lattice` cascade layer. The file declares the layer order
  `joinery, lattice`, so the Lattice rules come after the Joinery rules.
- All selectors are in `:where()`, so they have zero specificity. One class in your own CSS
  overrides a Lattice rule.
- The styles use logical properties (`inline`, `block`). `dir="rtl"` on the grid, on the list
  or on a parent element needs no more CSS.

## Tokens

Set a token on `.lt-grid`, on `.lt-list-root` or on `.lt-board`, to change it. One rule defines
the tokens on `.lt-grid-root`, `.lt-grid`, `.lt-list-root`, `.lt-board` and `.lt-chart`.

- The editor is in `.lt-overlay`, outside `.lt-grid`. It gets the tokens of `.lt-grid-root`.
- A list in a board lane does not define the tokens again. A token on `.lt-board` gets to the
  lanes.

| Token                      | Default                                               |
| -------------------------- | ----------------------------------------------------- |
| `--lt-row-height`          | `32px` (the density presets change it)                |
| `--lt-header-height`       | `var(--lt-row-height)`                                |
| `--lt-cell-padding-inline` | `0.5rem`                                              |
| `--lt-font-size`           | `0.875rem`                                            |
| `--lt-bg`                  | `var(--background)`                                   |
| `--lt-fg`                  | `var(--foreground)`                                   |
| `--lt-header-bg`           | `var(--muted)`                                        |
| `--lt-header-fg`           | `--muted-foreground` with 30% `--foreground`          |
| `--lt-border-color`        | `var(--border)`                                       |
| `--lt-row-hover-bg`        | `--muted` with 40% `--background`                     |
| `--lt-row-selected-bg`     | `--primary` with 80% `--background`                   |
| `--lt-zebra-bg`            | `--muted` with 50% `--background`                     |
| `--lt-focus-ring`          | `--ring` with 35% `--foreground`                      |
| `--lt-pinned-shadow`       | a 1px border line and an 8px shadow on the inner edge |
| `--lt-range-bg`            | `--primary` at 12% (over the row background)          |
| `--lt-range-border`        | `var(--primary)`                                      |
| `--lt-resize-handle`       | `var(--primary)`                                      |
| `--lt-skeleton-bg`         | `--muted` with 10% `--foreground`                     |
| `--lt-failed-fg`           | `--destructive` with 25% `--foreground`               |
| `--lt-indent`              | `1rem` (the indent for each treegrid level)           |
| `--lt-dirty-mark`          | `var(--lt-range-border)`                              |
| `--lt-fill-handle`         | `var(--lt-range-border)`                              |
| `--lt-find-match-bg`       | `--primary` at 18%                                    |
| `--lt-chart-1` to `-5`     | `--chart-1` to `--chart-5` with 50% `--foreground`    |

All mixes use `color-mix(in oklch, …)`.

- `--lt-header-fg` is not `--muted-foreground`. That color on `--muted` gives less than 4.5:1 (4.39:1 in zinc) in the
  light Joinery themes. The mix gives 4.5:1 or more.
- `--lt-focus-ring` is not `--ring`. That color on `--background` gives approximately 2.6:1.
  The mix gives 3:1 or more.
- `--lt-failed-fg` is not `--destructive`. The mix gives 4.5:1 or more on the row (7.6:1 in
  light zinc, 9.0:1 in dark zinc).
- `--lt-chart-N` is not `--chart-N`. In zinc, `--chart-1` on white is less than 2:1. The mix
  gives 3:1 or more for all five colors, in light and in dark, also on a selected row.

The grid root rule is `:where(.lt-grid-root)`. It has `position: relative` and
`block-size: 100%`. The root needs a parent with a height. The `.lt-grid` inside it is a flex
column with `block-size: 100%`, and the scroller fills it.

The grid component sets the row position in pixels. Make sure that `--lt-row-height` and the
`@rowHeight` argument of the grid have the same value.

## Presets

Set the presets as data attributes on `.lt-grid`:

| Attribute                | Values                             | Result                                          |
| ------------------------ | ---------------------------------- | ----------------------------------------------- |
| `data-lt-density`        | `compact`, `normal`, `comfortable` | Rows of 28px, 32px or 40px.                     |
| `data-lt-borders`        | `none`, `rows`, `cells`            | No lines, lines between rows, or a full grid.   |
| `data-lt-zebra`          | (no value)                         | A background on every second row.               |
| `data-lt-preset="sheet"` | `sheet`                            | A1-style grid lines and numbers of equal width. |

The default is `normal` density and `rows` borders.

## Server rows

The grid DOM for server row models is in `docs/prd/2026-12-01-m2-grid-contract/index.html` section 7.

- A skeleton cell (`.lt-cell[data-loading]`, with no content) shows a bar in
  `--lt-skeleton-bg` with a slow shimmer. With `prefers-reduced-motion: reduce`, the bar does
  not move.
- A failed row (`.lt-row[data-failed]`) has text in `--lt-failed-fg`, a still bar in each cell
  and a 3px line on the inline start of the first cell.

## Treegrid

- `button.lt-group-toggle` shows a chevron. The chevron points to the inline end when the row
  has `aria-expanded="false"`, and down when it has `aria-expanded="true"`. The chevron is two
  borders in `currentColor`, so it shows in forced colors.
- The first cell (`aria-colindex="1"`) of a row with `aria-level` gets one `--lt-indent` of
  padding on the inline start for each level after level 1. The rules go to level 6.
- `span.lt-group-label` is semibold, and it shows an ellipsis when it is too long.

## List

The list DOM is in `docs/prd/2026-12-01-m3-list-board-contract/index.html` section 1. The theme styles the frame and
the item states. Your app styles the content of each item.

- `.lt-list-root`, `.lt-list` and `.lt-list-scroller` fill the container. Give the container a
  height, or the list cannot virtualize.
- `.lt-list-item` is absolute and as wide as the list. With lanes, the component sets the width
  and the inline start of each item.
- `data-lt-layout="rows"` puts a line under each item. `data-lt-layout="cards"` puts a 0.25rem
  gap around each card.
- A listbox option shows a background on hover. A selected item (`aria-selected="true"`) uses
  `--lt-row-selected-bg`. The focused item shows a ring in `--lt-focus-ring`, inside the item.
- `.lt-list-loading[data-edge="start"]` and `[data-edge="end"]` are on that edge of the root,
  over the list.

## Editing

The editing DOM is in `docs/prd/2026-12-01-m2-grid-contract/index.html` section 8.

- A cell in a range (`.lt-cell[aria-selected="true"]`) shows `--lt-range-bg` over the row
  background. Pinned cells stay opaque. With no range, the active cell is a range of one cell.
- A drag does not select page text. A grid with cell ranges has `aria-selected` on each body
  cell, and these cells have `user-select: none`. Thus a drag selects cells. Each header cell
  has `user-select: none` too, in all grids: a click sorts, and a drag moves the column. An
  input, a textarea or an editable element in these cells keeps its text selection. The editor
  is in the overlay, so its text stays selectable. In a grid with no cell ranges, a drag on the
  body cells selects text, as before.
- The range has no border yet. The Grid does not tell which edges of a range a cell is on. When
  it sets them, the theme can add `--lt-range-border` lines on those edges.
- `.lt-fill-handle` is an 8px square on the block-end, inline-end corner of its cell, with a
  crosshair cursor. It is inside the cell border, because the cell clips its content.
- A dirty cell (`.lt-cell[data-dirty]`) shows a 7px triangle in its block-start, inline-start
  corner. The mark is a shape, not only a color.
- `.lt-editor` covers its cell. The Grid sets its place, its width and its `min-height`. The
  control fills the editor, with no border of its own. The editor shows a 2px ring in
  `--lt-focus-ring` while it has the focus. `.lt-editor-error` shows under the control.
- Non-pinned cells get `position: relative`, for the fill handle and the dirty mark.
- The editor control is the Formwright control (`.fw-control`). The Formwright `theme.css` is
  not in a cascade layer, so its rules win over the editor rules. Do not load it with the grid,
  or load it in a layer before `lattice`.

## Find matches

The find bar of `@ember-lattice/ui` puts `data-find-match` on the cells. A match
(`match` or `current`) shows `--lt-find-match-bg`. The current match also shows a 2px ring,
so it is not only a color.

## Board

The board DOM is in `docs/prd/2026-12-01-m3-list-board-contract/index.html` sections 2 and 6.

- `.lt-board` is a row of lanes, from the inline start. Each lane has the width
  `--lt-board-lane-inline-size` (default `18rem`). A fixed width keeps the measured card
  heights when the count text changes.
- The list in each lane has the height `--lt-board-list-block-size` (default `24rem`). A fixed
  height lets each lane virtualize, also in a container with no height.
- `.lt-board-lane-title` shows the label and `.lt-board-lane-count` on one line.
- `.lt-board-card` has `user-select: none` and a grab cursor.
- `.lt-board-drop-line` is a 2px line in `--lt-focus-ring`. The board sets its block position.
- `.lt-board-drag-preview` is opaque, with a shadow.
- A picked-up card (`[data-picked-up]`) shows a dashed ring, in place of the focus ring.

## UI components

The theme gives the Lattice layout of the `@ember-lattice/ui` components. Joinery styles its
own components (tabs, radio group, checkbox, menu, popover).

- The native fields and buttons get a Joinery look: a `--input` border, `--radius` corners and
  a 2px focus ring with 3:1 contrast.
- `.lt-toolbar`: the search grows, and the density and the export come after it.
- `.lt-status-bar`: the counts are on the inline end, with numbers of equal width.
- `.lt-side-bar`: the vertical tabs are on the inline start, and the panel is next to them.
  With a side bar, `.lt-grid` takes the space that `.lt-side-bar-region` leaves.
- `.lt-columns-tree`: each `aria-level` after level 1 adds one `--lt-indent`.
- `.lt-set-filter`: the values list has a height of 12rem, so it virtualizes.
- `.lt-af-group`: each group has a 3px line on its inline start, so the nesting shows.
- `.lt-header-slot` (for example the column menu) is on the inline end of the header cell.

## Charts

- `.lt-chart-caption` is semibold.
- The sparkline sets `color: var(--chart-1, currentColor)` as an inline style. The theme sets
  `--chart-1` to `--lt-chart-1` on `.lt-sparkline`, so a sparkline in a grid has 3:1 or more on
  its cell, also on a selected row. Outside a grid, the sparkline uses `currentColor`.
- The series of `LatticeChart` use `--chart-1` to `--chart-5` directly. The theme does not
  change them yet.

## Light, dark and forced colors

- Dark mode: add the Joinery `dark` class to a parent element, for example `<html>`. Joinery
  does not use `prefers-color-scheme`, so the grid does not use it either.
- Joinery sets no `color-scheme`. In dark mode, the theme sets `color-scheme: dark` on the grid
  root, the grid, the list, the board and the UI roots, so native controls are dark too.
- Forced colors (for example, Windows high contrast): the focus ring, the selected row, the
  selected list item, the borders, the pinned edge, the resize handle, the skeleton bar, the
  group chevron, the range, the fill handle, the dirty mark, the find matches, the editor ring,
  the drop line, the picked-up card and the drag preview use system colors.
- The text contrast is 4.5:1 or more in all presets, in light and in dark.

## Performance

Joinery and Formwright CSS can slow the layout of the grid. In the test app, the CSS of
Joinery and Formwright (about 1,400 rules, 36 of them with `:has()`) made each layout about 6
times slower than the Lattice CSS alone. The test was 250 viewport jumps on a loaded machine.
The layout took 1535 to 1765 ms with all the CSS, and 200 to 275 ms with only the Lattice
rules. This came from the Grid fix pass. An app that loads Joinery must measure this.

## Tests

The tests open the files in `fixtures/` (grid, list, editing, board and ui) in Chromium. Each
fixture has an axe color-contrast test in light and dark, LTR and RTL. The tests build the
package first:

```sh
pnpm --filter @ember-lattice/theme build
node --test packages/theme/tests-browser/*.test.mjs
```

The tests write screenshots to `tests-browser/out/`.

## Remove the stand-in styles in test-app

The theme now has the rules of these stand-in files. Before you delete them, make sure that the
tests load the Joinery tokens, a Joinery theme, `joinery.css` and `lattice.css`.
`test-app/app/app.ts` imports all four now.

- `test-app/app/board/board-styles.gts`: delete all of it. The stand-in has lanes of 200px and
  lists of 300px. To keep the same geometry in the tests, set
  `--lt-board-lane-inline-size: 200px` and `--lt-board-list-block-size: 300px` on `.lt-board`.
- `test-app/app/ui/ui-styles.gts`: delete all of it. The `.lt-columns-item[aria-level="2"]`
  indent and the text colors are in the theme.
- `test-app/app/list/list-styles.gts`: the list rules are in the theme (from the last round).
