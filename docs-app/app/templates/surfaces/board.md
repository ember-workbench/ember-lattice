# Board

`LatticeBoard` shows items in lanes, for example orders by status. Each lane is a virtual
`LatticeList` with the `listbox` role. Use it for kanban boards.

Declare the lanes in the block of the board. Each `<b.Lane>` is one lane, in template order.
`<b.Card>` gives the content of each card. The declarations render no element.

The lane titles are headings at level 3. Set `@headingLevel` to one more than the heading above
the board. This example is under the page `h1`, so it sets `@headingLevel` to 2.

<Example @name="surfaces-board" @title="Orders by status" @fullWidth={{true}} />

Drag a card to a different lane. Or focus a card. Press Space to pick it up. Press an arrow key
to move it. Press Space to drop it.

## Lanes and cards

| Declaration             | Meaning                                                           |
| ----------------------- | ----------------------------------------------------------------- |
| `<b.Lane @key @label>`  | One lane. `@key` is the value that `@laneOf` gives for its items. |
| `<:header as \|lane\|>` | Optional, in a `<b.Lane>`. It replaces the label and the count.   |
| `<b.Card as \|item\|>`  | The content of each card. The drag preview shows it too.          |

- `@label` of a lane is the lane name. The title, the name of the lane listbox and the
  announcements use it.
- The `<:header>` block gets `lane.key`, `lane.label` and `lane.count`, the number of cards in
  the lane. The title stays a heading, and it still names the lane.
- A lane in an `{{#if}}` block shows in its place in the template.
- Two lanes with the same `@key` are an error.
- Put only declarations in the block. The board renders the block again in each card, and in
  each lane title with a `<:header>` block.

## A move is an edit

The board does not change `@items`. It calls `@onMove(item, toLane, toIndex, fromLane)`, and
the app changes the data.

- If `@onMove` returns a promise, the card shows its new place until the promise settles.
- If the promise rejects, the card goes back to its old place. The board announces "Could not
  move" and the card name.
- A drop at the old place does not call `@onMove`.

With a data source from `@ember-lattice/data`, a move is a `mutate` call with an `update` op.

## Arguments

| Argument         | Meaning                                                               |
| ---------------- | --------------------------------------------------------------------- |
| `@items`         | All the items of the board.                                           |
| `@label`         | Required. The accessible name of the board.                           |
| `@getItemId`     | The ID of an item. The default is the `id` key of the item, as text.  |
| `@laneOf`        | The lane key of an item.                                              |
| `@onMove`        | `(item, toLane, toIndex, fromLane, toSwimlane, fromSwimlane)`.        |
| `@estimateSize`  | The card height in px before the lane measures a card.                |
| `@cardLabel`     | `item => string`. The card name in the announcements.                 |
| `@headingLevel`  | The heading level of the lane titles. The default is 3.               |
| `@localeText`    | Locale text for the announcements (`board.*`). See Locale.            |
| `@lanes`         | The engine form: the lane keys, in order. See "The engine form".      |
| `@laneLabel`     | The engine form: the label of a lane. The default is the key as text. |
| `@swimlanes`     | The swimlane keys, in order. See "Swimlanes".                         |
| `@swimlaneOf`    | The swimlane key of an item. Required with `@swimlanes`.              |
| `@swimlaneLabel` | The label of a swimlane. The default is the key as text.              |
| `@dropPlace`     | `'line'` (the default) or `'gap'`. See "The drop place and motion".   |

## Keyboard

| Key                   | Action                                                     |
| --------------------- | ---------------------------------------------------------- |
| Space                 | Pick up the focused card, or drop the card.                |
| ArrowUp, ArrowDown    | Move the card in its lane.                                 |
| ArrowRight, ArrowLeft | Move the card to the next or the previous lane. RTL swaps. |
| Enter                 | Drop the card.                                             |
| Escape                | Cancel the move.                                           |

With swimlanes, ArrowDown at the end of a cell moves the card to the next swimlane. ArrowUp at
the start of a cell moves it to the previous swimlane.

The board announces each step in a live region.

## Styles

`lattice.css` styles the board: the lanes, the titles, the drop line, the slot of the gap and
the drag preview. It has no motion. Two
tokens set the size of a lane:

| Token                         | Default |
| ----------------------------- | ------- |
| `--lt-board-lane-inline-size` | `18rem` |
| `--lt-board-list-block-size`  | `24rem` |

Each lane has a fixed list height, so a lane virtualizes also in a parent with no height. Your
app styles the content of each card.

## The drop place and motion

A pointer drag shows the drop place as a line between two cards. With `@dropPlace='gap'`, the
source card leaves its lane, and the other cards move to open a gap of the height of the dragged
card. A slot (`.lt-board-drop-slot`) is in the gap, and no line shows. The default does not
change: a board with no `@dropPlace` shows the line.

<Example @name="surfaces-board-gap" @title="A gap at the drop place" @fullWidth={{true}} />

Lattice sets no transition and no animation. The board gives state hooks, and the CSS of your
app gives the motion. The hooks are there with the line and with the gap.

| Hook                   | Where                    | When                                                       |
| ---------------------- | ------------------------ | ---------------------------------------------------------- |
| `data-drag-phase`      | `.lt-board`              | `dragging` during a drag, `dropping` in the put-down.      |
| `data-lifted`          | `.lt-board-drag-preview` | From the start of the drag to the pointerup.               |
| `--lt-board-drag-tilt` | `.lt-board-drag-preview` | From -1 to 1: the horizontal speed of the pointer.         |
| `data-dropping`        | `.lt-board-drag-preview` | In the put-down: the preview moves to the drop place.      |
| `data-drop-target`     | `.lt-board-lane`         | The lane that holds the drop place.                        |
| `data-landed`          | `.lt-board-card`         | For 600 ms after a pointer drop and after a keyboard drop. |
| `data-drag-source`     | `.lt-board-card`         | With the gap: the card that the pointer moves.             |
| inline `transform`     | `.lt-board-card`         | With the gap: the move of a card that opens the gap.       |
| `--lt-board-gap`       | `.lt-board-lane`         | With the gap: the room that the lane gets or loses.        |

