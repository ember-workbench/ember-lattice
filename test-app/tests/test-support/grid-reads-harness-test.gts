// The GridHarness reads for the grid parts outside the cells: the density, the regions of the
// root, the live region, the focused part, the cell selection, the header slots and a cell event.
// The values come from the templates below, not from the DOM.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import type { TOC } from '@ember/component/template-only'
import { ember } from '@harnessed-ts/ember'
import { focusedName, GridEditHarness, GridHarness } from '@ember-lattice/test-support'
import { createQuery, role } from '@harnessed-ts/core'
import { EditController } from '@ember-lattice/editing'
import { EditableTasks, taskId } from 'test-app/editing/joinery-editors'
import TaskColumns from 'test-app/editing/task-columns'
import { rangeFeatures } from 'test-app/editing/fixtures'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridColumn, GridContextTarget, GridRow } from '@ember-lattice/ember'
import DemoColumns from 'test-app/grid/demo-columns'
import SaleColumns from 'test-app/grid/sale-columns'
import PersonColumns from 'test-app/data/person-columns'
import { peopleSource, serverFeatures } from 'test-app/data/fixtures'
import { ServerRowModel } from '@ember-lattice/data'
import { SALES, TREE, rowFeatures, saleId, treeOptions } from 'test-app/grid/row-fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { until } from '../helpers/until.ts'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'
import {
  cellSelectionFeature,
  constructTable,
  emberReactivityBindings,
  tableFeatures,
} from '@ember-lattice/core'

const Slot: TOC<{ Args: { column: GridColumn } }> = <template>
  <button type="button" tabindex="-1">{{@column.id}} menu</button>
</template>

const Label: TOC<{ Args: { column: GridColumn; label: string } }> = <template>
  <button type="button" tabindex="-1">Edit {{@label}}</button>
</template>

