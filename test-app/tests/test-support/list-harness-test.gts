// ListHarness drives a real LatticeList. It reads only the DOM and the ARIA of
// docs/prd/2026-12-01-m3-list-board-contract/index.html, section 1.
import { module, test } from 'qunit'
import * as QUnit from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, settled, waitUntil } from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import { ember } from '@harnessed-ts/ember'
import { install } from '@harnessed-ts/qunit'
import { LatticeList } from '@ember-lattice/ember'
import { ListHarness } from '@ember-lattice/test-support'
import ListStyles from 'test-app/list/list-styles'
import { MessageCard, MessageText, makeMessages, messageId } from 'test-app/list/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { until } from 'test-app/tests/helpers/until'

install(QUnit)

class Source {
  @tracked selected = new Set(['m1', 'm3'])
  resolve: (() => void) | null = null
  more = () => new Promise<void>(resolve => (this.resolve = resolve))
}

module('Test support | ListHarness', function (hooks) {
  setupRenderingTest(hooks)

  test('finds a list by its role and name; reads the items', async function (assert) {
    const items = makeMessages(500)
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
    await assert.harness(ListHarness.named(ember(), 'Messages')).isPresent()
    await assert.harness(ListHarness.named(ember(), 'Other')).isAbsent()
    const list = ListHarness.named(ember(), 'Messages')
    assert.strictEqual(await list.itemCount(), 500)
    const ids = await list.renderedItemIds()
    assert.deepEqual(ids.slice(0, 3), ['m0', 'm1', 'm2'], 'in the order of aria-posinset')
    assert.true(ids.length < 500)
    assert.strictEqual(await list.item('m2').text(), 'Message 2')
    assert.false(await list.isBusy())

    await list.scrollToItem('m120')
    assert.true((await list.renderedItemIds()).includes('m120'), 'scrollToItem renders the item')
    assert.true(await list.item('m120').isVisible())
    await list.scrollToEnd()
    assert.true((await list.renderedItemIds()).includes('m499'), 'scrollToEnd renders the last')
    await a11yAuditChecked()
  })

  test('reads the selection of a listbox and the busy state', async function (assert) {
    const source = new Source()
    const items = makeMessages(30)
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{items}}
          @label="Pick"
          @role="listbox"
          @multiselect={{true}}
          @getItemId={{messageId}}
          @estimateSize={{50}}
          @selection={{source.selected}}
          @onLoadMore={{source.more}}
          as |item|
        >
          <MessageText @message={{item}} />
        </LatticeList>
      </template>,
    )
    const list = ListHarness.named(ember(), 'Pick', 'listbox')
    assert.deepEqual(await list.selectedIds(), ['m1', 'm3'])
    await list.scrollToEnd()
    await waitUntil(() => source.resolve !== null)
    await list.isBusy.should.be.true()
    await list.loadingText.should.equal('Loading…')
    await list.loadingEdge.should.equal('end')
    source.resolve?.()
    await until(async () => !(await list.isBusy()))
    await list.isBusy.should.be.false()
    await list.loadingText.should.be.null()
    await list.loadingEdge.should.be.null()
    await a11yAuditChecked()
  })

  test('press, focusedItemId, tabStops, heldItemIds and scrollTo drive a listbox', async function () {
    const items = makeMessages(200)
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{items}}
          @label="Pick"
          @role="listbox"
          @multiselect={{true}}
          @getItemId={{messageId}}
          @estimateSize={{50}}
          as |item|
        >
          <MessageText @message={{item}} />
        </LatticeList>
      </template>,
    )
    const list = ListHarness.named(ember(), 'Pick', 'listbox')
    await list.isMultiselectable.should.be.true()
    await list.tabStops.should.eql(['m0'])
    await list.focusedItemId.should.be.null()
    await list.item('m0').focus()
    await list.press('m0', 'ArrowDown')
    await list.focusedItemId.should.equal('m1')
    await list.tabStops.should.eql(['m1'])
    await list.heldItemIds.should.eql([])
    await list.scrollTo(6000)
    await list.heldItemIds.should.eql(['m1'])
    await list.item('m0').should.be.absent()
    await a11yAuditChecked()
  })

  test('reads the first item in the view, after a scroll of the user and of a handle', async function (assert) {
    const items = makeMessages(500)
    const handle = LatticeList.handle()
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{items}}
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
    const list = ListHarness.named(ember(), 'Messages')
    assert.strictEqual(await list.firstVisibleItemId(), 'm0')
    await list.scrollToItem('m120')
    assert.strictEqual(await list.firstVisibleItemId(), 'm120', 'after a scroll of the user')
    handle.scrollToItem('m300')
    await settled()
    assert.strictEqual(await list.firstVisibleItemId(), 'm300', 'after a scroll of the handle')
    await a11yAuditChecked()
  })
})
