// LatticeGrid: flex widths, auto-size and auto-generated columns (contract section 11, ADR 0019).
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { doubleClick, find, render, settled, triggerEvent, waitUntil } from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid, autoColumns } from '@ember-lattice/ember'
import {
  columnResizingFeature,
  columnSizingFeature,
  constructTable,
  emberReactivityBindings,
  tableFeatures,
} from '@ember-lattice/core'

const features = tableFeatures({
  coreReactivityFeature: emberReactivityBindings(),
  columnSizingFeature,
  columnResizingFeature,
})

interface Item {
  name: string
  note: string
}

const items: Item[] = [
  { name: 'A', note: 'short' },
  { name: 'B', note: 'a much longer note that needs a wide column to show' },
]

function flexTable() {
  return constructTable({
    features,
    columns: [
      { id: 'name', header: 'Name', accessorKey: 'name', size: 100 },
      { id: 'one', header: 'One', accessorFn: () => '1', flex: 1 },
      { id: 'two', header: 'Two', accessorFn: () => '2', flex: 3 },
    ],
    data: items,
  })
}

/** The `@table` of a grid: an app that makes a new table when its data changes. */
class Source {
  @tracked table = flexTable()
}

const header = (id: string) => `.lt-header-cell[data-column-id="${id}"]`
const width = (id: string) => (find(header(id)) as HTMLElement).offsetWidth
const free = () => find('.lt-scroller')!.clientWidth - 100
const fills = () => Math.abs(width('one') + width('two') - free()) <= 1

