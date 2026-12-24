// The Marquetry catalog entry of `@ember-lattice/marquetry`: a model streams a spec, and the
// Marquetry renderer shows it as a LatticeGrid.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, settled } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { tracked } from '@glimmer/tracking'
import { Render } from '@ember-marquetry/ember'
import type { Spec } from '@ember-marquetry/core'
import { latticeCatalog, latticeRegistry } from '@ember-lattice/marquetry'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

const spec = (rows: Array<Record<string, string | number>>): Spec => ({
  root: 'grid',
  elements: {
    grid: {
      type: 'LatticeGrid',
      props: {
        label: 'Invoices',
        columns: [
          { key: 'id', label: 'Invoice' },
          { key: 'amount', label: 'Amount', align: 'end', sortable: true },
        ],
        rows,
        rowKey: 'id',
      },
    },
  },
  state: {},
})

module('Marquetry | LatticeGrid', function (hooks) {
  setupRenderingTest(hooks)

  test('the catalog accepts a grid spec and rejects one with no columns', function (assert) {
    assert.deepEqual(latticeCatalog.validate(spec([{ id: 'a', amount: 1 }])), [])
    const bad = spec([])
    const grid = bad.elements['grid']!
    bad.elements['grid'] = { ...grid, props: { ...grid.props, columns: [] } }
    assert.deepEqual(
      latticeCatalog.validate(bad).map(issue => [issue.elementId, issue.path.join('.')]),
      [['grid', 'columns']],
      'an empty column list is an error',
    )
  })

  test('a spec renders as a sortable grid with the rows of the spec', async function () {
    const rows = [
      { id: 'inv-1', amount: 30 },
      { id: 'inv-2', amount: 10 },
      { id: 'inv-3', amount: 20 },
    ]
    const doc = spec(rows)
    await render(
      <template>
        <Render @spec={{doc}} @catalog={{latticeCatalog}} @registry={{latticeRegistry}} />
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Invoices')
    await grid.should.not.be.absent()
    await grid.headers().count.should.equal(2)
    await grid.renderedRowIds().should.include('inv-1')
    await grid.columnTexts('amount').should.eql(['30', '10', '20'])
    // A number column sorts descending first, as in TanStack Table.
    await grid.header('Amount').toggleSort()
    await grid.header('Amount').sort.should.equal('descending')
    // A click on the header sorts the column.
    await grid.columnTexts('amount').should.eql(['30', '20', '10'])
    await grid.header('Amount').toggleSort()
    // A second click sorts it ascending.
    await grid.columnTexts('amount').should.eql(['10', '20', '30'])
    await a11yAuditChecked()
  })

  test('the sort stays when the model streams more rows', async function () {
    class Stream {
      @tracked spec = spec([
        { id: 'inv-1', amount: 30 },
        { id: 'inv-2', amount: 10 },
      ])
    }
    const stream = new Stream()
    await render(
      <template>
        <Render @spec={{stream.spec}} @catalog={{latticeCatalog}} @registry={{latticeRegistry}} />
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Invoices')
    await grid.header('Amount').toggleSort()
    await grid.header('Amount').sort.should.equal('descending')

    stream.spec = spec([
      { id: 'inv-1', amount: 30 },
      { id: 'inv-2', amount: 10 },
      { id: 'inv-3', amount: 50 },
      { id: 'inv-4', amount: 20 },
    ])
    await settled()
    // The sort is the same.
    await grid.header('Amount').sort.should.equal('descending')
    // The new rows are in the sorted order.
    await grid.columnTexts('amount').should.eql(['50', '30', '20', '10'])
    await a11yAuditChecked()
  })
})
