# List

`LatticeList` shows a virtual list of items with measured heights. The contract is
`docs/prd/2026-12-01-m3-list-board-contract/index.html`, section 1.

```hbs
<LatticeList
  @items={{this.messages}}
  @label='Messages'
  @getItemId={{this.idOf}}
  @estimateSize={{64}}
  as |message index|
>
  <MessageCard @message={{message}} />
</LatticeList>
```

## Arguments

| Argument             | Meaning                                                                                             |
| -------------------- | --------------------------------------------------------------------------------------------------- |
| `@items`             | The items. Give this or `@table`.                                                                   |
| `@table`             | A Lattice table. The list shows the rows of its row model.                                          |
| `@label`             | Required. The accessible name.                                                                      |
| `@role`              | `list` (default), `feed` or `listbox`.                                                              |
| `@getItemId`         | Required with `@items`. For table rows, the default is `row.id`.                                    |
| `@estimateSize`      | The height in px before the list measures an item: a number, or `(item, index) => px`. Default: 48. |
| `@overscan`          | The number of items outside the view on each side. Default: 4.                                      |
| `@lanes`             | More than 1: masonry. Each item goes to the shortest lane.                                          |
| `@layout`            | `rows` (default) or `cards`. `cards` gets the lanes from the width.                                 |
| `@minCardWidth`      | The smallest card width in px for `cards`. Default: 240.                                            |
| `@anchor`            | `start` (default) or `end`. `end` starts at the bottom and stays there (chat).                      |
| `@onLoadMore`        | Called when the end comes into range. The list calls it one time at a time.                         |
| `@onLoadPrevious`    | Called when the start comes into range. The list calls it one time at a time.                       |
| `@selection`         | Listbox only. A `Set` of the selected IDs. The list does not keep the selection.                    |
| `@onSelectionChange` | Listbox only. The list calls it with the new `Set`.                                                 |
| `@multiselect`       | Listbox only. More than one item can be selected.                                                   |
| `@handle`            | A `ListHandle` from `LatticeList.handle()`. A program scrolls the list with it.                     |
| `@onUserScroll`      | Called with `{ scrolling, firstId, firstIndex }` when a scroll of the user starts and ends.         |

## Rules for item authors

- The list measures each item with a `ResizeObserver`. An item can change its height at any
  time.
- Each item is keyed by its ID. An item keeps its element and its component state while it is
  in range. When it goes out of range, its component is destroyed. Keep state that must stay
  outside the item.
- The block gets the same item while the item, its index and its place do not change. So a
  scroll does not render the items again that stay in range.
- The item with the focus stays rendered when it goes out of range. For a listbox, the tab
  stop stays rendered.
- In a `list`, the items hold their own focusable content. The scroll element has no
  `tabindex`.
- In a `feed`, mark the title of an article with `data-lt-item-title`. The list then labels the
  article with that title (`aria-labelledby`).

## Scrolls (ADR 0030)

- `handle.scrollToItem(id, { align, behavior })` scrolls the item into the view. `align` is
  `start` (default), `center`, `end` or `auto`. It returns false for an ID that the list does
  not have. A call before the list renders waits for the list.
- The list corrects the target while it measures the items on the way. `settled()` waits until
  the item is in its place.
- A scroll of the user (wheel, touch, keys, scroll bar) always wins. It stops a handle scroll
  that has not landed.
- `handle.isUserScrolling` is true while the user scrolls. Do not start a scroll of your own
  (for example, to follow a selection) while it is true.
- The size corrections of the list and the scrolls of a handle are not scrolls of the user.
- `scrollToItem` does not move the focus.

## Keyboard

- `listbox`: ArrowUp, ArrowDown, Home and End move the focus. Space selects. Shift+ArrowUp and
  Shift+ArrowDown extend the selection in a multi-select listbox. Ctrl+A selects all. Type
  the start of an item's text to move to that item.
- `feed`: PageDown and PageUp move the focus to the next or the previous article.
- `list`: no keyboard model of its own.

## Loading

When a load function is in progress, the list sets `aria-busy="true"` and shows
`div.lt-list-loading` (`role=status`) at that edge. The loading row is outside the role
element, in `div.lt-list-root`. A load function that adds no items is not called again until
the range changes.

## Limits

- Typeahead searches only the rendered options.
- The list does not use scaled scroll (ADR 0003). Keep the total height below 10M px.
- The feed keys Ctrl+Home and Ctrl+End (move out of the feed) are not done.
