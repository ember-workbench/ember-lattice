// LatticeList: a size estimate for each item, and stable views (ADR 0030). A diff has rows of
// different kinds, and each kind has its own size.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, findAll, render, scrollTo, settled } from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import { LatticeList } from '@ember-lattice/ember'
import ListStyles from 'test-app/list/list-styles'
import { MessageCard, heightAt, makeMessages, message, messageId } from 'test-app/list/fixtures'
import type { Message } from 'test-app/list/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

const sizer = () => find('.lt-list-sizer') as HTMLElement
const ids = () => findAll('.lt-list-item').map(el => (el as HTMLElement).dataset['itemId'] ?? '')
const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))

class Source {
  @tracked items: Message[] = makeMessages(50)
}

module('List | item sizes and views', function (hooks) {
  setupRenderingTest(hooks)

  test('@estimateSize can be a function: each item gets its own estimate', async function (assert) {
    // The estimate of each message is its real height, so the total size is exact before the
    // list measures the items out of view.
    const items = makeMessages(2000)
    const calls: Array<[string, number]> = []
    const estimate = (message: Message, index: number) => {
      calls.push([message.id, index])
      return message.height
    }
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{items}}
          @label="Messages"
          @getItemId={{messageId}}
          @estimateSize={{estimate}}
          as |item|
        >
          <MessageCard @message={{item}} />
        </LatticeList>
      </template>,
    )
    // The theme adds a border to each item: a measured item is larger than its estimate by it.
    const first = find('.lt-list-item[data-item-id="m0"]') as HTMLElement
    const edge = first.offsetHeight - heightAt(0)
    const measured = findAll('.lt-list-item').length
    const exact = items.reduce((sum, message) => sum + heightAt(message.n), 0) + edge * measured
    assert.strictEqual(
      sizer().offsetHeight,
      exact,
      `the sizer is ${exact} px, the sum of the heights`,
    )
    assert.true(
      calls.some(([id, index]) => id === 'm1500' && index === 1500),
      'the function gets the item and its index',
    )
    await a11yAuditChecked()
  })

  test('a number in @estimateSize is the estimate of all items', async function (assert) {
    const items = makeMessages(2000)
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{items}}
          @label="Messages"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          as |item|
        >
          <MessageCard @message={{item}} />
        </LatticeList>
      </template>,
    )
    // The items out of view keep the estimate of 50 px.
    const measured = findAll('.lt-list-item').reduce(
      (sum, el) => sum + (el as HTMLElement).offsetHeight,
      0,
    )
    const unmeasured = 2000 - findAll('.lt-list-item').length
    assert.strictEqual(sizer().offsetHeight, measured + unmeasured * 50)
    await a11yAuditChecked()
  })

  test('an item that stays in the view keeps its view: a scroll renders only the new items', async function (assert) {
    // Each render of the block of an item calls `count` again. A new view object for an item
    // that did not move makes Glimmer render its block again.
    const items = makeMessages(500)
    const renders = new Map<string, number>()
    const count = (message: Message) => {
      renders.set(message.id, (renders.get(message.id) ?? 0) + 1)
      return ''
    }
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{items}}
          @label="Messages"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          as |item|
        >
          <MessageCard @message={{item}} />{{count item}}
        </LatticeList>
      </template>,
    )
    // The first measurements move the items: wait until the layout is still.
    await nextFrame()
    await settled()
    const before = new Map(renders)
    const shown = ids()
    for (const top of [40, 80, 120, 160, 200]) await scrollTo('.lt-list-scroller', 0, top)
    const after = ids()
    const stayed = shown.filter(id => after.includes(id))
    assert.true(stayed.length > 3, `${stayed.length} items stay in the view`)
    const again = stayed.filter(id => renders.get(id) !== before.get(id))
    assert.deepEqual(again, [], 'no item that stayed renders its block again')
    const added = after.filter(id => !shown.includes(id))
    assert.true(added.length > 0, 'the scroll adds items')
    for (const id of added) assert.strictEqual(renders.get(id), 1, `${id} renders one time`)
    await a11yAuditChecked()
  })

  test('an item gets a new view when it moves, and when its item changes', async function (assert) {
    // A stable view must not hide a change: the index and the item of a view still update.
    const source = new Source()
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{source.items}}
          @label="Messages"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          as |item index|
        >
          <MessageCard @message={{item}} /><span class="at">{{index}}</span>
        </LatticeList>
      </template>,
    )
    const index = (id: string) => find(`.lt-list-item[data-item-id="${id}"] .at`)?.textContent
    const text = (id: string) => find(`.lt-list-item[data-item-id="${id}"] button`)?.textContent
    assert.strictEqual(index('m2'), '2')
    source.items = [message(-1), ...source.items]
    await settled()
    assert.strictEqual(index('m2'), '3', 'a prepend moves the item to the next index')
    source.items = source.items.map(m => (m.id === 'm2' ? { ...m, text: 'Edited' } : m))
    await settled()
    assert.strictEqual(text('m2'), 'Edited', 'a new item object renders its new text')
    await a11yAuditChecked()
  })
})
