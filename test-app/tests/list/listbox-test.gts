// LatticeList @role="listbox": the APG listbox pattern (one tab stop, arrows, Home, End,
// typeahead, Space to select, Shift+arrows to extend), and the held active option.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { ListHarness } from '@ember-lattice/test-support'
import { tracked } from '@glimmer/tracking'
import { LatticeList } from '@ember-lattice/ember'
import ListStyles from 'test-app/list/list-styles'
import { MessageText, makeMessages, messageId } from 'test-app/list/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { until } from 'test-app/tests/helpers/until'

class Selection {
  @tracked selected = new Set<string>()
  changes: string[][] = []
  onChange = (next: Set<string>) => {
    this.changes.push([...next].sort())
    this.selected = next
  }
}

const list = () => ListHarness.named(ember(), 'Messages', 'listbox')
const press = (id: string, key: string, modifiers: KeyboardEventInit = {}) =>
  list().press(id, key, modifiers)

module('List | listbox', function (hooks) {
  setupRenderingTest(hooks)

  test('options have one tab stop and aria-selected from @selection', async function () {
    const items = makeMessages(100)
    const selected = new Set(['m1'])
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{items}}
          @label="Messages"
          @role="listbox"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          @selection={{selected}}
          as |item|
        >
          <MessageText @message={{item}} />
        </LatticeList>
      </template>,
    )
    await list().should.not.be.absent()
    await list().isMultiselectable.should.be.false()
    // The items are options; only m1 is selected.
    await list().item('m0').should.not.be.absent()
    await list().selectedIds.should.eql(['m1'])
    // One tab stop: the first option.
    await list().tabStops.should.eql(['m0'])
    await a11yAuditChecked()
  })

  test('arrows, Home and End move the focus; the active option is held', async function (assert) {
    const items = makeMessages(200)
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{items}}
          @label="Messages"
          @role="listbox"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          as |item|
        >
          <MessageText @message={{item}} />
        </LatticeList>
      </template>,
    )
    await list().item('m0').focus()
    await press('m0', 'ArrowDown')
    await list().focusedItemId.should.equal('m1')
    await list().tabStops.should.eql(['m1'])
    await press('m1', 'ArrowUp')
    await list().focusedItemId.should.equal('m0')
    await press('m0', 'ArrowUp')
    // ArrowUp on the first option stays.
    await list().focusedItemId.should.equal('m0')

    await press('m0', 'End')
    await until(async () => (await list().focusedItemId()) === 'm199')
    // End goes to the last option.
    await list().focusedItemId.should.equal('m199')
    await press('m199', 'Home')
    await until(async () => (await list().focusedItemId()) === 'm0')
    // Home goes to the first option.
    await list().focusedItemId.should.equal('m0')

    // shortcut: the harness has no element identity, so the check of the same element reads the DOM.
    const element = find('[data-item-id="m0"]')
    await list().scrollTo(8000)

    // The active option is held.
    await list().heldItemIds.should.eql(['m0'])
    assert.strictEqual(find('[data-item-id="m0"]'), element, 'it keeps its element')
    // And its focus.
    await list().focusedItemId.should.equal('m0')
    await a11yAuditChecked()
  })

  test('single select: Space and click select one option', async function (assert) {
    const items = makeMessages(20)
    const selection = new Selection()
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{items}}
          @label="Messages"
          @role="listbox"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          @selection={{selection.selected}}
          @onSelectionChange={{selection.onChange}}
          as |item|
        >
          <MessageText @message={{item}} />
        </LatticeList>
      </template>,
    )
    await list().item('m0').focus()
    await press('m0', ' ')
    await list().selectedIds.should.eql(['m0'])
    await press('m0', 'ArrowDown')
    await press('m1', ' ')
    assert.deepEqual(selection.changes, [['m0'], ['m1']])
    await list().item('m3').click()
    await list().focusedItemId.should.equal('m3')
    await list().selectedIds.should.eql(['m3'])
    await a11yAuditChecked()
  })

  test('multi select: Space toggles, Shift+arrows extend, Ctrl+A selects all', async function (assert) {
    const items = makeMessages(20)
    const selection = new Selection()
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{items}}
          @label="Messages"
          @role="listbox"
          @multiselect={{true}}
          @getItemId={{messageId}}
          @estimateSize={{50}}
          @selection={{selection.selected}}
          @onSelectionChange={{selection.onChange}}
          as |item|
        >
          <MessageText @message={{item}} />
        </LatticeList>
      </template>,
    )
    await list().isMultiselectable.should.be.true()
    await list().item('m0').focus()
    await press('m0', ' ')
    await press('m0', 'ArrowDown', { shiftKey: true })
    await press('m1', 'ArrowDown', { shiftKey: true })
    await list().focusedItemId.should.equal('m2')
    assert.deepEqual(selection.changes.at(-1), ['m0', 'm1', 'm2'])
    await press('m2', ' ')
    assert.deepEqual(selection.changes.at(-1), ['m0', 'm1'], 'Space toggles')
    await press('m2', 'a', { ctrlKey: true })
    assert.strictEqual(selection.changes.at(-1)?.length, 20, 'Ctrl+A selects all')
    await a11yAuditChecked()
  })

  test('typeahead moves to the next option that starts with the typed text', async function () {
    const items = makeMessages(20)
    await render(
      <template>
        <ListStyles />
        <LatticeList
          @items={{items}}
          @label="Messages"
          @role="listbox"
          @getItemId={{messageId}}
          @estimateSize={{50}}
          as |item|
        >
          <MessageText @message={{item}} />
        </LatticeList>
      </template>,
    )
    await list().item('m0').focus()
    for (const key of 'message 4') {
      await press((await list().focusedItemId()) ?? 'm0', key)
    }
    await list().focusedItemId.should.equal('m4')
    await a11yAuditChecked()
  })
})
