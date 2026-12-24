// LatticeList: a public scroll to an item, and the scroll of the user (ADR 0030). A program
// scrolls with `LatticeList.handle()`. A scroll of the user always wins over it, and
// `@onUserScroll` tells the app when the user starts and ends a scroll.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, findAll, render, scrollTo, settled } from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import { LatticeList } from '@ember-lattice/ember'
import type { ListUserScroll } from '@ember-lattice/ember'
import ListStyles from 'test-app/list/list-styles'
import { MessageCard, makeMessages, message, messageId } from 'test-app/list/fixtures'
import type { Message } from 'test-app/list/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

const scroller = () => find('.lt-list-scroller') as HTMLElement
const item = (id: string) => find(`.lt-list-item[data-item-id="${id}"]`) as HTMLElement | null
const translateY = (el: Element) =>
  Number(/translateY\(([-\d.]+)px\)/.exec(el.getAttribute('style') ?? '')?.[1] ?? NaN)
/** The top of an item in the view, in CSS px from the top of the scroll view. */
const topInView = (id: string) => translateY(item(id)!) - scroller().scrollTop

/** The ID of the first rendered item whose box ends below the top of the view. */
function firstInView(): string | undefined {
  const top = scroller().scrollTop
  const items = findAll('.lt-list-item') as HTMLElement[]
  return items
    .sort((a, b) => Number(a.dataset['index']) - Number(b.dataset['index']))
    .find(el => translateY(el) + el.offsetHeight > top + 1)?.dataset['itemId']
}

class Source {
  @tracked items: Message[] = makeMessages(1000)
  events: ListUserScroll[] = []
  onUserScroll = (scroll: ListUserScroll) => this.events.push(scroll)
}

module('List | scroll to an item', function (hooks) {
  setupRenderingTest(hooks)

  test('a handle scrolls an item to the start, the center or the end of the view', async function (assert) {
    const source = new Source()
    const handle = LatticeList.handle()
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{source.items}}
          @label="Messages"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          @handle={{handle}}
          as |item|
        >
          <MessageCard @message={{item}} />
        </LatticeList>
      </template>,
    )
    // The items above m600 are not measured: the list corrects the target as it measures.
    assert.true(handle.scrollToItem('m600'), 'the list has the item')
    await settled()
    assert.strictEqual(topInView('m600'), 0, 'm600 is at the top of the view')

    handle.scrollToItem('m300', { align: 'center' })
    await settled()
    const middle = topInView('m300') + item('m300')!.offsetHeight / 2
    assert.true(Math.abs(middle - scroller().clientHeight / 2) <= 1, `m300 is in the middle`)

    handle.scrollToItem('m800', { align: 'end' })
    await settled()
    const end = topInView('m800') + item('m800')!.offsetHeight
    assert.true(Math.abs(end - scroller().clientHeight) <= 1, 'm800 is at the end of the view')

    assert.false(handle.scrollToItem('nope'), 'false for an ID that the list does not have')
    await a11yAuditChecked()
  })

  test('a call before the list renders waits for the list', async function (assert) {
    const source = new Source()
    const handle = LatticeList.handle()
    assert.true(handle.scrollToItem('m400'), 'the handle keeps the call')
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{source.items}}
          @label="Messages"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          @handle={{handle}}
          as |item|
        >
          <MessageCard @message={{item}} />
        </LatticeList>
      </template>,
    )
    assert.strictEqual(topInView('m400'), 0, 'the list shows m400 at the top when it renders')
    await a11yAuditChecked()
  })

  test('a call right after a change of the items scrolls to an item of the new items', async function (assert) {
    const source = new Source()
    const handle = LatticeList.handle()
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{source.items}}
          @label="Messages"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          @handle={{handle}}
          as |item|
        >
          <MessageCard @message={{item}} />
        </LatticeList>
      </template>,
    )
    // The list has not rendered the new items yet: the call must not use the old indexes.
    source.items = [...source.items.slice(0, 500), message(5000), ...source.items.slice(500)]
    assert.true(handle.scrollToItem('m5000'))
    await settled()
    assert.strictEqual(topInView('m5000'), 0, 'the new item is at the top')
    await a11yAuditChecked()
  })

  test('@onUserScroll: the user starts and ends a scroll, with the first item in the view', async function (assert) {
    const source = new Source()
    const handle = LatticeList.handle()
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{source.items}}
          @label="Messages"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          @handle={{handle}}
          @onUserScroll={{source.onUserScroll}}
          as |item|
        >
          <MessageCard @message={{item}} />
        </LatticeList>
      </template>,
    )
    assert.false(handle.isUserScrolling)
    // A scroll event that the list did not cause: a wheel, a touch, a key or the scroll bar.
    scroller().scrollTop = 3000
    scroller().dispatchEvent(new Event('scroll'))
    assert.true(handle.isUserScrolling, 'the user scrolls')
    // settled() waits for the end of the scroll of the user.
    await settled()
    assert.false(handle.isUserScrolling, 'the scroll ended')
    assert.deepEqual(
      source.events.map(e => e.scrolling),
      [true, false],
      'one call when the scroll starts, one when it ends',
    )
    const end = source.events[1]!
    assert.strictEqual(end.firstId, firstInView(), `the first item in the view is ${end.firstId}`)
    assert.strictEqual(
      end.firstIndex,
      source.items.findIndex(m => m.id === end.firstId),
    )
    await a11yAuditChecked()
  })

  test('the scroll of a handle, and the corrections of the list, are not a scroll of the user', async function (assert) {
    const source = new Source()
    const handle = LatticeList.handle()
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{source.items}}
          @label="Messages"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          @handle={{handle}}
          @onUserScroll={{source.onUserScroll}}
          as |item|
        >
          <MessageCard @message={{item}} />
        </LatticeList>
      </template>,
    )
    handle.scrollToItem('m700')
    await settled()
    handle.scrollToItem('m20', { align: 'center' })
    await settled()
    // A prepend: the list moves the scroll offset by the size of the new items.
    source.items = [...makeMessages(30, -30), ...source.items]
    await settled()
    assert.deepEqual(source.events, [], 'no call')
    await a11yAuditChecked()
  })

  test('a scroll of the user stops a scroll of the handle that has not landed', async function (assert) {
    const source = new Source()
    const handle = LatticeList.handle()
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{source.items}}
          @label="Messages"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          @handle={{handle}}
          @onUserScroll={{source.onUserScroll}}
          as |item|
        >
          <MessageCard @message={{item}} />
        </LatticeList>
      </template>,
    )
    handle.scrollToItem('m900')
    // The list corrects the target in the next frames. The user scrolls before that.
    // scrollTo() waits for settled(): the end of the scroll of the user and of the handle.
    await scrollTo('.lt-list-scroller', 0, 1234)
    // The list measures the items above the view and corrects the offset, so the content stays
    // still. It does not go back to m900.
    const top = scroller().scrollTop
    assert.true(Math.abs(top - 1234) < 100, `the list stays where the user put it (${top} px)`)
    assert.strictEqual(item('m900'), null, 'm900 is not in the view')
    assert.deepEqual(
      source.events.map(e => e.scrolling),
      [true, false],
      'the scroll of the user starts and ends',
    )
    await a11yAuditChecked()
  })
})
