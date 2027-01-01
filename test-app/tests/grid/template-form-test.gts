// LatticeGrid in the template form (ADR 0028): `@data` and the `<g.Column>` declarations. The
// grid makes and owns the table. The first render has the headers, a tracked change needs no
// `setOptions`, and no render writes tracked state that it has read.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { tracked } from '@glimmer/tracking'
import { hash } from '@ember/helper'
import { find, render, rerender, settled } from '@ember/test-helpers'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { renderError } from '../helpers/render-error.gts'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridState } from '@ember-lattice/ember'
import { warn } from '@ember/debug'
import { constructTable } from '@ember-lattice/core'
import { features } from 'test-app/grid/fixtures'
import { ember } from '@harnessed-ts/ember'
import { createQuery, role } from '@harnessed-ts/core'
import { GridHarness } from '@ember-lattice/test-support'

interface Order {
  id: string
  customer: string
  total: number
}

const orders = (count: number): Order[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `o${i}`,
    customer: `Customer ${i}`,
    total: i * 10,
  }))

const grid = () => GridHarness.named(ember(), 'Orders')
const header = (id: string) => grid().header(id)

/** Collects the backtracking errors of the development build. */
function watchErrors() {
  const errors: string[] = []
  const onError = (event: ErrorEvent) => errors.push(event.message)
  window.addEventListener('error', onError)
  return {
    errors,
    stop: () => window.removeEventListener('error', onError),
  }
}

const money = (value: unknown) => `$${String(value)}`

/** The console warnings of the grid that `fn` causes. */
async function warningsOf(fn: () => Promise<void>) {
  const found: string[] = []
  const original = console.warn
  console.warn = (...args: unknown[]) => found.push(args.map(String).join(' '))
  try {
    await fn()
  } finally {
    console.warn = original
  }
  return found.filter(text => text.includes('LatticeGrid'))
}

