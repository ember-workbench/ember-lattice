// The server row model in a template-form grid (ADR 0028, FR-6): the grid owns the table, so the
// app gives a function that makes the model from it. The pivot columns of the server go after
// the declared columns, and a declaration that an if adds later keeps them.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, settled } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { tracked } from '@glimmer/tracking'
import { LatticeGrid } from '@ember-lattice/ember'
import { ServerRowModel } from '@ember-lattice/data'
import { peopleSource, serverFeatures, type Person } from 'test-app/data/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { until } from '../helpers/until.ts'

class Shown {
  @tracked double = false
}

// The grid gets the row type from `@rowModel`, so `@value` takes a `Person`.
const double = (person: Person) => person.salary * 2

module('Data | server row model in the template form', function (hooks) {
  setupRenderingTest(hooks)

  test('the grid shows the declared columns and the pivot columns', async function (assert) {
    const source = peopleSource(30)
    source.auto = true
    const sum = { column: 'salary', fn: 'sum' } as const
    const model = ServerRowModel.forGrid({
      source,
      blockSize: 20,
      aggregate: [sum],
      pivot: { by: ['team'], values: [sum] },
    })
    const initialState = { grouping: ['team'] }
    const shown = new Shown()
    const host = LatticeGrid.stateHost()
    await render(
      <template>
        <div style="block-size: 300px">
          <LatticeGrid
            @rowModel={{model}}
            @features={{serverFeatures}}
            @initialState={{initialState}}
            @stateHost={{host}}
            @label="People"
            @rowHeight={{32}}
            as |g|
          >
            <g.Column @id="name" @label="Name" />
            <g.Column @id="team" @label="Team" />
            {{#if shown.double}}
              <g.Column @id="double" @label="Double" @value={{double}} />
            {{/if}}
            <g.Column @id="salary" @label="Salary" />
          </LatticeGrid>
        </div>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'People', [], 'treegrid')
    await until(async () => (await grid.headerRowCount()) === 2)
    const options = Reflect.get(host.table ?? {}, 'options') as Record<string, unknown>
    assert.deepEqual(
      [options['manualSorting'], options['manualFiltering'], options['manualGrouping']],
      [true, true, true],
      'with a @rowModel, the server sorts, filters and groups',
    )
    const pivot = (team: string) => JSON.stringify([team, 'sum(salary)'])
    // Three declared columns, three pivot columns.
    await grid.columnCount().should.equal(6)
    // A header group for each pivot key.
    await grid.groupHeaderLabels().should.eql(['blue', 'green', 'red'])
    await until(async () => (await grid.columnTexts(pivot('blue'))).length > 0)

    shown.double = true
    await settled()
    // The new declaration and the pivot columns.
    await grid.columnCount().should.equal(7)
    assert.deepEqual(
      (await grid.columnIds()).slice(0, 4),
      ['team', 'name', 'double', 'salary'],
      'the grouped column first (the engine default), then the template order, then the pivot',
    )
    await a11yAuditChecked()
  })
})