module('Test support | GridHarness reads', function (hooks) {
  setupRenderingTest(hooks)

  test('density, regions and live read the grid root', async function () {
    const data = demoRows(3)
    await render(
      <template>
        <LatticeGrid @data={{data}} @getRowId={{demoRowId}} @label="Root" @density="compact">
          <:toolbar>Top</:toolbar>
          <:columns as |g|><DemoColumns @g={{g}} @count={{2}} /></:columns>
          <:sideBar>Side</:sideBar>
          <:statusBar>Status</:statusBar>
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Root')
    await grid.density().should.equal('compact')
    await grid.regions().should.eql(['toolbar', 'grid', 'side-bar', 'status-bar'])
    await grid.live().should.deep.include({ role: 'status', count: '3 rows', message: '' })
  })

  test('regions gives only the grid when the grid has no chrome blocks', async function () {
    const data = demoRows(3)
    await render(
      <template>
        <LatticeGrid @data={{data}} @getRowId={{demoRowId}} @label="Plain" as |g|>
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Plain')
    await grid.density().should.equal('normal')
    await grid.regions().should.eql(['grid'])
  })

  test('focusedPart names the focused header, cell or control; pressFocused sends a key to it; header reads the slots', async function () {
    const data = demoRows(3)
    const columnArgs = { 0: { headerEnd: Slot }, 1: { headerLabel: Label } }
    await render(
      <template>
        <LatticeGrid @data={{data}} @getRowId={{demoRowId}} @label="Focus" as |g|>
          <DemoColumns @g={{g}} @count={{2}} @columnArgs={{columnArgs}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Focus')
    await grid.focusedPart().should.be.null()
    await grid.header('Column 0').slotText().should.equal('c0 menu')
    await grid.header('Column 0').labelText().should.equal('Column 0')
    await grid.header('Edit Column 1').slotText().should.be.null()
    await grid.header('Edit Column 1').labelText().should.equal('Edit Column 1')
    await grid.cell(1, 'c1').click()
    await grid.focusedPart().should.equal('cell 1 c1')
    await grid.cell(1, 'c1').isFocused().should.be.true()
    await grid.header('Column 0').isFocused().should.be.false()
    await grid.header('Column 0').press('F2')
    await grid.focusedPart().should.equal('c0 menu')
    await grid.pressFocused('Escape')
    await grid.focusedPart().should.equal('header c0')
    await grid.header('Column 0').isFocused().should.be.true()
  })

  test('selectedCellCount and selectedRowIds count the selected cells and rows', async function () {
    const table = constructTable({
      features: tableFeatures({
        coreReactivityFeature: emberReactivityBindings(),
        cellSelectionFeature,
      }),
      columns: [
        { id: 'a', header: 'A', accessorFn: (row: { i: number }) => `a${row.i}` },
        { id: 'b', header: 'B', accessorFn: (row: { i: number }) => `b${row.i}` },
      ],
      data: Array.from({ length: 3 }, (_, i) => ({ i })),
      getRowId: (row: { i: number }) => `r${row.i}`,
    })
    await render(<template><LatticeGrid @table={{table}} @label="Cells" /></template>)
    const grid = GridHarness.named(ember(), 'Cells')
    await grid.cell(0, 'a').click()
    await grid.press('ArrowDown', { shiftKey: true })
    await grid.selectedCellCount().should.equal(2)
    await grid.selectedRowIds().should.eql([])
  })

  test('a cell sends a DOM event and reads its role', async function (assert) {
    const data = demoRows(3)
    const calls: string[] = []
    const onMenu = (target: GridContextTarget) => calls.push(`${target.row.id}/${target.column.id}`)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Events"
          @onCellContextMenu={{onMenu}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} @rowNumbers={{true}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Events')
    await grid.cell(0, 'c0').role().should.equal('gridcell')
    await grid.cell(0, 'Row').role().should.equal('rowheader')
    await grid.cell(1, 'c1').dispatch('contextmenu', { clientX: 5, clientY: 5 })
    assert.deepEqual(calls, ['r1/c1'])
    await grid.activeCell().should.eql({ rowIndex: 1, column: 'c1' })
  })

  test('editor reads: the list state, the text and the focused control; cell valueNow and clickContent; viewBounds', async function (assert) {
    const tasks = new EditableTasks()
    const trigger = { rating: 'singleClick' } as const
    const editing = new EditController({ onCellEdit: tasks.onCellEdit })
    await render(
      <template>
        <LatticeGrid
          @data={{tasks.rows}}
          @getRowId={{taskId}}
          @features={{rangeFeatures}}
          @label="Tasks"
          @rowHeight={{40}}
          @editing={{editing}}
          as |g|
        >
          <TaskColumns @g={{g}} @trigger={{trigger}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Tasks')
    const editor = GridEditHarness.named(ember(), 'Tasks')
    await grid.cell(0, 'done').valueNow().should.equal(0)
    await grid.cell(0, 'title').valueNow().should.be.null()
    const view = await grid.viewBounds()
    assert.true(view.width > 0 && view.height > 0, 'the view has a size')
    await grid.cell(2, 'tags').doubleClick()
    await editor.editorText().should.include('design')
    await editor.focusedEditorControl().should.deep.include({ name: 'Tags', checked: false })
    await editor.isEditorListOpen().should.be.false()
    await editor.pressInEditor('Escape')
    await grid.cell(1, 'status').doubleClick()
    await editor.typeInEditor('D')
    await editor.isEditorListOpen().should.be.true()
    await editor.pressInEditor('Escape')
    await editor.pressInEditor('Escape')
    await grid.cell(0, 'rating').clickContent()
    await editor.isEditorOpen().should.be.true()
    await editor.focusedEditorControl().should.deep.include({ checked: true })
    // clickInEditor finds a radio by its label: the star "2 stars".
    await editor.clickInEditor(/^2 /)
    await editor.focusedEditorControl().should.deep.include({ checked: true })
    await editor.pressInEditor('Enter')
    assert.strictEqual(tasks.rows[0]!.rating, 2)
  })

  test('scrollInline scrolls the grid to the inline end; focusedName reads the focus in the page', async function (assert) {
    const data = demoRows(3)
    await render(
      <template>
        <div style="inline-size: 300px">
          <LatticeGrid @data={{data}} @getRowId={{demoRowId}} @label="Wide" as |g|>
            <DemoColumns @g={{g}} @count={{20}} />
          </LatticeGrid>
        </div>
        <button type="button">Outside</button>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Wide')
    await grid.scrollInline(5000)
    await grid.cell(0, 'c19').text().should.not.equal('')
    assert.strictEqual(focusedName(), null, 'nothing has the focus')
    await createQuery(ember(), [], role('button', { name: 'Outside' })).focus()
    assert.strictEqual(focusedName(), 'Outside')
  })

  test('the template form reads: column labels, the root markup, the header parts and the cell tags', async function () {
    const data = demoRows(3)
    await render(
      <template>
        <div>
          <LatticeGrid @data={{data}} @getRowId={{demoRowId}} @label="Form" as |g|>
            <g.RowNumberColumn />
            <g.SelectionColumn />
            <g.ColumnGroup @id="money" @label="Money" as |m|>
              <m.Column @id="a" @label="A" @value={{demoRowId}} @resizable={{true}} />
              <m.Column @id="b" @label="B" @value={{demoRowId}}>
                <:cell as |c|><strong>{{c.text}}</strong></:cell>
              </m.Column>
            </g.ColumnGroup>
          </LatticeGrid>
        </div>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Form')
    await grid.columnLabels().should.eql(['Row', 'Selected', 'A', 'B'])
    await grid.isFirstInParent().should.be.true()
    await grid.isMultiselectable().should.be.true()
    await grid.rootMarkup().should.match(/^<div class="lt-grid-root"/)
    await grid.header('Money').colSpan().should.equal(2)
    await grid.header('A').colSpan().should.equal(1)
    await grid.header('a').labelText().should.equal('A')
    await grid.header('a').name().should.be.null()
    await grid.header('A').hasResizeHandle().should.be.true()
    await grid.header('B').hasResizeHandle().should.be.false()
    await grid.header('B').ariaSort().should.be.null()
    await grid.cell(0, 'b').contentTags().should.include('strong')
    await grid.cell(0, 'a').contentTags().should.not.include('strong')
  })

  test('group rows: the group label, the toggle label and the expandable state of a cell', async function () {
    const byRegion = { grouping: ['region'] }
    await render(
      <template>
        <LatticeGrid
          @data={{SALES}}
          @getRowId={{saleId}}
          @features={{rowFeatures}}
          @initialState={{byRegion}}
          @label="Sales"
          as |g|
        >
          <SaleColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Sales', [], 'treegrid')
    await grid.cell(0, 'region').groupLabel().should.equal('East (3)')
    await grid.cell(0, 'region').toggleLabel().should.equal('Expand')
    await grid.cell(0, 'region').isExpandable().should.be.true()
    await grid.cell(0, 'amount').groupLabel().should.be.null()
    await a11yAuditChecked()
  })

  test('tree rows: a leaf row has no toggle and is not expandable', async function () {
    await render(
      <template>
        <LatticeGrid
          @data={{TREE}}
          @getRowId={{saleId}}
          @features={{rowFeatures}}
          @tableOptions={{treeOptions}}
          @label="Folders"
          as |g|
        >
          <SaleColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Folders', [], 'treegrid')
    await grid.cell(0, 'region').toggleLabel().should.equal('Expand')
    await grid.cell(1, 'region').toggleLabel().should.be.null()
    await grid.cell(1, 'region').isExpandable().should.be.false()
    await grid.cell(1, 'region').groupLabel().should.be.null()
    await a11yAuditChecked()
  })

  test('totalRow reads the total row in the footer, and groupHeaderLabels the pivot keys', async function (assert) {
    const source = peopleSource(30)
    source.auto = true
    const sum = { column: 'salary', fn: 'sum' } as const
    const rows = ServerRowModel.forGrid({
      source,
      blockSize: 20,
      aggregate: [sum],
      pivot: { by: ['team'], values: [sum] },
    })
    const byTeam = { grouping: ['team'] }
    await render(
      <template>
        <LatticeGrid
          @rowModel={{rows}}
          @features={{serverFeatures}}
          @initialState={{byTeam}}
          @label="People"
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'People', [], 'treegrid')
    await until(async () => (await grid.totalRow()) !== null, { message: 'the total row' })
    await grid.headerRowCount().should.equal(2)
    await grid.groupHeaderLabels().should.eql(['blue', 'green', 'red'])
    await grid.totalRow().should.deep.include({ rowIndex: 6 })
    assert.strictEqual((await grid.totalRow())?.cells['salary'], '30435')
    await a11yAuditChecked()
  })

  test('totalRow is null when the grid has no total row', async function () {
    const data = demoRows(3)
    await render(
      <template>
        <LatticeGrid @data={{data}} @getRowId={{demoRowId}} @label="Plain" as |g|>
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Plain')
    await grid.totalRow().should.be.null()
    await grid.groupHeaderLabels().should.eql([])
    await a11yAuditChecked()
  })

  test('popup, describedBy, descriptions, hasNote and isInvalid read a cell note and a tooltip', async function (assert) {
    const data = demoRows(3)
    const invalid = (row: { id: string }) => row.id === 'r1'
    const columnArgs = { 1: { tooltip: () => 'The tooltip', cellInvalid: invalid } }
    const notes = {
      noteAt: (rowId: string, columnId: string) =>
        rowId === 'r1' && columnId === 'c1' ? 'The note' : undefined,
    }
    await render(
      <template>
        <LatticeGrid @data={{data}} @getRowId={{demoRowId}} @label="Popups" @notes={{notes}} as |g|>
          <DemoColumns @g={{g}} @count={{2}} @columnArgs={{columnArgs}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Popups')
    await grid.cell(1, 'c1').hasNote().should.be.true()
    await grid.cell(0, 'c1').hasNote().should.be.false()
    await grid.cell(1, 'c1').isInvalid().should.be.true()
    await grid.cell(0, 'c1').isInvalid().should.be.false()
    await grid.popup('note').should.be.null()
    await grid.cell(1, 'c1').describedBy().should.eql([])
    await grid.cell(1, 'c1').dispatch('mouseover')
    await grid.popup('note').should.deep.include({ text: 'The note' })
    await grid.popup('tooltip').should.deep.include({ text: 'The tooltip' })
    const note = await grid.popup('note')
    const tip = await grid.popup('tooltip')
    await grid.cell(1, 'c1').describedBy().should.eql([tip!.id, note!.id])
    await grid.cell(1, 'c1').descriptions().should.eql(['The tooltip', 'The note'])
    assert.true(note!.bounds.height > 0, 'the popup has a box')
    await a11yAuditChecked()
  })

  test('scrollLeft reads the inline scroll of the grid view; style reads a cell', async function () {
    const data = demoRows(3)
    await render(
      <template>
        <div style="inline-size: 300px">
          <LatticeGrid
            @data={{data}}
            @getRowId={{demoRowId}}
            @label="Wide"
            @rowHeight={{32}}
            as |g|
          >
            <DemoColumns @g={{g}} @count={{12}} />
          </LatticeGrid>
        </div>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Wide')
    await grid.scrollLeft().should.equal(0)
    await grid.scrollInline(120)
    await grid.scrollLeft().should.equal(120)
    // A row of a fixed height does not wrap its text.
    await grid.cell(0, 'c0').style('text-wrap-mode').should.equal('nowrap')
    await a11yAuditChecked()
  })

  test('rootLayout reads the grid root: its role, its direction and the overlay beside the grid', async function () {
    const data = demoRows(3)
    await render(
      <template>
        <LatticeGrid @data={{data}} @getRowId={{demoRowId}} @label="Root" dir="rtl" as |g|>
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Root')
    await grid.rootLayout().should.eql({
      role: null,
      dir: 'rtl',
      gridInRoot: true,
      overlayDirection: 'rtl',
      overlayInGrid: false,
      scrollerTabIndex: null,
    })
    await a11yAuditChecked()
  })

  test('rowInfo reads a full-width row and a detail row; isToggleExpanded reads the detail toggle', async function () {
    const data = demoRows(4)
    const isBanner = (row: GridRow) => row.id === 'r2'
    const Banner: TOC<{ Args: { row: GridRow } }> = <template>Banner {{@row.id}}</template>
    const Detail: TOC<{ Args: { row: GridRow } }> = <template>Detail of {{@row.id}}</template>
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Rows"
          @rowHeight={{32}}
          @isFullWidthRow={{isBanner}}
          @fullWidthRow={{Banner}}
          @detailRow={{Detail}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Rows')
    await grid.rowInfo(2).should.deep.include({
      id: 'r2',
      detail: false,
      measured: false,
      pinned: null,
    })
    const banner = await grid.rowInfo(2)
    await grid.rowInfo(2).should.eql({
      ...banner,
      cells: [{ colIndex: 1, colSpan: 2, text: 'Banner r2', focused: false }],
    })
    await grid.cell(0, 'c0').isToggleExpanded().should.be.false()
    await grid.cell(0, 'c0').toggleGroup()
    await grid.cell(0, 'c0').isToggleExpanded().should.be.true()
    await grid.rowInfo(1).should.deep.include({ detail: true })
    await a11yAuditChecked()
  })

  test('renderedColumnIndexes reads the aria-colindex of the cells of a row or of the header row', async function () {
    const data = demoRows(3)
    await render(
      <template>
        <div style="inline-size: 300px">
          <LatticeGrid
            @data={{data}}
            @getRowId={{demoRowId}}
            @label="Range"
            @rowHeight={{32}}
            as |g|
          >
            <DemoColumns @g={{g}} @count={{3}} />
          </LatticeGrid>
        </div>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Range')
    await grid.renderedColumnIndexes(1).should.eql([1, 2, 3])
    await grid.renderedColumnIndexes().should.eql([1, 2, 3])
    await a11yAuditChecked()
  })

  test('live gives the name of the live region; overlayMessage reads the overlay status; resizeLabel reads a handle', async function () {
    const data = demoRows(0)
    await render(
      <template>
        <LatticeGrid @data={{data}} @getRowId={{demoRowId}} @label="Empty" as |g|>
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Empty')
    await grid.live().should.deep.include({ label: 'Grid messages' })
    await grid.overlayMessage().should.eql({ text: 'No rows', label: 'Grid status' })
    await grid.header('c1').resizeLabel().should.equal('Resize Column 1')
    await a11yAuditChecked()
  })

  test('overlayMessage is null when the grid shows rows', async function () {
    const data = demoRows(2)
    await render(
      <template>
        <LatticeGrid @data={{data}} @getRowId={{demoRowId}} @label="Full" as |g|>
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    await GridHarness.named(ember(), 'Full').overlayMessage().should.be.null()
    await a11yAuditChecked()
  })

  test('the header colIndex reads aria-colindex, also of a group header', async function () {
    const data = demoRows(2)
    const groups = [{ header: 'Group A', size: 2 }]
    await render(
      <template>
        <LatticeGrid @data={{data}} @getRowId={{demoRowId}} @label="Groups" as |g|>
          <DemoColumns @g={{g}} @count={{3}} @groups={{groups}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Groups')
    await grid.header('Group A').colIndex().should.equal(1)
    await grid.header('c2').colIndex().should.equal(3)
    await a11yAuditChecked()
  })
})
