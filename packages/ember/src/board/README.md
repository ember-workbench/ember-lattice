# Board

`LatticeBoard` shows items in lanes, for example issues by status. Each lane is a virtual
`LatticeList` with `@role="listbox"`. The contract is `docs/prd/2026-12-01-m3-list-board-contract/index.html`,
section 2.

The template form (ADR 0028) declares the lanes and the card in the block:

```hbs
<LatticeBoard
  @items={{this.issues}}
  @label='Issues by status'
  @laneOf={{this.statusOf}}
  @onMove={{this.move}}
  @estimateSize={{88}}
  as |b|
>
  <b.Lane @key='todo' @label='To do' />
  <b.Lane @key='done' @label='Done'>
    <:header as |lane|>{{lane.label}} ({{lane.count}})</:header>
  </b.Lane>
  <b.Card as |issue|><IssueCard @issue={{issue}} /></b.Card>
</LatticeBoard>
```

- `<b.Lane @key @label>` declares one lane, in template order. `@label` is the lane name: the
  title, the name of the lane listbox and the text of the announcements.
- The optional `<:header>` block replaces the label and the count in the lane title. It gets
  `key`, `label` and `count`. The title element stays a heading with its ID.
- `<b.Card>` gives the content of each card and of the drag preview.
- The declarations render no element. The board renders the block before `div.lt-board`, then
  again in each lane title with a `<:header>` block and in each card (`declarations.gts`). So
  put only declarations in the block.
- A lane in an `{{#if}}` block takes its place in the template. Two lanes with one key fail.

The engine form gives `@lanes` and `@laneLabel`. The block is then the content of each card:

```hbs
<LatticeBoard
  @items={{this.issues}}
  @label='Issues by status'
  @lanes={{this.statuses}}
  @laneOf={{this.statusOf}}
  @laneLabel={{this.statusLabel}}
  @onMove={{this.move}}
  as |issue|
>
  <IssueCard @issue={{issue}} />
</LatticeBoard>
```

The board picks the form from `@lanes`: with `@lanes`, the block is a card; with no `@lanes`,
the block holds the declarations. The two forms make the same DOM.

## Arguments

| Argument         | Meaning                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------ |
| `@items`         | All the items of the board.                                                                            |
| `@label`         | Required. The accessible name of the board.                                                            |
| `@getItemId`     | The ID of an item. The default is the `id` key of the item, as text.                                   |
| `@lanes`         | The engine form: the lane keys, in order. An item with a lane key that is not here is not shown.       |
| `@laneOf`        | The lane key of an item.                                                                               |
| `@laneLabel`     | The engine form: the label of a lane. The default is the key as text.                                  |
| `@onMove`        | `(item, toLane, toIndex, fromLane, toSwimlane, fromSwimlane)`. The board calls it when a card drops.   |
| `@estimateSize`  | The card height in px before the lane measures a card.                                                 |
| `@cardLabel`     | `item => string`. The card name in the announcements. The default is the card text.                    |
| `@headingLevel`  | The heading level of the lane titles. Use one more than the heading above the board. The default is 3. |
| `@swimlanes`     | The swimlane keys, in order: a second dimension of lanes. See "Swimlanes".                             |
| `@swimlaneOf`    | The swimlane key of an item. Required with `@swimlanes`.                                               |
| `@swimlaneLabel` | The label of a swimlane. The default is the key as text.                                               |
| `@dropPlace`     | `'line'` (the default) or `'gap'`: how a pointer drag shows the drop place. See "The drop place".      |

## Swimlanes

`@swimlanes` adds a second dimension (ADR 0034). The board shows one row for each swimlane, and
in each row one cell for each lane. An item with a swimlane key that is not in `@swimlanes` is
not shown.

- A row is `.lt-board-swimlane` (`role="group"`, `data-swimlane`). Its title is a heading at
  `@headingLevel`, with the swimlane label and its card count. The lane titles in the row are
  one level lower.
- A cell is a `.lt-board-lane` with `data-lane` and `data-swimlane`. The name of its listbox is
  the locale text `board.cell`: "To do, Ann". The announcements use the same name.
- `@onMove` gets `toSwimlane` and `fromSwimlane`. With no `@swimlanes`, they are undefined.
- With no `@swimlanes`, the board renders no row element, and the DOM is the same as before.

## A move is an edit