- The tilt goes to 0 about 90 ms after the pointer stops.
- The put-down: on pointerup, the board sets `data-dropping` and moves the preview to the drop
  place. The board waits only when `data-dropping` adds the transition: the preview has no
  transition on `transform` before the board sets `data-dropping`, and it has one after. Then
  the board calls `@onMove` after the `transitionend` of the preview. A safety time of 400 ms
  ends a transition that sends no event. Escape cancels the put-down.
- In all other conditions the board calls `@onMove` at once, in the task of the pointerup. This
  is so with no transition on the preview and with `prefers-reduced-motion: reduce`. It is also
  so when the preview has a transition on `transform` in all its states, for example
  `.lt-board-drag-preview { transition: all 150ms }`. Put the transition of the put-down on
  `.lt-board-drag-preview[data-dropping]`.
- When a card lands again while it has `data-landed`, the board removes the attribute and adds
  it again in the next frame, so a CSS animation plays again.
- With the gap, the slot stays in the view of the lane scroller. Only the list of the lane gets
  the room of the gap: a list or a board in a card does not change.
- Limit the transition of the cards to the time of a drag with `data-drag-phase`. If you do
  not, the cards also animate when the drop changes the data.

These are the styles of the example:

```css
.lt-board[data-drag-phase] .lt-board-card {
  transition: transform 240ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.lt-board-drag-preview > .demo-card {
  transform: rotate(calc(var(--lt-board-drag-tilt) * 6deg)) scale(1.04);
  transition: transform 200ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.lt-board-drag-preview[data-dropping] {
  transition: transform 230ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.lt-board-drag-preview[data-dropping] > .demo-card {
  transform: none;
}
.lt-board-card[data-landed] > .demo-card {
  animation: land 550ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
@media (prefers-reduced-motion: reduce) {
  .lt-board-card,
  .lt-board-drag-preview,
  .demo-card {
    transition: none;
    animation: none;
  }
}
```

`BoardHarness` reads the hooks. This is a part of the guide's test of the example
(`docs-app/tests/examples/surfaces-board-gap-test.gts`):

```ts
const board = BoardHarness.named(ember(), 'Orders, with a gap')
await board.dropPlace().should.equal('gap')
await board.startDrag('1')
await board.dragSource().should.equal('1')
await board.moveDrag('packed', 0)
await board.dropTarget().should.equal('packed')
await board.dropSlot().should.eql({ lane: 'packed', swimlane: undefined, index: 0 })
await board.endDrag()
await settled()
await board.landedCard().should.equal('1')
```

## The engine form

Give `@lanes` and `@laneLabel` in place of the declarations. The block is then the content of
each card. Use this form when the lanes come from data. The DOM and the keys are the same in the
two forms.

<Example @name="surfaces-board-engine" @title="Lanes from @lanes" @fullWidth={{true}} />

## Swimlanes

`@swimlanes` adds a second dimension of lanes. The board shows one row for each swimlane. Each
row has one cell for each lane. Give `@swimlaneOf`, the swimlane key of an item, and
`@swimlaneLabel` if the key is not the label. Swimlanes work in the two forms.

This example has one swimlane for each region. Under the `##` heading of this section,
`@headingLevel` is 3: the region titles are at level 3, and the lane titles at level 4.

<Example @name="surfaces-board-swimlanes" @title="Orders by status and region" @fullWidth={{true}} />

- A row is a group. Its title is a heading with the swimlane label and its card count.
- The name of each cell listbox is the lane label and the swimlane label, for example
  "New, South". The announcements use the same name. The locale key is `board.cell`.
- A drag drops a card in any cell. With the keyboard, ArrowDown at the end of a cell goes to
  the same lane in the next swimlane.
- `@onMove` gets `toSwimlane` and `fromSwimlane` after `fromLane`. Change the two keys of the
  item, its lane and its swimlane.
- The theme token `--lt-board-swimlane-list-block-size` sets the list height of a cell. The
  default is `14rem`.

`BoardHarness` reads the rows with `swimlanes()` and `swimlaneTitle(key)`. `cardsIn`, `lane`,
`laneTitle` and `drag` take a swimlane key:

```ts
const board = BoardHarness.named(ember(), 'Orders by status and region')
assert.deepEqual(await board.swimlanes(), ['North', 'South', 'East', 'West'])
await board.drag('5', 'shipped', 0, 'East')
assert.deepEqual(await board.cardsIn('shipped', 'East'), ['5', '3'])
```

## Testing

`@ember-lattice/test-support` has `BoardHarness`. It moves a card with the keyboard or with the
pointer. It also reads the lanes. It works with the two forms. Read
[Installation](/start/installation.md) to set up the harnesses. This is a part of the guide's
test of the first example (`docs-app/tests/examples/surfaces-board-test.gts`):

```ts
import { ember } from '@harnessed-ts/ember'
import { BoardHarness } from '@ember-lattice/test-support'

const board = BoardHarness.named(ember(), 'Orders by status')
await board.lanes().should.eql(['new', 'packed', 'shipped'])
await board.laneTitle('shipped').should.equal('Shipped 4 orders')
await board.keyboardMove('1', [' '])
await board.keyboardMove('1', ['ArrowRight', ' '])
await board.cardsIn('packed').should.include('1')
```
