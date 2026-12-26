// LatticeList @onLoadMore and @onLoadPrevious: one call at a time, aria-busy and a loading row
// while a call is in progress.
import QUnit, { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, render, settled, waitUntil } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { ListHarness } from '@ember-lattice/test-support'
import { tracked } from '@glimmer/tracking'
import { LatticeList } from '@ember-lattice/ember'
import ListStyles from 'test-app/list/list-styles'
import { MessageCard, makeMessages, messageId } from 'test-app/list/fixtures'
import type { Message } from 'test-app/list/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { until } from 'test-app/tests/helpers/until'

class Source {
  @tracked items: Message[]
  calls = 0
  pending: Array<() => void> = []
  /** When true, a load adds nothing (the end of the data). */
  empty = false

  constructor(items: Message[]) {
    this.items = items
  }

  more = () => {
    this.calls++
    return new Promise<void>(resolve => {
      this.pending.push(() => {
        if (!this.empty) {
          const last = this.items.at(-1)?.n ?? -1
          this.items = [...this.items, ...makeMessages(20, last + 1)]
        }
        resolve()
      })
    })
  }

  previous = () => {
    this.calls++
    return new Promise<void>(resolve => {
      this.pending.push(() => {
        if (!this.empty) {
          const first = this.items[0]?.n ?? 0
          this.items = [...makeMessages(20, first - 20), ...this.items]
        }
        resolve()
      })
    })
  }

  async resolveAll() {
    const pending = this.pending
    this.pending = []
    pending.forEach(fn => fn())
    await settled()
  }
}

module('List | load', function (hooks) {
  setupRenderingTest(hooks)

  test('@onLoadMore: one call near the end, aria-busy and a loading row', async function (assert) {
    const source = new Source(makeMessages(40))
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{source.items}}
          @label="Messages"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          @onLoadMore={{source.more}}
          as |item|
        >
          <MessageCard @message={{item}} />
        </LatticeList>
      </template>,
    )
    const list = ListHarness.named(ember(), 'Messages')
    assert.strictEqual(source.calls, 0, 'no call at the start of the list')
    await list.isBusy.should.be.false()

    await list.scrollTo(100_000)
    await waitUntil(() => source.calls > 0)
    await list.scrollTo(100_001)

    assert.strictEqual(source.calls, 1, 'one call at a time')
    await list.isBusy.should.be.true()
    // The loading row is a status at the end.
    await list.loadingEdge.should.equal('end')
    await list.loadingText.should.equal('Loading…')
    await a11yAuditChecked()

    await source.resolveAll()
    await list.isBusy.should.be.false()
    await list.loadingText.should.be.null()
    await list.item('m0').should.be.absent()
    assert.strictEqual(source.items.length, 60)
    await a11yAuditChecked()
  })

  test('a load that adds nothing is not called again in a loop', async function (assert) {
    const source = new Source(makeMessages(10))
    source.empty = true
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{source.items}}
          @label="Messages"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          @onLoadMore={{source.more}}
          as |item|
        >
          <MessageCard @message={{item}} />
        </LatticeList>
      </template>,
    )
    await waitUntil(() => source.calls > 0)
    await source.resolveAll()
    await new Promise(resolve => setTimeout(resolve, 50))
    await settled()
    assert.strictEqual(source.calls, 1, 'one call')
    await ListHarness.named(ember(), 'Messages').isBusy.should.be.false()
    await a11yAuditChecked()
  })

  test('@onLoadPrevious: one call near the start, and the view stays still', async function (assert) {
    const source = new Source(makeMessages(40, 100))
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{source.items}}
          @label="Messages"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          @onLoadPrevious={{source.previous}}
          as |item|
        >
          <MessageCard @message={{item}} />
        </LatticeList>
      </template>,
    )
    await waitUntil(() => source.calls > 0)
    const list = ListHarness.named(ember(), 'Messages')
    assert.strictEqual(source.calls, 1)
    await list.isBusy.should.be.true()
    await list.loadingEdge.should.equal('start')
    await a11yAuditChecked()

    const scroller = find('.lt-list-scroller') as HTMLElement
    const top = () => {
      const item = find('.lt-list-item[data-item-id="m100"]') as HTMLElement
      return item.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    }
    const before = top()
    await source.resolveAll()
    await until(async () => !(await list.item('m100').isAbsent()))
    await new Promise(resolve => requestAnimationFrame(resolve))
    await settled()
    assert.strictEqual(source.items[0]?.id, 'm80')
    assert.true(Math.abs(top() - before) < 1, `m100 stays at ${before} px (now ${top()} px)`)
    assert.strictEqual(await list.item('m100').attribute('aria-posinset'), '21')
    await a11yAuditChecked()
  })

  test('a load that throws ends the loading state', async function (assert) {
    const items = makeMessages(5)
    const errors: unknown[] = []
    // QUnit gives an unhandled rejection to this function, and fails the test.
    const fail = QUnit.onUncaughtException
    QUnit.onUncaughtException = error => void errors.push(error)
    const load = () => {
      throw new Error('no network')
    }
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{items}}
          @label="Messages"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          @onLoadMore={{load}}
          as |item|
        >
          <MessageCard @message={{item}} />
        </LatticeList>
      </template>,
    )
    await waitUntil(() => errors.length > 0)
    QUnit.onUncaughtException = fail
    assert.strictEqual((errors[0] as Error).message, 'no network', 'the app gets its error')
    assert.dom('.lt-list-loading').doesNotExist()
    assert.dom('.lt-list').doesNotHaveAria('busy')
    await a11yAuditChecked()
  })
})
