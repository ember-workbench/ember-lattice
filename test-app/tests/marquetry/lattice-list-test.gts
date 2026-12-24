// The `LatticeList` catalog entry: a listbox of items from the spec, with a bound selection.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, settled } from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import { ember } from '@harnessed-ts/ember'
import { ListHarness } from '@ember-lattice/test-support'
import { Render } from '@ember-marquetry/ember'
import type { Spec } from '@ember-marquetry/core'

type State = Record<string, unknown>
import { latticeCatalog, latticeRegistry } from '@ember-lattice/marquetry'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

const spec = (): Spec => ({
  root: 'list',
  elements: {
    list: {
      type: 'LatticeList',
      props: {
        label: 'Messages',
        items: Array.from({ length: 50 }, (_, i) => ({
          id: `m${i}`,
          title: `Message ${i}`,
          description: i % 2 ? 'Read' : 'New',
        })),
        selection: { $bind: '/selected' },
        height: 300,
      },
    },
  },
  state: { selected: [] },
})

module('Marquetry | LatticeList', function (hooks) {
  setupRenderingTest(hooks)

  test('the catalog rejects an item with no title', function (assert) {
    const bad = spec()
    const list = bad.elements['list']!
    bad.elements['list'] = { ...list, props: { ...list.props, items: [{ id: 'a' }] } }
    assert.deepEqual(
      latticeCatalog.validate(bad).map(issue => issue.elementId),
      ['list'],
    )
  })

  test('a spec renders as a virtual listbox, and a click writes the bound selection', async function (assert) {
    const doc = spec()
    const states: State[] = []
    const record = (state: State) => states.push(state)
    await render(
      <template>
        <Render
          @spec={{doc}}
          @catalog={{latticeCatalog}}
          @registry={{latticeRegistry}}
          @onStateChange={{record}}
        />
      </template>,
    )
    const list = ListHarness.named(ember(), 'Messages', 'listbox')
    await list.should.not.be.absent()
    await list.item('m0').should.readAs(/^Message 0\s+New$/)
    // The list is virtual.
    await list.item('m49').should.be.absent()

    await list.item('m1').click()
    await list.selectedIds().should.eql(['m1'])
    assert.deepEqual(states.at(-1), { selected: ['m1'] })
    await a11yAuditChecked()
  })

  test('a selection that is not bound follows the spec until the user selects', async function (assert) {
    const unbound = (selection: string[]): Spec => {
      const doc = spec()
      const list = doc.elements['list']!
      doc.elements['list'] = { ...list, props: { ...list.props, selection } }
      return doc
    }
    class View {
      @tracked doc = unbound(['m0'])
    }
    const view = new View()
    await render(
      <template>
        <Render @spec={{view.doc}} @catalog={{latticeCatalog}} @registry={{latticeRegistry}} />
      </template>,
    )
    const list = ListHarness.named(ember(), 'Messages', 'listbox')
    assert.deepEqual(await list.selectedIds(), ['m0'])
    view.doc = unbound(['m2'])
    await settled()
    assert.deepEqual(await list.selectedIds(), ['m2'])
    await list.item('m1').click()
    assert.deepEqual(await list.selectedIds(), ['m1'])
    view.doc = unbound(['m3'])
    await settled()
    assert.deepEqual(await list.selectedIds(), ['m1'], 'the selection of the user stays')
    await a11yAuditChecked()
  })
})
