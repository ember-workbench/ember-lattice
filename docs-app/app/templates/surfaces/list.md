# List

`LatticeList` shows a virtual list of items with measured heights. Use it for lists, feeds,
card grids and chats. The list measures each item with a `ResizeObserver`, so an item can change
its height at any time.

<Example @name="surfaces-list" @title="200 orders as cards" @fullWidth={{true}} />

## Arguments

| Argument             | Meaning                                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------------- |
| `@items`             | The items. Give this or `@table`.                                                                    |
| `@table`             | A Lattice table. The list shows the rows of its row model.                                           |
| `@label`             | Required. The accessible name.                                                                       |
| `@role`              | `list` (default), `feed` or `listbox`.                                                               |
| `@getItemId`         | Required with `@items`. For table rows, the default is `row.id`.                                     |
| `@estimateSize`      | The height in px before the list measures an item, or a function `(item, index) => px`. Default: 48. |
| `@lanes`             | More than 1: masonry. Each item goes to the shortest lane.                                           |
| `@layout`            | `rows` (default) or `cards`. `cards` gets the lanes from the width.                                  |
| `@minCardWidth`      | The smallest card width in px for `cards`. Default: 240.                                             |
| `@anchor`            | `start` (default) or `end`. `end` starts at the bottom and stays there.                              |
| `@onLoadMore`        | Called when the end comes into range.                                                                |
| `@onLoadPrevious`    | Called when the start comes into range.                                                              |
| `@selection`         | Listbox only. A `Set` of the selected IDs.                                                           |
| `@onSelectionChange` | Listbox only. Called with the new `Set`.                                                             |
| `@localeText`        | Locale text for this list, such as `list.loading`. See Locale.                                       |
| `@handle`            | A handle from `LatticeList.handle()`. Scroll to an item with it.                                     |
| `@onUserScroll`      | Called when a scroll of the user starts and when it ends.                                            |

## Roles

- `list`: each item holds its own focusable content, for example a link. The list has no
  keyboard model of its own.
- `feed`: PageDown and PageUp move the focus to the next or the previous article. Mark the
  title of each article with `data-lt-item-title`.
- `listbox`: ArrowUp, ArrowDown, Home and End move the focus. Space selects. Type the start of
  an item's text to go to that item.

## Load in two directions

Give `@onLoadMore` and `@onLoadPrevious` for a feed or a chat. While a load function runs, the
list sets `aria-busy="true"` and shows a status row at that edge. When the list adds items at the
start, a scroll anchor keeps the visible items at the same place.

## Scroll to an item

Make a handle with `LatticeList.handle()` and give it to `@handle`. Then call
`handle.scrollToItem(id, { align })` to show an item. `align` is `start` (default), `center`,
`end` or `auto`. The call returns `false` when the list does not have the item. A call before the
list renders waits for the list.

The list does not know the size of an item until the item renders. Give `@estimateSize` a
function, so that each kind of item gets a good estimate. The list corrects the scroll while it
measures the items on the way, until the item stays at its place. In a test, `settled()` waits for
this.

<Example @name="surfaces-list-diff" @title="A diff: files and lines, with a scroll to a file" @fullWidth={{true}} />

## The scroll of the user

`@onUserScroll` gets `{ scrolling, firstId, firstIndex }` two times: when a scroll of the user
starts (`scrolling: true`) and when it ends (`scrolling: false`). `firstId` is the first item in
the view. The wheel, a touch, a scroll key of the browser, the scroll bar and a script that sets
`scrollTop` are a scroll of the user. `scrollToItem`, the keys of a listbox or a feed, and the
size corrections of the list are not.

A scroll of the user stops a `scrollToItem` that has not landed. The list does not scroll back to
the target. Before your code scrolls the list for a reason that the user did not give, read
`handle.isUserScrolling`, and do not scroll while it is `true`.

An item that keeps its place keeps its view. A scroll renders only the items that come into the
view, not the items that stay.

## Testing

`@ember-lattice/test-support` has `ListHarness`. It reads only the list DOM and the ARIA
attributes. Read [Installation](/start/installation.md) to set up the harnesses.
This is a part of the guide's test of the example above
(`docs-app/tests/examples/surfaces-list-test.gts`):

```ts
import { ember } from '@harnessed-ts/ember'
import { ListHarness } from '@ember-lattice/test-support'

const list = ListHarness.named(ember(), 'Orders', 'list')
assert.strictEqual(await list.itemCount(), 200)
await assert.harness(list.item('1')).readsAs(/Ada Lovelace/)
```

`list.firstVisibleItemId()` reads the ID of the first item in the view. `list.scrollToItem(id)`
scrolls as a user does, so the list calls `@onUserScroll`. With `@onUserScroll`, `settled()` waits
until the scroll of the user ends.

## Limits

- Typeahead searches only the rendered options.
- The list does not use scaled scroll. Keep the total height below 10M px.
- In a feed, Ctrl+Home and Ctrl+End (move out of the feed) are not done.
