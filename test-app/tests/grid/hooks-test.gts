// LatticeGrid: the hooks that other tracks need (contract section 11): the range on the context
// menu API, the header label slot, the row header role, the scoped row editor, the long press
// timer and the column type format.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import type { TOC } from '@ember/component/template-only'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import type {
  GridColumn,
  GridContextMenuApi,
  GridContextTarget,
  GridRow,
  GridRowModel,
} from '@ember-lattice/ember'
import { EditController } from '@ember-lattice/editing'
import { ember } from '@harnessed-ts/ember'
import { createQuery, role, testId } from '@harnessed-ts/core'
import { GridHarness, RowEditorHarness } from '@ember-lattice/test-support'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'
import ItemColumns from 'test-app/editing/item-columns'
import { EditableItems, itemId, keepRanges, rangeFeatures } from 'test-app/editing/fixtures'
import {
  cellSelectionFeature,
  constructTable,
  emberReactivityBindings,
  tableFeatures,
} from '@ember-lattice/core'

function rangeTable() {
  return constructTable({
    features: tableFeatures({
      coreReactivityFeature: emberReactivityBindings(),
      cellSelectionFeature,
    }),
    columns: [
      { id: 'a', header: 'A', accessorFn: (r: { i: number }) => `a${r.i}` },
      { id: 'b', header: 'B', accessorFn: (r: { i: number }) => `b${r.i}` },
    ],
    data: Array.from({ length: 4 }, (_, i) => ({ i })),
    getRowId: (r: { i: number }) => `r${r.i}`,
  })
}

/** The shape of a `@ember-lattice/column-types` type that the grid reads. */
const numberType = {
  name: 'number',
  format: (value: unknown, locale?: string) => new Intl.NumberFormat(locale).format(Number(value)),
}

const rangeText = (menu: GridContextMenuApi) =>
  menu.selection
    .map(r => `${r.minRowIndex}-${r.maxRowIndex}/${r.minColumnIndex}-${r.maxColumnIndex}`)
    .join(' ')