The board does not change `@items`. It calls `@onMove`, and the app changes the data.

- `toIndex` is the index of the card in `toLane` after the move. For a move down in the same
  lane, the card first leaves its old place.
- If `@onMove` returns a promise, the card shows its new place until the promise settles.
- If the promise rejects, the card goes back to its old place, and the board announces
  "Could not move <card>. It is back in <lane>."
- If `@onMove` returns no promise, the board shows the data at once. Change the data before
  `@onMove` returns.
- A drop at the old place does not call `@onMove`.
- If `@onMove` throws, the board puts the card back and announces the failure, as for a
  reject. Then it throws the error again.

## Pointer

- Press on a card and move 4 px or more to start a drag. The board then shows
  `.lt-board-drag-preview` under the pointer.
- `.lt-board-drop-line` shows the drop place between two cards. With `@dropPlace='gap'`, the
  cards open a gap, and `.lt-board-drop-slot` shows the drop place. See "The drop place".
- Release the pointer to drop. Press Escape to cancel.
- Touch: `.lt-board-card` has an inline `touch-action: none`, so a touch pan on a card starts a
  drag. Outside the cards, a touch pan scrolls the page and the lanes.
- A lane scrolls when the pointer is near its top or bottom edge.
- The click after a drag does not select the card.

## The drop place

`@dropPlace` sets how a pointer drag shows the drop place (ADR 0036).

- `'line'` (the default): `.lt-board-drop-line` shows between two cards. The cards do not move.
- `'gap'`: the cards move to open a gap of the height of the dragged card at the drop place.
  - The board has `data-drop-place="gap"`.
  - The source card leaves the flow of its lane: its `.lt-board-card` has `data-drag-source`,
    and the theme hides it. The preview has the box of `.lt-board-card`, so the card lifts from
    its place.
  - The cards after the old place move up, and the cards at and after the gap move down. The
    board sets an inline `transform: translateY(...)` on each `.lt-board-card` that moves.
  - `.lt-board-drop-slot` is in the lane of the drop place, at the gap. The board sets its
    place and its size inline. No drop line shows. Each drop place gets a new slot element, so
    an app can animate the slot when it shows.
  - The drop place is below the center of the preview. A card gives its
    place to the dragged card when the center of the preview goes past the middle of the card.
  - The slot and the put-down point stay in the view of the lane scroller, as the drop line
    does. A virtual lane renders cards that are above and below the view. When the drop place
    is at one of those cards, the slot is at the top or the bottom edge of the view.
  - The lane of the drop place has `--lt-board-gap` with the height of the card, and the
    source lane has the negative height. The theme adds it as a margin at the end of the lane
    list, so a lane with no fixed height grows and shrinks, and a lane with a scroll can show
    the gap after its last card. Only the list of the lane itself gets the margin. The theme
    resets `--lt-board-gap` on `.lt-board-card`, so a list or a board in a card does not change.

The gap works in virtual lanes, in a lane with a scroll, with the auto-scroll at the lane edges,
in an empty lane and with `@swimlanes`. The keyboard move does not change.

## State hooks for motion

Lattice sets no transition and no animation. The board gives these hooks, with the drop line
and with the gap, and the CSS of the app gives the motion.

| Hook                   | Where                    | When                                                           |
| ---------------------- | ------------------------ | -------------------------------------------------------------- |
| `data-drag-phase`      | `.lt-board`              | `dragging` during a pointer drag, `dropping` in the put-down.  |
| `data-lifted`          | `.lt-board-drag-preview` | From the start of the drag to the pointerup.                   |
| `--lt-board-drag-tilt` | `.lt-board-drag-preview` | A number from -1 to 1: the horizontal speed of the pointer.    |
| `data-dropping`        | `.lt-board-drag-preview` | In the put-down: the preview moves to the drop place.          |
| `data-drop-target`     | `.lt-board-lane`         | The lane that holds the drop place.                            |
| `data-landed`          | `.lt-board-card`         | For 600 ms after a pointer drop and after a keyboard drop.     |
| `data-drag-source`     | `.lt-board-card`         | With the gap: the card that the pointer moves.                 |
| inline `transform`     | `.lt-board-card`         | With the gap: the move of a card that opens the gap.           |
| `--lt-board-gap`       | `.lt-board-lane`         | With the gap: the room that the lane gets or loses at its end. |

