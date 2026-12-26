// Faults of the filter UI that had no test: typing one key at a time, a filter that the app
// removes, a filter UI that opens again, `Date` values, and matches that go.
// The engine form: each test gives the engine table to one component.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { clearRender, render, settled, typeIn } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { constructTable } from '@ember-lattice/core'
import {
  AdvancedFilterBuilder,
  ColumnMenu,
  FindModel,
  FloatingFilter,
  MultiFilter,
  SetFilter,
  SideBar,
  TextFilter,
  advancedFilter,
  groupKeysFilter,
  setAdvancedFilter,
} from '@ember-lattice/ui'
import type { FilterNode } from '@ember-lattice/protocol'
import {
  AdvancedFilterHarness,
  ConditionFilterHarness,
  FloatingFilterHarness,
  MultiFilterHarness,
  SetFilterHarness,
} from '@ember-lattice/test-support'
import ListStyles from 'test-app/list/list-styles'
import { features, makeOrders } from 'test-app/ui/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { setupPageSurface } from './page-surface.ts'

module('UI | faults', function (hooks) {
  setupRenderingTest(hooks)
  setupPageSurface(hooks)

  test('the floating filter keeps the text while the user types', async function (assert) {
    const table = makeOrders(10)
    const customer = table.getColumn('customer')!
    const amount = table.getColumn('amount')!
    await render(
      <template>
        <FloatingFilter @column={{customer}} class="customer" />
        <FloatingFilter @column={{amount}} class="amount" />
      </template>,
    )
    await typeIn('.customer', 'a b')
    assert.dom('.customer').hasValue('a b')
    assert.deepEqual(customer.getFilterValue(), {
      column: 'customer',
      op: 'contains',
      value: 'a b',
    })
    await typeIn('.amount', '>= 1.5')
    assert.dom('.amount').hasValue('>= 1.5')
    assert.deepEqual(amount.getFilterValue(), { column: 'amount', op: 'gte', value: 1.5 })
    await FloatingFilterHarness.named(ember(), 'Amount').enter('>= ')
    assert.dom('.amount').hasValue('>= ', 'the op stays while the user changes the number')
    assert.strictEqual(amount.getFilterValue(), undefined)
    amount.setFilterValue({ column: 'amount', op: 'eq', value: 30 })
    customer.setFilterValue(undefined)
    await settled()
    assert.strictEqual(await FloatingFilterHarness.named(ember(), 'Amount').value(), '= 30')
    assert.dom('.customer').hasValue('')
    amount.setFilterValue(undefined)
    await settled()
    assert.dom('.amount').hasValue('', 'the old text does not come back')
    await a11yAuditChecked()
  })

  test('a condition filter shows that the app removed or changed the filter', async function (assert) {
    const table = makeOrders(10)
    const column = table.getColumn('customer')!
    await render(<template><TextFilter @column={{column}} /></template>)
    const filter = ConditionFilterHarness.named(ember(), 'Customer')
    await filter.enter('b')
    column.setFilterValue(undefined)
    await settled()
    assert.dom('.lt-filter-value').hasValue('', 'the app removed the filter')
    column.setFilterValue({ column: 'customer', op: 'contains', value: 'e' })
    await settled()
    assert.dom('.lt-filter-value').hasValue('e')
    await a11yAuditChecked()
  })

  test('a multi filter that opens again shows its two parts and keeps them', async function (assert) {
    const table = makeOrders(12)
    const column = table.getColumn('city')!
    const show = () =>
      render(
        <template>
          <ListStyles />
          <MultiFilter @column={{column}} />
        </template>,
      )
    await show()
    await MultiFilterHarness.named(ember(), 'City').condition().enter('o')
    await MultiFilterHarness.named(ember(), 'City').set().toggle('Paris')
    const before = column.getFilterValue()
    await clearRender()
    await show()
    assert.dom('.lt-filter-value').hasValue('o')
    await MultiFilterHarness.named(ember(), 'City').condition().enter('os')
    assert.deepEqual(column.getFilterValue(), {
      op: 'and',
      nodes: [
        { column: 'city', op: 'contains', value: 'os' },
        (before as { nodes: unknown[] }).nodes[1],
      ],
    })
    await a11yAuditChecked()
  })

  test('an advanced filter builder that opens again shows the filter of the table', async function (assert) {
    const table = makeOrders(12)
    const node: FilterNode = {
      op: 'or',
      nodes: [
        { op: 'not', node: { column: 'customer', op: 'contains', value: 'a' } },
        {
          op: 'and',
          nodes: [
            { column: 'amount', op: 'between', value: [10, 20] },
            { column: 'city', op: 'blank' },
          ],
        },
      ],
    }
    setAdvancedFilter(table, node)
    await render(<template><AdvancedFilterBuilder @table={{table}} /></template>)
    await new AdvancedFilterHarness(ember()).apply()
    assert.deepEqual(advancedFilter(table), node)
    await a11yAuditChecked()
  })

  test('the set filter and the filter function take Date values', async function (assert) {
    interface Visit {
      id: string
      at: Date | null
    }
    const day = (n: number) => new Date(Date.UTC(2024, 0, n))
    const data: Visit[] = [
      { id: 'a', at: day(1) },
      { id: 'b', at: day(2) },
      { id: 'c', at: new Date(NaN) },
    ]
    const table = constructTable({
      features,
      data,
      columns: [{ id: 'at', header: 'At', accessorKey: 'at', filterFn: 'node' as const }],
      getRowId: (row: Visit) => row.id,
    })
    const column = table.getColumn('at')!
    await render(
      <template>
        <ListStyles />
        <SetFilter @column={{column}} />
      </template>,
    )
    await SetFilterHarness.named(ember(), 'At').toggle(day(1).toISOString())
    assert.deepEqual(
      table.getRowModel().rows.map(r => r.id),
      ['b', 'c'],
    )
    column.setFilterValue({ column: 'at', op: 'blank' })
    assert.deepEqual(
      table.getRowModel().rows.map(r => r.id),
      ['c'],
      'an invalid date is a blank',
    )
    await a11yAuditChecked()
  })

  test('the find model stays on a match when the matches go', function (assert) {
    const table = makeOrders(10)
    const find = new FindModel(table)
    find.query = 'ada'
    find.next()
    assert.strictEqual(find.position, 2)
    table.setOptions(old => ({ ...old, data: old.data.slice(0, 3) }))
    assert.strictEqual(find.count, 1)
    assert.strictEqual(find.position, 1)
    assert.deepEqual(find.current, { rowId: 'o0', columnId: 'customer' })
  })

  test('a column that cannot filter has no filter UI', async function (assert) {
    const table = constructTable({
      features,
      data: [{ name: 'Ada' }],
      columns: [
        { id: 'name', header: 'Name', accessorKey: 'name' as const, filterFn: 'node' as const },
        { id: 'actions', header: 'Actions', enableHiding: true },
      ],
    })
    const actions = table.getColumn('actions')!
    await render(
      <template>
        <SideBar @table={{table}} @defaultPanel="filters" />
        <ColumnMenu @column={{actions}} />
      </template>,
    )
    assert.dom('.lt-condition-filter').exists({ count: 1 })
    await a11yAuditChecked()
  })

  test('the group key paths follow the grouping', function (assert) {
    const table = makeOrders(10, { grouping: ['city', 'customer'] })
    const writes: unknown[] = []
    const column = { ...table.getColumn('city')!, setFilterValue: (v: unknown) => writes.push(v) }
    const source = {
      atoms: table.atoms,
      optionsStore: table.optionsStore,
      getAllColumns: () => table.getAllColumns(),
      getAllLeafColumns: () => table.getAllLeafColumns(),
      getRowModel: () => table.getRowModel(),
      getCoreRowModel: () => table.getCoreRowModel(),
      getColumn: () => column,
    }
    const keys = groupKeysFilter(source, 'group')
    keys.setFilter('customer', { column: 'customer', op: 'eq', value: 'Ben' })
    assert.deepEqual(writes.at(-1), [
      ['Paris', 'Ben'],
      ['Lima', 'Ben'],
    ])
    table.setGrouping(['customer', 'city'])
    assert.deepEqual(writes.at(-1), [['Ben']])
    keys.destroy()
    table.setGrouping([])
    assert.strictEqual(writes.length, 2, 'no write after destroy')
  })
})
