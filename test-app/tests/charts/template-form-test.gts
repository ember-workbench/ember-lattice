// LatticeChart in the template form (ADR 0028, FR-11): `<c.Category>` gives the column of the
// x-axis, and each `<c.Series>` gives one series with its label and its color. The declarations
// render no element, and the chart reads them after its block.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { tracked } from '@glimmer/tracking'
import { render, settled, getRootElement } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { renderError } from '../helpers/render-error.gts'
import './solid.css'
import { LatticeChart } from '@ember-lattice/charts'
import { ChartHarness } from '@ember-lattice/test-support'
import { LatticeGrid } from '@ember-lattice/ember'
import SalesColumns from 'test-app/charts/sales-columns'
import { SALES, features, salesId } from 'test-app/charts/fixtures'

/** The computed value of a CSS color, as the browser gives the fill of a shape. */
function colorOf(css: string): string {
  const probe = document.createElement('span')
  probe.style.color = css
  getRootElement().append(probe)
  const color = getComputedStyle(probe).color
  probe.remove()
  return color
}

/** Collects the backtracking errors of the development build. */
function watchErrors() {
  const errors: string[] = []
  const onError = (event: ErrorEvent) => errors.push(event.message)
  window.addEventListener('error', onError)
  return { errors, stop: () => window.removeEventListener('error', onError) }
}

