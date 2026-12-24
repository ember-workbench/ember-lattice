// LatticeList @role="feed": the APG feed pattern. Each article is a tab stop, PageDown and
// PageUp move between articles, and an article is labelled by its title.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { createQuery, role } from '@harnessed-ts/core'
import { ember } from '@harnessed-ts/ember'
import { ListHarness } from '@ember-lattice/test-support'
import { LatticeList } from '@ember-lattice/ember'
import ListStyles from 'test-app/list/list-styles'
import { MessageArticle, makeMessages, messageId } from 'test-app/list/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { until } from 'test-app/tests/helpers/until'

const feed = () => ListHarness.named(ember(), 'News', 'feed')

module('List | feed', function (hooks) {
  setupRenderingTest(hooks)

  test('articles are tab stops, labelled by their titles', async function (assert) {
    const items = makeMessages(100)
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{items}}
          @label="News"
          @role="feed"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          as |item|
        >
          <MessageArticle @message={{item}} />
        </LatticeList>
      </template>,
    )
    await feed().should.not.be.absent()
    // Each article is a tab stop.
    const ids = await feed().renderedItemIds()
    await feed().tabStops.should.eql(ids)
    // The title names the article (aria-labelledby).
    const named = createQuery(
      ember(),
      [role('feed', { name: 'News' })],
      role('article', { name: 'Message 2' }),
    )
    assert.strictEqual(await named.attribute('data-item-id'), 'm2')
    assert.strictEqual(await named.attribute('aria-posinset'), '3')
    await a11yAuditChecked()
  })

  test('PageDown and PageUp move the focus between articles', async function () {
    const items = makeMessages(100)
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{items}}
          @label="News"
          @role="feed"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          as |item|
        >
          <MessageArticle @message={{item}} />
        </LatticeList>
      </template>,
    )
    await feed().item('m0').focus()
    await feed().press('m0', 'PageDown')
    await feed().focusedItemId.should.equal('m1')
    await feed().press('m1', 'PageUp')
    await feed().focusedItemId.should.equal('m0')
    let id = 'm0'
    for (let i = 0; i < 30; i++) {
      await feed().press(id, 'PageDown')
      id = `m${i + 1}`
      await until(async () => (await feed().focusedItemId()) === id)
    }
    // PageDown reaches an article out of the first view.
    await feed().focusedItemId.should.equal('m30')
    await a11yAuditChecked()
  })
})
