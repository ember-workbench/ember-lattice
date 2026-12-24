// The `LatticeBoard` catalog entry: lanes and cards from the spec. A move writes the bound cards.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { BoardHarness } from '@ember-lattice/test-support'
import { Render } from '@ember-marquetry/ember'
import type { Spec } from '@ember-marquetry/core'

type State = Record<string, unknown>
import { latticeCatalog, latticeRegistry } from '@ember-lattice/marquetry'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

const spec = (): Spec => ({
  root: 'board',
  elements: {
    board: {
      type: 'LatticeBoard',
      props: {
        label: 'Issues by status',
        lanes: [
          { key: 'todo', label: 'To do' },
          { key: 'done', label: 'Done' },
        ],
        cards: { $bind: '/cards' },
      },
    },
  },
  state: {
    cards: [
      { id: 'a', title: 'Write the spec', lane: 'todo' },
      { id: 'b', title: 'Ship it', lane: 'todo' },
      { id: 'c', title: 'Plan', lane: 'done' },
    ],
  },
})

const board = () => BoardHarness.named(ember(), 'Issues by status')

module('Marquetry | LatticeBoard', function (hooks) {
  setupRenderingTest(hooks)

  test('the catalog rejects a board with no lanes', function (assert) {
    const bad = spec()
    const board = bad.elements['board']!
    bad.elements['board'] = { ...board, props: { ...board.props, lanes: [] } }
    assert.deepEqual(
      latticeCatalog.validate(bad).map(issue => issue.elementId),
      ['board'],
    )
  })

  test('a keyboard move puts the card in the new lane and writes the bound cards', async function (assert) {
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
    await board().should.not.be.absent()
    await board().cardsIn('todo').should.eql(['a', 'b'])
    await board().cardsIn('done').should.eql(['c'])

    await board().keyboardMove('a', [' ', 'ArrowRight', ' '])

    await board().cardsIn('todo').should.eql(['b'])
    await board().cardsIn('done').should.eql(['a', 'c'])
    assert.strictEqual(
      JSON.stringify(states.at(-1)),
      JSON.stringify({
        cards: [
          { id: 'b', title: 'Ship it', lane: 'todo' },
          { id: 'a', title: 'Write the spec', lane: 'done' },
          { id: 'c', title: 'Plan', lane: 'done' },
        ],
      }),
      'the bound cards',
    )
    await a11yAuditChecked()
  })
})