module('Charts | LatticeChart | template form', function (hooks) {
  setupRenderingTest(hooks)

  test('a series with @label and @color: one bar series, "Revenue", in --chart-3', async function (assert) {
    await render(
      <template>
        <LatticeGrid
          @data={{SALES}}
          @getRowId={{salesId}}
          @features={{features}}
          @label="Monthly sales"
          @rowHeight={{32}}
        >
          <:columns as |g|><SalesColumns @g={{g}} /></:columns>
          <:toolbar as |grid|>
            <div class="solid">
              <LatticeChart @table={{grid.table}} @type="bar" @label="Revenue" as |c|>
                <c.Category @column="month" />
                <c.Series @column="sales" @label="Revenue" @color="var(--chart-3)" />
              </LatticeChart>
            </div>
          </:toolbar>
        </LatticeGrid>
      </template>,
    )
    const chart = ChartHarness.named(ember(), 'Revenue')
    // The declarations render no element.
    await chart.isFirstInParent().should.be.true()
    await chart.seriesCount('bar').should.equal(1)
    // The series name is @label.
    await chart.series().should.eql(['Revenue'])
    await chart.description().should.equal('Bar chart of Revenue by Month, 4 points.')
    await chart.xTicks().should.eql(['Jan', 'Feb', 'Mar', 'Apr'])
    assert.notStrictEqual(colorOf('var(--chart-3)'), colorOf('var(--chart-1)'))
    // The bars use @color.
    await chart.seriesColors().should.eql([colorOf('var(--chart-3)')])
    await a11yAuditChecked()
  })

  test('with no @label and no @color, a series is the same as in @columns', async function () {
    const columns = ['sales', 'cost']
    await render(
      <template>
        <LatticeGrid
          @data={{SALES}}
          @getRowId={{salesId}}
          @features={{features}}
          @label="Monthly sales"
          @rowHeight={{32}}
        >
          <:columns as |g|><SalesColumns @g={{g}} /></:columns>
          <:toolbar as |grid|>
            <div class="solid">
              <LatticeChart
                @table={{grid.table}}
                @columns={{columns}}
                @type="line"
                @label="Engine"
              />
              <LatticeChart @table={{grid.table}} @type="line" @label="Declared" as |c|>
                <c.Series @column="sales" />
                <c.Series @column="cost" />
              </LatticeChart>
            </div>
          </:toolbar>
        </LatticeGrid>
      </template>,
    )
    const engine = ChartHarness.named(ember(), 'Engine')
    const declared = ChartHarness.named(ember(), 'Declared')
    // The column headers.
    await declared.series().should.eql(['Sales', 'Cost'])
    // The first other column.
    await declared.categories().should.eql(await engine.categories())
    await declared.values().should.eql(await engine.values())
    await declared.seriesColors().should.eql(await engine.seriesColors())
    await declared.seriesColors().should.eql([colorOf('var(--chart-1)'), colorOf('var(--chart-2)')])
    await declared.seriesCount('line').should.equal(2)
    await a11yAuditChecked()
  })

  test('<c.Category> sets the column of the x-axis', async function () {
    await render(
      <template>
        <LatticeGrid
          @data={{SALES}}
          @getRowId={{salesId}}
          @features={{features}}
          @label="Monthly sales"
          @rowHeight={{32}}
        >
          <:columns as |g|><SalesColumns @g={{g}} /></:columns>
          <:toolbar as |grid|>
            <div class="solid">
              <LatticeChart @table={{grid.table}} @type="area" @label="Cost by sales" as |c|>
                <c.Series @column="cost" />
                <c.Category @column="sales" />
              </LatticeChart>
            </div>
          </:toolbar>
        </LatticeGrid>
      </template>,
    )
    const chart = ChartHarness.named(ember(), 'Cost by sales')
    await chart.categories().should.eql(['186', '305', '237', '73'])
    await chart.description().should.equal('Area chart of Cost by Sales, 4 points.')
    await a11yAuditChecked()
  })

  test('a series in an {{#if}} takes its template place, with no backtracking error', async function (assert) {
    class Model {
      @tracked showSales = false
    }
    const model = new Model()
    const watch = watchErrors()
    try {
      await render(
        <template>
          <LatticeGrid
            @data={{SALES}}
            @getRowId={{salesId}}
            @features={{features}}
            @label="Monthly sales"
            @rowHeight={{32}}
          >
            <:columns as |g|><SalesColumns @g={{g}} /></:columns>
            <:toolbar as |grid|>
              <div class="solid">
                <LatticeChart @table={{grid.table}} @type="bar" @label="Sales" as |c|>
                  <c.Category @column="month" />
                  {{#if model.showSales}}
                    <c.Series @column="sales" @label="Sales" />
                  {{/if}}
                  <c.Series @column="cost" @label="Cost" />
                </LatticeChart>
              </div>
            </:toolbar>
          </LatticeGrid>
        </template>,
      )
      const chart = ChartHarness.named(ember(), 'Sales')
      await chart.series().should.eql(['Cost'])
      model.showSales = true
      await settled()
      // The template order.
      await chart.series().should.eql(['Sales', 'Cost'])
      await chart.seriesCount('bar').should.equal(2)
      model.showSales = false
      await settled()
      // A removed declaration removes its series.
      await chart.series().should.eql(['Cost'])
    } finally {
      watch.stop()
    }
    assert.deepEqual(watch.errors, [], 'no backtracking error')
    await a11yAuditChecked()
  })

  test('@columns and <c.Series> together fail', async function (assert) {
    const columns = ['sales']
    const messages = await renderError(
      <template>
        <LatticeGrid
          @data={{SALES}}
          @getRowId={{salesId}}
          @features={{features}}
          @label="Monthly sales"
          @rowHeight={{32}}
        >
          <:columns as |g|><SalesColumns @g={{g}} /></:columns>
          <:toolbar as |grid|>
            <LatticeChart
              @table={{grid.table}}
              @columns={{columns}}
              @type="bar"
              @label="Sales"
              as |c|
            >
              <c.Series @column="cost" />
            </LatticeChart>
          </:toolbar>
        </LatticeGrid>
      </template>,
    )
    assert.strictEqual(messages.length, 1, 'one error')
    assert.true(messages[0]?.includes('give @columns or <c.Series>'), messages[0])
  })

  test('@category and <c.Category> together fail', async function (assert) {
    const messages = await renderError(
      <template>
        <LatticeGrid
          @data={{SALES}}
          @getRowId={{salesId}}
          @features={{features}}
          @label="Monthly sales"
          @rowHeight={{32}}
        >
          <:columns as |g|><SalesColumns @g={{g}} /></:columns>
          <:toolbar as |grid|>
            <LatticeChart @table={{grid.table}} @category="month" @type="bar" @label="Sales" as |c|>
              <c.Category @column="month" />
              <c.Series @column="cost" />
            </LatticeChart>
          </:toolbar>
        </LatticeGrid>
      </template>,
    )
    assert.strictEqual(messages.length, 1, 'one error')
    assert.true(messages[0]?.includes('give @category or <c.Category>'), messages[0])
  })

  test('two series of one column fail with a clear message', async function (assert) {
    const messages = await renderError(
      <template>
        <LatticeGrid
          @data={{SALES}}
          @getRowId={{salesId}}
          @features={{features}}
          @label="Monthly sales"
          @rowHeight={{32}}
        >
          <:columns as |g|><SalesColumns @g={{g}} /></:columns>
          <:toolbar as |grid|>
            <LatticeChart @table={{grid.table}} @type="bar" @label="Sales" as |c|>
              <c.Series @column="cost" />
              <c.Series @column="cost" @label="Again" />
            </LatticeChart>
          </:toolbar>
        </LatticeGrid>
      </template>,
    )
    assert.strictEqual(messages.length, 1, 'one error')
    assert.true(messages[0]?.includes('two series have the column "cost"'), messages[0])
  })
})

module('Charts | LatticeChart | template form with @data', function (hooks) {
  setupRenderingTest(hooks)

  test('@data: the chart draws the rows, as a chart of a table with the same columns', async function () {
    await render(
      <template>
        <LatticeGrid
          @data={{SALES}}
          @getRowId={{salesId}}
          @features={{features}}
          @label="Monthly sales"
          @rowHeight={{32}}
        >
          <:columns as |g|><SalesColumns @g={{g}} /></:columns>
          <:toolbar as |grid|>
            <div class="solid">
              <LatticeChart @table={{grid.table}} @type="bar" @label="Table" as |c|>
                <c.Category @column="month" />
                <c.Series @column="sales" />
                <c.Series @column="cost" />
              </LatticeChart>
              <LatticeChart @data={{SALES}} @type="bar" @label="Rows" as |c|>
                <c.Category @column="month" @label="Month" />
                <c.Series @column="sales" @label="Sales" />
                <c.Series @column="cost" @label="Cost" />
              </LatticeChart>
            </div>
          </:toolbar>
        </LatticeGrid>
      </template>,
    )
    const fromTable = ChartHarness.named(ember(), 'Table')
    const fromRows = ChartHarness.named(ember(), 'Rows')
    await fromRows.series().should.eql(['Sales', 'Cost'])
    await fromRows.categories().should.eql(await fromTable.categories())
    await fromRows.values().should.eql(await fromTable.values())
    await fromRows.seriesColors().should.eql(await fromTable.seriesColors())
    await fromRows.description().should.equal('Bar chart of Sales and Cost by Month, 4 points.')
    await a11yAuditChecked()
  })

  test('@data: with no <c.Category>, the category is the first other key of a row', async function () {
    await render(
      <template>
        <div class="solid">
          <LatticeChart @data={{SALES}} @type="line" @label="Sales" as |c|>
            <c.Series @column="sales" @label="Sales" />
          </LatticeChart>
        </div>
      </template>,
    )
    const chart = ChartHarness.named(ember(), 'Sales')
    await chart.categories().should.eql(['Jan', 'Feb', 'Mar', 'Apr'])
    await chart.description().should.equal('Line chart of Sales by month, 4 points.')
    await a11yAuditChecked()
  })

  test('@data: a new array shows', async function () {
    class Model {
      @tracked rows = SALES.slice(0, 2)
    }
    const model = new Model()
    await render(
      <template>
        <div class="solid">
          <LatticeChart @data={{model.rows}} @type="bar" @label="Sales" as |c|>
            <c.Category @column="month" @label="Month" />
            <c.Series @column="sales" @label="Sales" />
          </LatticeChart>
        </div>
      </template>,
    )
    const chart = ChartHarness.named(ember(), 'Sales')
    await chart.categories().should.eql(['Jan', 'Feb'])
    model.rows = SALES
    await settled()
    await chart.categories().should.eql(['Jan', 'Feb', 'Mar', 'Apr'])
    await a11yAuditChecked()
  })

  test('@table and @data together fail', async function (assert) {
    const messages = await renderError(
      <template>
        <LatticeGrid
          @data={{SALES}}
          @getRowId={{salesId}}
          @features={{features}}
          @label="Monthly sales"
          @rowHeight={{32}}
        >
          <:columns as |g|><SalesColumns @g={{g}} /></:columns>
          <:toolbar as |grid|>
            <LatticeChart @table={{grid.table}} @data={{SALES}} @type="bar" @label="Sales" as |c|>
              <c.Series @column="cost" />
            </LatticeChart>
          </:toolbar>
        </LatticeGrid>
      </template>,
    )
    assert.strictEqual(messages.length, 1, 'one error')
    assert.true(messages[0]?.includes('give @table or @data, not both'), messages[0])
  })

  test('no @table and no @data fails', async function (assert) {
    const messages = await renderError(
      <template>
        <LatticeChart @type="bar" @label="Sales" as |c|>
          <c.Series @column="cost" />
        </LatticeChart>
      </template>,
    )
    assert.strictEqual(messages.length, 1, 'one error')
    assert.true(messages[0]?.includes('give @table or @data'), messages[0])
  })

  test('a column ID that is not a CSS name keeps its color, its values and its name', async function () {
    const rows = [
      { id: 'a', month: 'Jan', 'Net sales': 4, 'cost.total': 2 },
      { id: 'b', month: 'Feb', 'Net sales': 8, 'cost.total': 3 },
    ]
    const columns = ['Net sales', 'cost.total']
    await render(
      <template>
        <div class="solid">
          <LatticeChart @data={{rows}} @columns={{columns}} @type="bar" @label="Names" />
        </div>
      </template>,
    )
    const chart = ChartHarness.named(ember(), 'Names')
    await chart.series().should.eql(columns)
    await chart.values().should.eql([
      ['4', '2'],
      ['8', '3'],
    ])
    await chart.categories().should.eql(['a', 'b'])
    await chart.barCount().should.equal(4)
    await chart.seriesColors().should.eql([colorOf('var(--chart-1)'), colorOf('var(--chart-2)')])
    await a11yAuditChecked()
  })
})