module('Grid | column sizing', function (hooks) {
  setupRenderingTest(hooks)

  test('flex columns share the free width, and again when the grid width changes', async function (assert) {
    const table = flexTable()
    await render(
      <template>
        <div style="block-size: 200px">
          <LatticeGrid @table={{table}} @label="Flex" @rowHeight={{32}} />
        </div>
      </template>,
    )
    await waitUntil(() => Math.abs(width('one') + width('two') - free()) <= 1)
    assert.true(Math.abs(width('two') - 3 * width('one')) <= 3, 'one to three')
    const before = free()
    // The test CSS gives the grid root 600 px; an inline style wins.
    ;(find('.lt-grid-root') as HTMLElement).style.inlineSize = '800px'
    await waitUntil(() => free() > before && Math.abs(width('one') + width('two') - free()) <= 1, {
      timeout: 3000,
    })
    assert.true(width('one') > 150, `the flex columns grow (${width('one')})`)
    await a11yAuditChecked()
  })

  test('a resize of a flex column takes it out of flex; the others share the rest', async function (assert) {
    const table = flexTable()
    await render(
      <template>
        <div style="inline-size: 600px; block-size: 200px">
          <LatticeGrid @table={{table}} @label="Flex" @rowHeight={{32}} />
        </div>
      </template>,
    )
    await waitUntil(() => Math.abs(width('one') + width('two') - free()) <= 1)
    const handle = `${header('one')} .lt-resize-handle`
    const ratio = find(header('one'))!.getBoundingClientRect().width / width('one')
    const start = width('one')
    const x = find(handle)!.getBoundingClientRect().left
    await triggerEvent(handle, 'pointerdown', { pointerId: 1, button: 0, clientX: x })
    await triggerEvent(document, 'pointermove', { pointerId: 1, clientX: x + 40 * ratio })
    await triggerEvent(document, 'pointerup', { pointerId: 1, clientX: x + 40 * ratio })
    await waitUntil(() => Math.abs(width('one') + width('two') - free()) <= 1)
    assert.strictEqual(width('one'), start + 40, 'the resized column keeps its size')
    assert.strictEqual(width('two'), free() - start - 40, 'the other flex column takes the rest')
    await a11yAuditChecked()
  })

  test('a new table at the same width gets a flex pass', async function (assert) {
    // An app makes a new table when its data changes. The grid width stays the same, so only the
    // new table can start the flex pass.
    const source = new Source()
    await render(
      <template>
        <div style="inline-size: 600px; block-size: 200px">
          <LatticeGrid @table={{source.table}} @label="Flex" @rowHeight={{32}} />
        </div>
      </template>,
    )
    await waitUntil(fills)
    const before = free()
    source.table = flexTable()
    await settled()
    // The wait gives the grid time; the assert names the widths.
    await waitUntil(fills, { timeout: 2000 }).catch(() => undefined)
    assert.strictEqual(free(), before, 'the grid width stays the same')
    assert.true(
      fills(),
      `the flex columns of the new table fill the free width (${width('one')} + ${width('two')} for ${free()})`,
    )
    assert.true(Math.abs(width('two') - 3 * width('one')) <= 3, 'one to three')
    await a11yAuditChecked()
  })

  test('a resize of a flex column does not take the column of a new table out of flex', async function (assert) {
    // The resized size is in the sizes of the old table. The new table has its own sizes, so all
    // its flex columns share the free width. The old table keeps its resized column.
    const source = new Source()
    const first = source.table
    await render(
      <template>
        <div style="inline-size: 600px; block-size: 200px">
          <LatticeGrid @table={{source.table}} @label="Flex" @rowHeight={{32}} />
        </div>
      </template>,
    )
    await waitUntil(fills)
    const handle = `${header('one')} .lt-resize-handle`
    const ratio = find(header('one'))!.getBoundingClientRect().width / width('one')
    const start = width('one')
    const x = find(handle)!.getBoundingClientRect().left
    await triggerEvent(handle, 'pointerdown', { pointerId: 1, button: 0, clientX: x })
    await triggerEvent(document, 'pointermove', { pointerId: 1, clientX: x + 40 * ratio })
    await triggerEvent(document, 'pointerup', { pointerId: 1, clientX: x + 40 * ratio })
    await waitUntil(() => fills() && width('one') === start + 40)
    source.table = flexTable()
    await settled()
    const shared = () => fills() && Math.abs(width('two') - 3 * width('one')) <= 3
    await waitUntil(shared, { timeout: 2000 }).catch(() => undefined)
    assert.true(fills(), `the flex columns fill the free width (${width('one')} + ${width('two')})`)
    assert.true(
      Math.abs(width('two') - 3 * width('one')) <= 3,
      `one to three again (${width('one')} and ${width('two')})`,
    )
    source.table = first
    await settled()
    assert.strictEqual(width('one'), start + 40, 'the first table keeps the resized size')
    assert.true(fills(), 'the other flex column of the first table takes the rest')
    await a11yAuditChecked()
  })

  test('a double click on the separator sizes the column to its content', async function (assert) {
    const table = constructTable({
      features,
      columns: [
        { id: 'name', header: 'Name', accessorKey: 'name', size: 300 },
        { id: 'note', header: 'Note', accessorKey: 'note', size: 60 },
      ],
      data: items,
    })
    const host = LatticeGrid.stateHost()
    await render(
      <template>
        <div style="inline-size: 900px; block-size: 200px">
          <LatticeGrid @table={{table}} @label="Auto" @rowHeight={{32}} @stateHost={{host}} />
        </div>
      </template>,
    )
    await doubleClick(`${header('note')} .lt-resize-handle`)
    const note = width('note')
    assert.true(note > 200, `the column grows to the long note (${note})`)
    const cell = find('.lt-body .lt-row[aria-rowindex="3"] > [data-column-id="note"]')!
    assert.true(cell.scrollWidth <= cell.clientWidth, 'the text fits')
    host.autoSizeColumns(['name'])
    await waitUntil(() => width('name') < 300)
    assert.true(width('name') < 120, `the name column shrinks (${width('name')})`)
    await a11yAuditChecked()
  })

  test('after an auto-size frees width again, the flex columns share it', async function (assert) {
    // The Lattice/Grid/Columns/Auto-size and flex story: the fixed columns grow past the grid
    // width, then an auto-size shrinks one of them. The flex columns must take the free width.
    const table = constructTable({
      features,
      columns: [
        { id: 'name', header: 'Name', accessorKey: 'name', size: 240 },
        { id: 'note', header: 'Note', accessorKey: 'note', size: 60 },
        { id: 'one', header: 'One', accessorFn: () => '1', flex: 1 },
        { id: 'two', header: 'Two', accessorFn: () => '2', flex: 3 },
      ],
      data: items,
    })
    const host = LatticeGrid.stateHost()
    await render(
      <template>
        <div style="inline-size: 600px; block-size: 200px">
          <LatticeGrid @table={{table}} @label="Flex" @rowHeight={{32}} @stateHost={{host}} />
        </div>
      </template>,
    )
    const rest = () => find('.lt-scroller')!.clientWidth - width('name') - width('note')
    const fills = () => Math.abs(width('one') + width('two') - rest()) <= 1
    await waitUntil(fills)
    await doubleClick(`${header('note')} .lt-resize-handle`)
    await waitUntil(() => width('note') > 200)
    host.autoSizeColumns(['name'])
    await waitUntil(() => width('name') < 120)
    // The wait gives the grid time; the assert names the widths.
    await waitUntil(fills, { timeout: 2000 }).catch(() => undefined)
    assert.true(
      fills(),
      `the flex columns fill the rest of the row (${width('one')} + ${width('two')} for ${rest()})`,
    )
    assert.true(Math.abs(width('two') - 3 * width('one')) <= 3, 'still one to three')
    await a11yAuditChecked()
  })

  test('a table with no columns gets a column for each key of the first rows', async function (assert) {
    const table = constructTable({
      features,
      columns: [],
      data: [
        { city: 'Oslo', people: 709000 },
        { city: 'Bergen', people: 285000, river: false },
      ],
    })
    await render(<template><LatticeGrid @table={{table}} @label="Cities" /></template>)
    await waitUntil(() => find('.lt-header-cell[data-column-id="river"]'))
    assert.dom('.lt-header-cell').exists({ count: 3 })
    assert.dom('.lt-header-cell[data-column-id="city"]').hasText('City')
    assert.dom('.lt-body .lt-row[aria-rowindex="2"] > [data-column-id="people"]').hasText('709000')
    await a11yAuditChecked()
  })

  test('a table with no columns and no rows gets columns when its first rows arrive', async function (assert) {
    const table = constructTable({ features, columns: [], data: [] as Array<{ city: string }> })
    await render(<template><LatticeGrid @table={{table}} @label="Later" /></template>)
    assert.dom('.lt-header-cell').doesNotExist('no rows, no columns')
    table.setOptions(old => ({ ...old, data: [{ city: 'Oslo' }] }))
    await waitUntil(() => find('.lt-header-cell[data-column-id="city"]'), { timeout: 3000 })
    assert.dom('.lt-body .lt-row[aria-rowindex="2"] > [data-column-id="city"]').hasText('Oslo')
    await a11yAuditChecked()
  })

  test('autoColumns gives a column type to a key whose first value fits it', function (assert) {
    const number = {
      name: 'number',
      isValue: (v: unknown): v is number => Number.isFinite(v),
      format: (v: unknown) => String(v),
    }
    const text = {
      name: 'text',
      isValue: (v: unknown): v is string => v === String(v),
      format: String,
    }
    const columns = autoColumns([{ id: 'a1', total: 3, owner_name: null }], {
      types: [number, text],
    })
    assert.deepEqual(
      columns.map(c => [c.id, c.header, c.meta?.columnType?.name]),
      [
        ['id', 'Id', 'text'],
        ['total', 'Total', 'number'],
        ['owner_name', 'Owner name', undefined],
      ],
    )
  })
})