- The tilt is 10 px of pointer move between two events for the full value (1 or -1). It goes
  to 0 about 90 ms after the pointer stops.
- The put-down: on pointerup with a drop place, the board sets `data-dropping` on the preview
  and moves the preview to the slot (with the drop line: to the line). The board waits only
  when `data-dropping` adds the transition: the preview has no transition on `transform` before
  the board sets `data-dropping`, and it has one after. Then the board calls `@onMove` after
  the `transitionend` of the `transform` of the preview. A safety time of 400 ms ends a
  transition that sends no event. Escape and pointercancel cancel the put-down.
- In all other conditions the board calls `@onMove` at once, in the task of the pointerup, as
  before 1.6.0. This is so when the preview has no transition on `transform`, when
  `prefers-reduced-motion: reduce` matches, and when the preview is at the drop place. It is
  also so when the preview has a transition on `transform` in all its states, for example
  `.lt-board-drag-preview { transition: transform 80ms }` or `transition: all 150ms`. Such a
  transition is not a put-down. To get the put-down, put the transition on
  `.lt-board-drag-preview[data-dropping]`. The rule is the same with the line and with the gap.
- When a card lands again while it has `data-landed`, the board removes the attribute and adds
  it again in the next frame. A CSS animation on `[data-landed]` then plays again. The 600 ms
  start again.
- Use `data-drag-phase` to limit the transition of the cards to the time of a drag:

```css
.lt-board[data-drag-phase] .lt-board-card {
  transition: transform 240ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.lt-board-drag-preview > .my-card {
  transform: rotate(calc(var(--lt-board-drag-tilt) * 6deg)) scale(1.04);
}
.lt-board-drag-preview[data-dropping] {
  transition: transform 230ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
```

Without that limit, the cards also animate when the drop changes the data. Stop each
transition and animation of your app in `@media (prefers-reduced-motion: reduce)`.

## Keyboard

The board follows the APG advice for drag and drop.

1. Focus a card, then press Space to pick it up.
2. Press ArrowUp or ArrowDown to move the card in its lane.
3. Press ArrowRight or ArrowLeft to move the card to the next or the previous lane. In RTL, the
   two keys swap. The card goes to the place at its height in the view of the new lane.
   With swimlanes, the card stays in its swimlane. ArrowDown at the end of a cell moves the
   card to the start of the same lane in the next swimlane. ArrowUp at the start of a cell
   moves it to the end of the same lane in the previous swimlane.
4. Press Space (or Enter) to drop the card. Press Escape to cancel.

The move also cancels, and the card goes back to its old place, when:

- The focus goes to an element out of the board (for example, Tab).
- The user presses the pointer out of the board.
- The card is not in the data after a change of `@items`. The board then announces
  "Move canceled. <card> is not on the board."

After these cancels, the board does not move the focus.

The board announces each step in `.lt-board-live` (`aria-live="assertive"`). The card that is
picked up has the `data-picked-up` attribute.

## DOM for the theme

| Class                    | Meaning                                                             |
| ------------------------ | ------------------------------------------------------------------- |
| `.lt-board`              | The board. Give it `position: relative`: the preview is in it.      |
| `.lt-board-lane`         | A lane. Give it a fixed `inline-size` and `position: relative`.     |
| `.lt-board-swimlane`     | A swimlane row, with `.lt-board-swimlane-title` and its cells.      |
| `[data-swimlanes]`       | On `.lt-board` when the board has `@swimlanes`.                     |
| `.lt-board-lane-title`   | The title: the label and `.lt-board-lane-count`, or `<:header>`.    |
| `.lt-board-card`         | A wrapper around the card block, in the listbox option.             |
| `.lt-board-drop-line`    | The drop line. The board sets `inset-block-start` in the lane.      |
| `.lt-board-drop-slot`    | With the gap: the slot. The board sets its place and its size.      |
| `[data-drop-place]`      | On `.lt-board` with `@dropPlace='gap'`. The value is `gap`.         |
| `.lt-board-drag-preview` | The card under the pointer. The board sets its place and its width. |
| `.lt-board-live`         | The live region. It is visually hidden with inline styles.          |

## Limits

- The pointer drop place must be in the rendered part of a lane. Auto-scroll brings more cards
  into range.
- A touch pan that starts on a card does not scroll the lane or the page.
- A focus that goes out of the browser window does not cancel a keyboard move.