module('Grid | hooks', function (hooks) {
  setupRenderingTest(hooks)

  test('the context menu API has the selection: engine ranges and the @rowModel range', async function () {
    const table = rangeTable()
    await render(
      <template>
        <LatticeGrid @table={{table}} @label="Engine">
          <:contextMenu as |menu|>
            {{#if menu.target}}<p data-testid="engine-range">{{rangeText menu}}</p>{{/if}}
          </:contextMenu>
        </LatticeGrid>
      </template>,
    )
    const cell = GridHarness.named(ember(), 'Engine').cell(0, 'a')
    await cell.focus()
    await cell.press('ArrowDown', { shiftKey: true })
    await cell.press('ArrowRight', { shiftKey: true })
    await cell.press('F10', { shiftKey: true })
    // The engine range.
    await createQuery(ember(), [], testId('engine-range')).should.readAs('0-1/0-1')
    await a11yAuditChecked()
  })

  test('with @rowModel, the selection is the grid range', async function () {
    const table = rangeTable()
    const model: GridRowModel = {
      rowCount: 4,
      displayCount: 4,
      rowAt: (index: number) => table.getRowModel().rows[index] as GridRow | undefined,
      setRange: () => {},
    }
    await render(
      <template>
        <LatticeGrid @table={{table}} @rowModel={{model}} @label="Server">
          <:contextMenu as |menu|>
            {{#if menu.target}}<p data-testid="server-range">{{rangeText menu}}</p>{{/if}}
          </:contextMenu>
        </LatticeGrid>
      </template>,
    )
    const cell = GridHarness.named(ember(), 'Server').cell(1, 'b')
    await cell.focus()
    await cell.press('ArrowDown', { shiftKey: true })
    await cell.press('ArrowDown', { shiftKey: true })
    await cell.press('ContextMenu')
    // The range of the grid.
    await createQuery(ember(), [], testId('server-range')).should.readAs('1-3/1-1')
    await a11yAuditChecked()
  })

  test('meta.lattice.headerLabel replaces the label; a click in it does not sort', async function () {
    const Label: TOC<{ Args: { column: GridColumn; label: string } }> = <template>
      <button type="button" class="edit-label" tabindex="-1">Edit {{@label}}</button>
    </template>
    const data = demoRows(3)
    const columnArgs = { 0: { headerLabel: Label } }
    await render(
      <template>
        <LatticeGrid @data={{data}} @getRowId={{demoRowId}} @label="Labels" as |g|>
          <DemoColumns @g={{g}} @count={{2}} @columnArgs={{columnArgs}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Labels')
    const header = grid.header('Edit Column 0')
    const label = createQuery(ember(), [], role('button', { name: 'Edit Column 0' }))
    await label.should.readAs('Edit Column 0')
    // No text label beside it.
    await header.labelText().should.equal('Edit Column 0')
    await grid.header('Column 1').labelText().should.equal('Column 1')
    await label.click()
    await header.sort().should.equal('none')
    // F2 goes into the label; Escape goes back.
    await header.press('F2')
    await grid.focusedPart().should.equal('Edit Column 0')
    await grid.pressFocused('Escape')
    await header.isFocused().should.be.true()
    await a11yAuditChecked()
  })

  test('the row number cells are row headers', async function () {
    const data = demoRows(5)
    await render(
      <template>
        <LatticeGrid @data={{data}} @getRowId={{demoRowId}} @label="Numbers" as |g|>
          <DemoColumns @g={{g}} @count={{2}} @rowNumbers={{true}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Numbers')
    await grid.cell(0, 'Row').role().should.equal('rowheader')
    await grid.cell(0, 'Row').text().should.equal('1')
    await grid.cell(0, 'c0').role().should.equal('gridcell')
    await grid.cell(1, 'Row').click()
    await grid.cell(1, 'Row').isFocused().should.be.true()
    await grid.cell(1, 'Row').isActive().should.be.true()
    await grid.cell(1, 'Row').press('ArrowRight')
    // The keys work from a row header.
    await grid.cell(1, 'c0').isFocused().should.be.true()
    await a11yAuditChecked()
  })

  test('the grid harness finds a row header cell', async function () {
    const data = demoRows(5)
    await render(
      <template>
        <LatticeGrid @data={{data}} @getRowId={{demoRowId}} @label="Numbers" as |g|>
          <DemoColumns @g={{g}} @count={{2}} @rowNumbers={{true}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Numbers')
    await grid.cell(2, 'Row').text().should.equal('3')
    await grid.cell(1, 'Row').click()
    await grid.activeCell().should.eql({ rowIndex: 1, column: '__lattice_row_number' })
    await grid.press('ArrowDown', { shiftKey: false })
    await grid.activeCell().should.eql({ rowIndex: 2, column: '__lattice_row_number' })
    await a11yAuditChecked()
  })

  test('the row editor goes over the row of this grid, not a row of a nested grid', async function (assert) {
    const inner = demoRows(5)
    const Nested: TOC<{ Args: { row: GridRow } }> = <template>
      <LatticeGrid
        @data={{inner}}
        @getRowId={{demoRowId}}
        @label="Inner"
        @rowHeight={{32}}
        style="block-size: 220px"
        as |g|
      >
        <DemoColumns @g={{g}} @count={{2}} />
      </LatticeGrid>
    </template>
    const items = new EditableItems(5)
    const editing = new EditController({ onCellEdit: items.onCellEdit, rowEdit: true })
    await render(
      <template>
        <div style="block-size: 600px; display: flex; flex-direction: column">
          <LatticeGrid
            @data={{items.rows}}
            @getRowId={{itemId}}
            @features={{rangeFeatures}}
            @tableOptions={{keepRanges}}
            @label="Outer"
            @rowHeight={{32}}
            @editing={{editing}}
            @detailRow={{Nested}}
            as |g|
          >
            <ItemColumns @g={{g}} />
          </LatticeGrid>
        </div>
      </template>,
    )
    const outer = GridHarness.named(ember(), 'Outer')
    await outer.cell(0, 'name').toggleGroup()
    // The nested grid renders.
    await GridHarness.named(ember(), 'Inner').should.not.be.absent()
    const target = outer.cell(2, 'name')
    await target.focus()
    await target.press('Enter')
    const editor = RowEditorHarness.any(ember())
    const top = (await editor.self.boundingBox()).y
    assert.true(
      Math.abs(top - (await target.self.boundingBox()).y) < 1,
      'the editor is over the outer row',
    )
    await editor.self.press('Escape')
    await a11yAuditChecked()
  })

  test('a browser contextmenu during a long press ends the press: one request', async function (assert) {
    const data = demoRows(10)
    const seen: GridContextTarget[] = []
    const onMenu = (target: GridContextTarget) => seen.push(target)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Touch"
          @rowHeight={{32}}
          @onCellContextMenu={{onMenu}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} />
        </LatticeGrid>
      </template>,
    )
    const touch = { pointerType: 'touch', pointerId: 9, isPrimary: true, button: 0 }
    const cell = GridHarness.named(ember(), 'Touch').cell(2, 'c1')
    await cell.dispatch('pointerdown', { ...touch, clientX: 10, clientY: 10 })
    // Android sends its own contextmenu before the 500 ms timer ends.
    await cell.dispatch('contextmenu', { clientX: 10, clientY: 10 })
    await new Promise(resolve => setTimeout(resolve, 700))
    await cell.dispatch('pointerup', { ...touch, clientX: 10, clientY: 10 })
    assert.strictEqual(seen.length, 1, 'the menu opens once')
    await a11yAuditChecked()
  })

  test('a column with meta.columnType shows type.format(value, @locale)', async function () {
    const table = constructTable({
      features: tableFeatures({ coreReactivityFeature: emberReactivityBindings() }),
      columns: [
        {
          id: 'amount',
          header: 'Amount',
          accessorFn: (r: { n: number }) => r.n,
          meta: { columnType: numberType },
        },
        {
          id: 'own',
          header: 'Own',
          accessorFn: (r: { n: number }) => r.n,
          meta: { columnType: numberType, lattice: { format: () => 'mine' } },
        },
      ],
      data: [{ n: 1234.5 }],
    })
    await render(
      <template><LatticeGrid @table={{table}} @label="Typed" @locale="de-DE" /></template>,
    )
    const grid = GridHarness.named(ember(), 'Typed')
    await grid.cell(0, 'amount').text().should.equal('1.234,5')
    // meta.lattice.format wins.
    await grid.cell(0, 'own').text().should.equal('mine')
    await a11yAuditChecked()
  })

  test('a right click outside the range selects its cell; inside the range, the range stays', async function () {
    const table = rangeTable()
    await render(
      <template>
        <LatticeGrid @table={{table}} @label="Engine">
          <:contextMenu as |menu|>
            {{#if menu.target}}<p data-testid="engine-range">{{rangeText menu}}</p>{{/if}}
          </:contextMenu>
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Engine')
    const range = createQuery(ember(), [], testId('engine-range'))
    await grid.cell(0, 'a').focus()
    await grid.cell(0, 'a').press('ArrowDown', { shiftKey: true })
    await grid.cell(1, 'a').dispatch('contextmenu', { clientX: 10, clientY: 10 })
    await range.should.readAs('0-1/0-0')
    await grid.cell(3, 'b').dispatch('contextmenu', { clientX: 10, clientY: 10 })
    await range.should.readAs('3-3/1-1')
    await a11yAuditChecked()
  })
})