module('Grid | template form', function (hooks) {
  setupRenderingTest(hooks)

  test('the first render has the headers and the rows, in template order', async function () {
    const data = orders(5)
    await render(
      <template>
        <LatticeGrid @data={{data}} @label="Orders" @rowHeight={{32}} as |g|>
          <g.Column @id="id" @label="Order" />
          <g.Column @id="customer" @label="Customer" />
          <g.Column @id="total" @label="Total" @format={{money}} @align="end" />
        </LatticeGrid>
      </template>,
    )
    await grid().columnLabels().should.eql(['Order', 'Customer', 'Total'])
    await grid().columnCount().should.equal(3)
    // aria-rowcount 6: 5 rows and the header row.
    await grid().rowCount().should.equal(5)
    await grid().cell(1, 'customer').text().should.equal('Customer 1')
    // @format gives the text.
    await grid().cell(1, 'total').text().should.equal('$10')
    // The declarations render no element: the grid root is the first element.
    await grid().isFirstInParent().should.be.true()
    await a11yAuditChecked()
  })

  test('@field and @value read the data row', async function () {
    const data = orders(3)
    const doubled = (row: Order) => row.total * 2
    await render(
      <template>
        <LatticeGrid @data={{data}} @label="Orders" @rowHeight={{32}} as |g|>
          <g.Column @id="who" @label="Who" @field="customer" />
          <g.Column @id="double" @label="Double" @value={{doubled}} />
        </LatticeGrid>
      </template>,
    )
    await grid().cell(2, 'who').text().should.equal('Customer 2')
    await grid().cell(2, 'double').text().should.equal('40')
    await a11yAuditChecked()
  })

  test('a new @data array shows, with no setOptions call', async function () {
    class Model {
      @tracked rows = orders(2)
    }
    const model = new Model()
    await render(
      <template>
        <LatticeGrid @data={{model.rows}} @label="Orders" @rowHeight={{32}} as |g|>
          <g.Column @id="customer" @label="Customer" />
        </LatticeGrid>
      </template>,
    )
    await grid().rowCount().should.equal(2)
    model.rows = [...model.rows, { id: 'new', customer: 'Added', total: 0 }]
    await settled()
    await grid().rowCount().should.equal(3)
    await grid().cell(2, 'customer').text().should.equal('Added')
    await a11yAuditChecked()
  })

  test('@getRowId gives the row ID from the data row', async function () {
    const data = orders(2)
    const byId = (row: Order) => `order-${row.id}`
    await render(
      <template>
        <LatticeGrid @data={{data}} @getRowId={{byId}} @label="Orders" @rowHeight={{32}} as |g|>
          <g.Column @id="customer" @label="Customer" />
        </LatticeGrid>
      </template>,
    )
    await grid().renderedRowIds().should.eql(['order-o0', 'order-o1'])
    await a11yAuditChecked()
  })

  test('a <:cell> block renders the cell, with the value and the data row', async function () {
    const data = orders(3)
    await render(
      <template>
        <LatticeGrid @data={{data}} @label="Orders" @rowHeight={{32}} as |g|>
          <g.Column @id="customer" @label="Customer" />
          <g.Column @id="total" @label="Total">
            <:cell as |c|><strong class="total">{{c.text}} for {{c.data.customer}}</strong></:cell>
          </g.Column>
        </LatticeGrid>
      </template>,
    )
    await grid().cell(2, 'total').text().should.equal('20 for Customer 2')
    await grid().cell(2, 'total').contentTags().should.include('strong')
    // Only the column of the block renders it.
    for (const row of [0, 1, 2]) {
      await grid().cell(row, 'customer').contentTags().should.not.include('strong')
    }
    await a11yAuditChecked()
  })

  test('the <:cell> block of a full column renders again for a new row; a cheap one keeps its slot', async function (assert) {
    class Model {
      @tracked rows = orders(2)
    }
    const model = new Model()
    const byId = (row: Order) => row.id
    await render(
      <template>
        <LatticeGrid
          @data={{model.rows}}
          @getRowId={{byId}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <g.Column @id="customer" @label="Customer">
            <:cell as |c|><span class="full">{{c.text}}</span></:cell>
          </g.Column>
          <g.Column @id="total" @label="Total" @cellKind="cheap">
            <:cell as |c|><span class="cheap">{{c.text}}</span></:cell>
          </g.Column>
        </LatticeGrid>
      </template>,
    )
    const full = find('.lt-row[aria-rowindex="2"] .full')
    const cheap = find('.lt-row[aria-rowindex="2"] .cheap')
    model.rows = [{ id: 'x', customer: 'Other', total: 5 }, ...model.rows.slice(1)]
    await settled()
    const row = '.lt-row[aria-rowindex="2"]'
    assert.dom(`${row} .full`).hasText('Other')
    assert.dom(`${row} .cheap`).hasText('5')
    assert.notStrictEqual(find(`${row} .full`), full, 'a full cell is keyed by row ID')
    assert.strictEqual(find(`${row} .cheap`), cheap, 'a cheap cell reuses its element')
    await a11yAuditChecked()
  })

  test('a full block cell keeps the anchor of its slot: a new row renders the block again in it', async function (assert) {
    class Model {
      @tracked rows = orders(2)
    }
    const model = new Model()
    const byId = (row: Order) => row.id
    await render(
      <template>
        <LatticeGrid
          @data={{model.rows}}
          @getRowId={{byId}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <g.Column @id="customer" @label="Customer">
            <:cell as |c|><span class="full">{{c.text}}</span></:cell>
          </g.Column>
        </LatticeGrid>
      </template>,
    )
    const first = '.lt-body .lt-row[aria-rowindex="2"]'
    const second = '.lt-body .lt-row[aria-rowindex="3"]'
    const anchor = find(`${first} .lt-cell-block`)
    const block = find(`${first} .full`)

    model.rows = [{ id: 'x', customer: 'Other', total: 5 }, ...model.rows.slice(1)]
    await settled()
    assert.dom(`${first} .full`).hasText('Other')
    assert.notStrictEqual(find(`${first} .full`), block, 'the block renders again for the new row')
    assert.strictEqual(find(`${first} .lt-cell-block`), anchor, 'the anchor element stays')
    assert.dom(`${first} .full`).exists({ count: 1 }, 'the block of the old row is gone')

    model.rows = [...model.rows].reverse()
    await settled()
    assert.dom(`${first} .full`).hasText('Customer 1', 'a row that changes slot')
    assert.dom(`${second} .full`).hasText('Other')
    assert.dom(`${first} .full`).exists({ count: 1 })
    assert.dom(`${second} .full`).exists({ count: 1 })
    assert.strictEqual(find(`${first} .lt-cell-block`), anchor, 'the slot keeps its anchor')
    await a11yAuditChecked()
  })

  test('<:header> replaces the label, and <:headerEnd> comes after it', async function () {
    const data = orders(2)
    await render(
      <template>
        <LatticeGrid @data={{data}} @label="Orders" @rowHeight={{32}} as |g|>
          <g.Column @id="customer" @label="Customer">
            <:header as |h|><em>{{h.label}}!</em></:header>
          </g.Column>
          <g.Column @id="total" @label="Total">
            <:headerEnd as |h|><button type="button" class="menu">Menu of
                {{h.column.id}}</button></:headerEnd>
          </g.Column>
        </LatticeGrid>
      </template>,
    )
    await header('customer').labelText().should.equal('Customer!')
    await header('total').labelText().should.equal('Total')
    await header('total').slotText().should.equal('Menu of total')
    // A header with a control has a name.
    await header('total').name().should.equal('Total')
    await header('customer').slotText().should.be.null()
    await a11yAuditChecked()
  })

  test('a column that an {{#if}} adds takes its template place, and the sort and width stay', async function (assert) {
    class Model {
      @tracked showCustomer = false
    }
    const model = new Model()
    const data = orders(5)
    const watch = watchErrors()
    try {
      await render(
        <template>
          <LatticeGrid @data={{data}} @label="Orders" @rowHeight={{32}} as |g|>
            <g.Column @id="id" @label="Order" @size={{90}} />
            {{#if model.showCustomer}}
              <g.Column @id="customer" @label="Customer" />
            {{/if}}
            <g.Column @id="total" @label="Total" @sortable={{true}} @size={{120}} />
          </LatticeGrid>
        </template>,
      )
      await grid().columnIds().should.eql(['id', 'total'])
      await header('total').toggleSort()
      await header('total').sort().should.equal('descending')

      model.showCustomer = true
      await settled()
      // The template order.
      await grid().columnIds().should.eql(['id', 'customer', 'total'])
      // The sort and the width stay.
      await header('total').sort().should.equal('descending')
      await header('total').width().should.equal(120)
      await grid().cell(0, 'total').text().should.equal('40')

      model.showCustomer = false
      await settled()
      // A removed declaration removes its column.
      await grid().columnIds().should.eql(['id', 'total'])
    } finally {
      watch.stop()
    }
    assert.deepEqual(watch.errors, [], 'no backtracking error')
    await a11yAuditChecked()
  })

  test('two columns with one ID fail with a clear message', async function (assert) {
    const data = orders(2)
    const messages = await renderError(
      <template>
        <LatticeGrid @data={{data}} @label="Orders" @rowHeight={{32}} as |g|>
          <g.Column @id="customer" @label="Customer" />
          {{! eslint-disable-next-line ember/template-no-duplicate-id -- The test is about this error. }}
          <g.Column @id="customer" @label="Again" />
        </LatticeGrid>
      </template>,
    )
    assert.strictEqual(messages.length, 1, 'one error')
    assert.true(messages[0]?.includes('two columns have the ID "customer"'), messages[0])
  })

  test('@table and @data together fail', async function (assert) {
    const table = constructTable({ features, data: [], columns: [] })
    const data = orders(1)
    const messages = await renderError(
      <template><LatticeGrid @table={{table}} @data={{data}} @label="Orders" /></template>,
    )
    assert.strictEqual(messages.length, 1, 'one error')
    assert.true(messages[0]?.includes('give @table or @data, not both'), messages[0])
  })

  test('<g.ColumnGroup> gives a group header row', async function () {
    const data = orders(2)
    await render(
      <template>
        <LatticeGrid @data={{data}} @label="Orders" @rowHeight={{32}} as |g|>
          <g.Column @id="id" @label="Order" />
          <g.ColumnGroup @id="money" @label="Money" as |m|>
            <m.Column @id="total" @label="Total" />
            <m.Column @id="customer" @label="Customer">
              <:cell as |c|><i>{{c.text}}</i></:cell>
            </m.Column>
          </g.ColumnGroup>
        </LatticeGrid>
      </template>,
    )
    await grid().headerRowCount().should.equal(2)
    // The group spans its columns.
    await header('Money').colSpan().should.equal(2)
    await grid().columnIds().should.eql(['id', 'total', 'customer'])
    await grid().cell(0, 'customer').text().should.equal('Customer 0')
    await grid().cell(0, 'customer').contentTags().should.include('i')
    await a11yAuditChecked()
  })

  test('<g.SelectionColumn> and <g.RowNumberColumn> add the built-in columns', async function () {
    const data = orders(3)
    await render(
      <template>
        <LatticeGrid @data={{data}} @label="Orders" @rowHeight={{32}} as |g|>
          <g.RowNumberColumn />
          <g.SelectionColumn />
          <g.Column @id="customer" @label="Customer" />
        </LatticeGrid>
      </template>,
    )
    await grid().columnCount().should.equal(3)
    await grid().isMultiselectable().should.be.true()
    await grid().cell(1, '__lattice_row_number').role().should.equal('rowheader')
    await grid().cell(1, '__lattice_row_number').text().should.equal('2')
    await grid().rowCheckbox(1).should.deep.include({ checked: 'false' })
    await grid().toggleRowSelection(1)
    await grid().cell(1, 'customer').isSelected().should.be.true()
    await a11yAuditChecked()
  })

  test('@pinned and @hidden give the first pinning and visibility', async function () {
    const data = orders(2)
    await render(
      <template>
        <LatticeGrid @data={{data}} @label="Orders" @rowHeight={{32}} as |g|>
          <g.Column @id="customer" @label="Customer" />
          <g.Column @id="total" @label="Total" @hidden={{true}} />
          <g.Column @id="id" @label="Order" @pinned="start" />
        </LatticeGrid>
      </template>,
    )
    await grid().columnIds().should.eql(['id', 'customer'])
    await header('id').isPinned().should.equal('start')
    await a11yAuditChecked()
  })

  test('a built-in column takes @pinned and @hidden', async function () {
    const data = orders(2)
    await render(
      <template>
        <LatticeGrid @data={{data}} @label="Orders" @rowHeight={{32}} as |g|>
          <g.Column @id="customer" @label="Customer" />
          <g.RowNumberColumn @hidden={{true}} />
          <g.Column @id="id" @label="Order" @pinned="start" />
          <g.SelectionColumn @pinned="start" />
        </LatticeGrid>
      </template>,
    )
    // The template order.
    await grid().columnIds().should.eql(['id', '__lattice_select', 'customer'])
    await header('__lattice_select').isPinned().should.equal('start')
    await a11yAuditChecked()
  })

  test('@initialState, @state and @onStateChange', async function (assert) {
    const data = orders(5)
    class Model {
      @tracked state: GridState = { sorting: [{ id: 'total', desc: true }] }
    }
    const model = new Model()
    const seen: GridState[] = []
    const onStateChange = (state: GridState) => {
      seen.push(state)
      model.state = { sorting: state['sorting'] }
    }
    const initialState = { columnVisibility: { customer: false } }
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @label="Orders"
          @rowHeight={{32}}
          @initialState={{initialState}}
          @state={{model.state}}
          @onStateChange={{onStateChange}}
          as |g|
        >
          <g.Column @id="id" @label="Order" />
          <g.Column @id="customer" @label="Customer" />
          <g.Column @id="total" @label="Total" @sortable={{true}} />
        </LatticeGrid>
      </template>,
    )
    // @initialState hides a column.
    await grid().columnIds().should.eql(['id', 'total'])
    // @state gives the sort.
    await header('total').sort().should.equal('descending')
    await header('total').toggleSort()
    assert.strictEqual(seen.length, 1, 'a click calls @onStateChange')
    assert.deepEqual(seen[0]?.['sorting'], [{ id: 'total', desc: false }], 'the next sort')
    assert.deepEqual(seen[0]?.['columnVisibility'], { customer: false }, 'with the whole state')
    // The app state shows.
    await header('total').sort().should.equal('ascending')
    await grid().cell(0, 'total').text().should.equal('0')

    model.state = { sorting: [] }
    await settled()
    // The app can change the state.
    await header('total').sort().should.equal('none')
    await a11yAuditChecked()
  })

  test('sort and resize are opt-in on a column', async function () {
    const data = orders(3)
    await render(
      <template>
        <LatticeGrid @data={{data}} @label="Orders" @rowHeight={{32}} as |g|>
          <g.Column @id="customer" @label="Customer" />
          <g.Column @id="total" @label="Total" @sortable={{true}} @resizable={{true}} />
        </LatticeGrid>
      </template>,
    )
    await header('customer').toggleSort()
    await header('customer').ariaSort().should.be.null()
    await header('customer').hasResizeHandle().should.be.false()
    await header('total').hasResizeHandle().should.be.true()
    await a11yAuditChecked()
  })

  test('@tableOptions gives a table option that has no arg', async function () {
    const data = orders(3)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @tableOptions={{hash enableSorting=false}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <g.Column @id="total" @label="Total" @sortable={{true}} />
        </LatticeGrid>
      </template>,
    )
    await header('total').toggleSort()
    // The table option wins over the column.
    await header('total').ariaSort().should.be.null()
    await a11yAuditChecked()
  })

  test('<:columns> holds the declarations when the grid has other named blocks', async function () {
    const data = orders(2)
    await render(
      <template>
        <LatticeGrid @data={{data}} @label="Orders" @rowHeight={{32}}>
          <:columns as |g|>
            <g.Column @id="customer" @label="Customer">
              <:cell as |c|><b>{{c.text}}</b></:cell>
            </g.Column>
          </:columns>
          <:sideBar><aside aria-label="Tools">Tools</aside></:sideBar>
        </LatticeGrid>
      </template>,
    )
    await grid().columnIds().should.eql(['customer'])
    await grid().cell(0, 'customer').text().should.equal('Customer 0')
    await grid().cell(0, 'customer').contentTags().should.include('b')
    await createQuery(ember(), [], role('complementary', { name: 'Tools' })).should.readAs('Tools')
    await a11yAuditChecked()
  })

  test('with no declarations, the grid makes a column for each key', async function () {
    const data = orders(2)
    await render(
      <template><LatticeGrid @data={{data}} @label="Orders" @rowHeight={{32}} /></template>,
    )
    await rerender()
    await grid().columnLabels().should.eql(['Id', 'Customer', 'Total'])
    await a11yAuditChecked()
  })

  test('the template form and the engine form make the same grid', async function (assert) {
    const data = orders(4)
    await render(
      <template>
        <LatticeGrid @data={{data}} @label="Orders" @rowHeight={{32}} as |g|>
          <g.Column @id="id" @label="Order" @size={{80}} />
          <g.Column @id="total" @label="Total" @sortable={{true}} @align="end" />
        </LatticeGrid>
      </template>,
    )
    const template = await grid().rootMarkup()

    const table = constructTable({
      features,
      data,
      columns: [
        {
          id: 'id',
          header: 'Order',
          accessorKey: 'id',
          size: 80,
          enableSorting: false,
          enableResizing: false,
        },
        {
          id: 'total',
          header: 'Total',
          accessorKey: 'total',
          enableSorting: true,
          enableResizing: false,
          meta: { lattice: { align: 'end' } },
        },
      ],
    })
    await render(
      <template><LatticeGrid @table={{table}} @label="Orders" @rowHeight={{32}} /></template>,
    )
    const engine = await grid().rootMarkup()
    const ids = (html: string) => html.replace(/ember\d+|lt-\w+-\d+/g, '#')
    assert.strictEqual(ids(template), ids(engine))
  })

  test('in development, a column arg whose feature the grid does not have gives one warning', async function (assert) {
    const data = orders(3)
    const warnings = await warningsOf(async () => {
      await render(
        <template>
          <LatticeGrid @data={{data}} @label="Orders" @rowHeight={{32}} as |g|>
            <g.Column @id="customer" @label="Customer" @groupable={{true}} />
            <g.Column @id="total" @label="Total" @sortable={{true}} />
          </LatticeGrid>
        </template>,
      )
      await rerender()
    })
    const probe = async () => warn('LatticeGrid: probe', false, { id: 'test.probe' })
    const live = (await warningsOf(probe)).length === 1
    if (live) {
      assert.strictEqual(warnings.length, 1, warnings.join('\n'))
      assert.true(warnings[0]?.includes('@groupable'), 'the warning names the arg')
      assert.true(warnings[0]?.includes('columnGroupingFeature'), 'and the feature')
    } else {
      assert.deepEqual(warnings, [], 'a production Ember has no warning')
    }
    await a11yAuditChecked()
  })

  test('Glint checks @field and @value against the row type of @data', async function () {
    const data: Order[] = orders(2)
    const totalOf = (row: Order) => row.total
    await render(
      <template>
        <LatticeGrid @data={{data}} @label="Orders" @rowHeight={{32}} as |g|>
          <g.Column @id="customer" @label="Customer" @field="customer" />
          <g.Column @id="sum" @label="Sum" @value={{totalOf}} />
          {{! @glint-expect-error: "totl" is not a key of Order }}
          <g.Column @id="typo" @label="Typo" @field="totl" />
          <g.Column @id="total" @label="Total">
            <:cell as |c|>{{c.data.customer}}</:cell>
          </g.Column>
        </LatticeGrid>
      </template>,
    )
    await grid().cell(1, 'sum').text().should.equal('10')
    // A field that is not in the row gives no text.
    await grid().cell(1, 'typo').text().should.equal('')
    // c.data is an Order.
    await grid().cell(1, 'total').text().should.equal('Customer 1')
    await a11yAuditChecked()
  })
})
