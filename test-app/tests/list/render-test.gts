// LatticeList: the DOM, the ARIA and the measured heights of docs/prd/2026-12-01-m3-list-board-contract/index.html,
// section 1.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, render, settled, waitUntil } from '@ember/test-helpers'
import { createQuery, role } from '@harnessed-ts/core'
import { ember } from '@harnessed-ts/ember'
import { ListHarness } from '@ember-lattice/test-support'
import { tracked } from '@glimmer/tracking'
import { htmlSafe } from '@ember/template'
import { LatticeList } from '@ember-lattice/ember'
import ListStyles from 'test-app/list/list-styles'
import { MessageCard, heightAt, makeMessages, messageId } from 'test-app/list/fixtures'
import type { Message } from 'test-app/list/fixtures'
import { makeTable } from 'test-app/grid/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { until } from 'test-app/tests/helpers/until'

const translateY = (el: Element) =>
  Number(/translateY\(([-\d.]+)px\)/.exec(el.getAttribute('style') ?? '')?.[1] ?? NaN)

class Model {
  @tracked items: Message[] = makeMessages(50)
}

class Sizes {
  @tracked small = false
}

const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))

module('List | render', function (hooks) {
  setupRenderingTest(hooks)

  test('renders a virtual list with the ARIA of a list', async function (assert) {
    const items = makeMessages(50)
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

    // A list with the name of @label, in the rows layout, and not busy.
    const list = ListHarness.named(ember(), 'Messages')
    await list.should.not.be.absent()
    assert.strictEqual(
      await createQuery(ember(), [], role('list')).attribute('data-lt-layout'),
      'rows',
    )
    await list.isBusy.should.be.false()
    // The scroller is not a tab stop, and no item is: a plain list has no tab stops.
    await list.tabStops.should.eql([])
    // shortcut: the sizer has no role, so this structure check reads the DOM.
    assert.dom('.lt-list-scroller > .lt-list-sizer').exists()

    const rendered = await list.renderedItemIds()
    assert.true(rendered.length > 3 && rendered.length < 50, `${rendered.length} items render`)
    // Each item is a listitem with its place in the set, and no selection.
    const first = list.item('m0')
    assert.strictEqual(await first.attribute('aria-posinset'), '1')
    assert.strictEqual(await first.attribute('aria-setsize'), '50')
    assert.strictEqual(await first.attribute('aria-selected'), null)
    await list.itemCount.should.equal(50)
    assert.strictEqual(await list.item('m2').attribute('aria-posinset'), '3')
    await a11yAuditChecked()
  })

  test('measures each item: the next item starts at the real end of the last', async function (assert) {
    const items = makeMessages(50)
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
    // The theme adds a border to each item, so the real height is the content height plus a
    // fixed edge. Each item must start where the item before it really ends.
    const element = (n: number) => find(`.lt-list-item[data-item-id="m${n}"]`) as HTMLElement
    const realEnd = (n: number) =>
      [...Array(n).keys()].reduce((sum, i) => sum + element(i).offsetHeight, 0)
    await waitUntil(() => {
      const item = find('.lt-list-item[data-item-id="m3"]')
      return item !== null && translateY(item) === realEnd(3)
    })
    const edge = element(0).offsetHeight - heightAt(0)
    for (const n of [0, 1, 2, 3]) {
      assert.strictEqual(translateY(element(n)), realEnd(n), `m${n} starts at ${realEnd(n)} px`)
      assert.strictEqual(element(n).offsetHeight, heightAt(n) + edge, `m${n} has its own height`)
    }
    const sizer = find('.lt-list-sizer') as HTMLElement
    assert.true(sizer.offsetHeight > 400, 'the sizer holds all items')
    await a11yAuditChecked()
  })

  test('lists the rows of a Lattice table with @table', async function () {
    // The engine form: this test pins the @table arg of LatticeList, which takes an engine table.
    const table = makeTable({ rowCount: 30, colCount: 2 })
    await render(
      <template>
        <ListStyles />
        <LatticeList @table={{table}} @label="Rows" @estimateSize={{40}} as |row index|>
          <div style="block-size: 40px"><button type="button">Row
              {{row.id}}
              at
              {{index}}</button></div>
        </LatticeList>
      </template>,
    )
    const list = ListHarness.named(ember(), 'Rows')
    await list.item('r0').should.readAs(/^Row\s+r0\s+at\s+0$/)
    await list.item('r1').should.readAs(/^Row\s+r1\s+at\s+1$/)
    await list.itemCount.should.equal(30)
    await a11yAuditChecked()
  })

  test('an item keeps its element while it is in range (sticky)', async function (assert) {
    const items = makeMessages(200)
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
    const list = ListHarness.named(ember(), 'Messages')
    // shortcut: a harness reads ARIA and text, not element identity, so this check reads the DOM.
    const before = find('.lt-list-item[data-item-id="m5"]')
    await list.scrollTo(120)

    assert.strictEqual(find('.lt-list-item[data-item-id="m5"]'), before, 'the same element')
    await list.scrollTo(6000)
    // It goes when out of range.
    await list.item('m5').should.be.absent()
    await a11yAuditChecked()
  })

  test('an item with the focus is held; it is released when the focus leaves', async function () {
    const items = makeMessages(200)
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
        <button type="button" id="outside">Outside</button>
      </template>,
    )
    const list = ListHarness.named(ember(), 'Messages')
    await createQuery(ember(), [role('list', { name: 'Messages' })], role('button'))
      .nth(1)
      .focus()
    await list.scrollTo(6000)
    await list.heldItemIds.should.eql(['m1'])
    await list.focusedItemId.should.equal('m1')
    await createQuery(ember(), [], role('button', { name: 'Outside' })).focus()
    // Released.
    await list.item('m1').should.be.absent()
    await a11yAuditChecked()
  })

  test('a focused control in an item keeps the focus when the item moves in the DOM', async function (assert) {
    const items = makeMessages(200)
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
    const list = ListHarness.named(ember(), 'Messages')
    await list.scrollTo(6000)
    const id = (await list.renderedItemIds()).at(-1) ?? ''
    // shortcut: the check of the same button needs the element, so it reads the DOM.
    const button = find(`[data-item-id="${id}"] button`) as HTMLElement
    button.focus()
    await list.scrollTo(0)
    await list.heldItemIds.should.eql([id])
    assert.strictEqual(document.activeElement, button, 'the same button has the focus')
    await a11yAuditChecked()
  })

  test('changes to @items render with no write during render', async function (assert) {
    const errors: string[] = []
    const onError = (event: ErrorEvent) => errors.push(event.message)
    window.addEventListener('error', onError)
    try {
      const model = new Model()
      await render(
        <template>
          <ListStyles />
          <LatticeList
            @items={{model.items}}
            @label="Messages"
            @getItemId={{messageId}}
            @estimateSize={{50}}
            as |item|
          >
            <MessageCard @message={{item}} />
          </LatticeList>
        </template>,
      )
      model.items = [...model.items, ...makeMessages(5, 50)]
      await settled()
      const list = ListHarness.named(ember(), 'Messages')
      await list.itemCount.should.equal(55)
      model.items = [...makeMessages(5, -5), ...model.items]
      await settled()
      model.items = model.items.slice(10)
      await settled()
      model.items = []
      await settled()
      // An empty list renders no items.
      await list.renderedItemIds.should.eql([])
      model.items = makeMessages(3)
      await settled()
    } finally {
      window.removeEventListener('error', onError)
    }
    assert.false(
      errors.some(message => message.includes('You attempted to update')),
      'no backtracking error',
    )
    await a11yAuditChecked()
  })

  test('a resize that adds items to the range causes no ResizeObserver loop', async function (assert) {
    // The items shrink, so the ResizeObserver reports new sizes, the range grows and new items
    // mount. The list must not observe or resize items in the same ResizeObserver loop.
    const errors: string[] = []
    const onError = (event: ErrorEvent) => errors.push(event.message)
    window.addEventListener('error', onError)
    const sizes = new Sizes()
    const style = (small: boolean) => htmlSafe(`block-size: ${small ? 30 : 200}px`)
    const items = makeMessages(100)
    try {
      await render(
        <template>
          <ListStyles />
          <LatticeList
            @items={{items}}
            @label="Messages"
            @getItemId={{messageId}}
            @estimateSize={{200}}
            as |item|
          >
            <div style={{style sizes.small}}><button type="button">{{item.text}}</button></div>
          </LatticeList>
        </template>,
      )
      for (let i = 0; i < 5; i++) {
        sizes.small = !sizes.small
        await settled()
        for (let f = 0; f < 4; f++) await nextFrame()
      }
      const list = ListHarness.named(ember(), 'Messages')
      await until(async () => (await list.renderedItemIds()).length > 4)
    } finally {
      window.removeEventListener('error', onError)
    }
    assert.deepEqual(
      errors.filter(message => message.includes('ResizeObserver')),
      [],
      'no ResizeObserver loop error',
    )
    await a11yAuditChecked()
  })
})
