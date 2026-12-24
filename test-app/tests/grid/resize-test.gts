// LatticeGrid: column resize by a pointer drag on the separator, and by the keyboard.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { click, find, focus, render, triggerEvent, triggerKeyEvent } from '@ember/test-helpers'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import {
  columnSizingFeature,
  constructTable,
  emberReactivityBindings,
  tableFeatures,
} from '@ember-lattice/core'
import { LatticeGrid } from '@ember-lattice/ember'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'
import { demoTable } from 'test-app/grid/table-of'

const HANDLE = '.lt-header-cell[data-column-id="c1"] .lt-resize-handle'
const HEADER = '.lt-header-cell[data-column-id="c1"]'

module('Grid | column resize', function (hooks) {
  setupRenderingTest(hooks)

  for (const dir of ['ltr', 'rtl'] as const) {
    test(`[${dir}] a pointer drag on the separator resizes the column`, async function (assert) {
      const data = demoRows(10)
      const host = LatticeGrid.stateHost()
      await render(
        <template>
          <LatticeGrid
            @data={{data}}
            @getRowId={{demoRowId}}
            @stateHost={{host}}
            @label="Orders"
            @rowHeight={{32}}
            dir={{dir}}
            as |g|
          >
            <DemoColumns @g={{g}} @count={{3}} />
          </LatticeGrid>
        </template>,
      )
      const table = demoTable(host)
      assert
        .dom(HANDLE)
        .hasAttribute('role', 'separator')
        .hasAria('orientation', 'vertical')
        .hasAria('valuenow', '100')
        .hasAria('label', 'Resize Column 1')
      // The test container is scaled: a CSS px is this many pointer px.
      const ratio = find(HEADER)!.getBoundingClientRect().width / 100
      const outward = dir === 'ltr' ? 1 : -1
      const x = find(HANDLE)!.getBoundingClientRect().left
      await triggerEvent(HANDLE, 'pointerdown', { pointerId: 1, button: 0, clientX: x })
      await triggerEvent(document, 'pointermove', {
        pointerId: 1,
        clientX: x + outward * 30 * ratio,
      })
      await triggerEvent(document, 'pointerup', { pointerId: 1, clientX: x + outward * 30 * ratio })
      assert.strictEqual(table.atoms.columnSizing.get()['c1'], 130, 'the column is 30 px wider')
      assert.dom(HEADER).hasStyle({ width: '130px' })
      assert.dom('.lt-row[aria-rowindex="2"] [data-column-id="c1"]').hasStyle({ width: '130px' })
      assert.dom(HANDLE).hasAria('valuenow', '130')
      assert.deepEqual(table.atoms.sorting.get(), [], 'the drag does not sort')
      await a11yAuditChecked()
    })
  }

  test('ArrowRight and ArrowLeft on the separator resize by 10 px', async function (assert) {
    const data = demoRows(10)
    const host = LatticeGrid.stateHost()
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @stateHost={{host}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} />
        </LatticeGrid>
      </template>,
    )
    const table = demoTable(host)
    await focus(HANDLE)
    await triggerKeyEvent(HANDLE, 'keydown', 'ArrowRight')
    await triggerKeyEvent(HANDLE, 'keydown', 'ArrowRight')
    assert.dom(HANDLE).hasAria('valuenow', '120')
    await triggerKeyEvent(HANDLE, 'keydown', 'ArrowLeft')
    assert.dom(HANDLE).hasAria('valuenow', '110')
    assert.dom(HEADER).hasStyle({ width: '110px' })
    assert.strictEqual(document.activeElement, find(HANDLE), 'the separator keeps the focus')
    await click(HANDLE)
    assert.deepEqual(table.atoms.sorting.get(), [], 'a click on the separator does not sort')
    await a11yAuditChecked()
  })

  test('@onColumnResize gets each step of a drag, the end, a key resize and an auto-size', async function (assert) {
    const data = demoRows(10)
    const host = LatticeGrid.stateHost()
    const calls: string[] = []
    const onResize = (columnId: string, size: number, phase: string) =>
      calls.push(`${columnId} ${size} ${phase}`)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @stateHost={{host}}
          @label="Orders"
          @rowHeight={{32}}
          @onColumnResize={{onResize}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} />
        </LatticeGrid>
      </template>,
    )
    const ratio = find(HEADER)!.getBoundingClientRect().width / 100
    const x = find(HANDLE)!.getBoundingClientRect().left
    await triggerEvent(HANDLE, 'pointerdown', { pointerId: 1, button: 0, clientX: x })
    await triggerEvent(document, 'pointermove', { pointerId: 1, clientX: x + 10 * ratio })
    await triggerEvent(document, 'pointermove', { pointerId: 1, clientX: x + 30 * ratio })
    await triggerEvent(document, 'pointerup', { pointerId: 1, clientX: x + 30 * ratio })
    assert.deepEqual(calls, ['c1 110 move', 'c1 130 move', 'c1 130 end'])
    calls.length = 0
    await focus(HANDLE)
    await triggerKeyEvent(HANDLE, 'keydown', 'ArrowLeft')
    assert.deepEqual(calls, ['c1 120 end'], 'a key resize is a full change')
    calls.length = 0
    await triggerEvent(HANDLE, 'dblclick')
    assert.strictEqual(calls.length, 1, 'an auto-size is a full change')
    assert.true(calls[0]!.startsWith('c1 ') && calls[0]!.endsWith(' end'), calls[0])
    await a11yAuditChecked()
  })

  test('a column with enableResizing: false has no separator', async function (assert) {
    const data = demoRows(10)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} @selection={{true}} />
        </LatticeGrid>
      </template>,
    )
    assert
      .dom('.lt-header-cell[data-column-id="__lattice_select"] .lt-resize-handle')
      .doesNotExist()
    assert.dom(HANDLE).exists('the other columns have one')
    await a11yAuditChecked()
  })

  test('a table without the column resizing feature has no separators', async function (assert) {
    const table = constructTable({
      features: tableFeatures({
        coreReactivityFeature: emberReactivityBindings(),
        columnSizingFeature,
      }),
      columns: [
        { id: 'a', accessorKey: 'a', header: 'A' },
        { id: 'b', accessorKey: 'b', header: 'B' },
      ],
      data: [{ a: 'one', b: 'two' }],
    })
    await render(
      <template><LatticeGrid @table={{table}} @label="Orders" @rowHeight={{32}} /></template>,
    )
    assert.dom('.lt-header-cell').exists({ count: 2 })
    assert.dom('.lt-resize-handle').doesNotExist()
    await a11yAuditChecked()
  })

  test('a resize stays in @minSize and @maxSize, and the app gets the size that shows', async function (assert) {
    const data = demoRows(3)
    const calls: string[] = []
    const onResize = (columnId: string, size: number, phase: string) =>
      calls.push(`${columnId} ${size} ${phase}`)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          @onColumnResize={{onResize}}
          as |g|
        >
          <g.Column
            @id="c1"
            @label="Column 1"
            @field="index"
            @size={{100}}
            @minSize={{95}}
            @maxSize={{105}}
            @resizable={{true}}
          />
        </LatticeGrid>
      </template>,
    )
    assert.dom(HANDLE).hasAria('valuemin', '95').hasAria('valuemax', '105')
    await focus(HANDLE)
    await triggerKeyEvent(HANDLE, 'keydown', 'ArrowRight')
    assert.dom(HANDLE).hasAria('valuenow', '105')
    await triggerKeyEvent(HANDLE, 'keydown', 'ArrowLeft')
    await triggerKeyEvent(HANDLE, 'keydown', 'ArrowLeft')
    assert.dom(HANDLE).hasAria('valuenow', '95')
    assert.deepEqual(calls, ['c1 105 end', 'c1 95 end', 'c1 95 end'])
    await a11yAuditChecked()
  })
})
