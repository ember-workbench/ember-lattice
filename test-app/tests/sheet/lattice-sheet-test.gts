// The Sheet surface (plan section 4.7, ADR 0017): A1 headers, formats, the formula bar, editing
// through `@ember-lattice/editing`, the viewport watch, sheet tabs, frozen panes, validation,
// notes, merges as grid spans, the formula help, and collaboration: presence, undo through the
// session and remote edits under an open editor. The tests drive the sheet with `SheetHarness`.
import { module, test } from 'qunit'
import * as QUnit from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { settled, waitUntil } from '@ember/test-helpers'
import { render } from '@ember/test-helpers'
import { createQuery, role } from '@harnessed-ts/core'
import { tracked } from '@glimmer/tracking'
import { ember } from '@harnessed-ts/ember'
import { install } from '@harnessed-ts/qunit'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { Workbook } from '@ember-lattice/sheet'
import { LatticeSheet, sheetCellEdit } from '@ember-lattice/sheet/surface'
import type { WorkbookDoc } from '@ember-lattice/sheet'
import { EditController } from '@ember-lattice/editing'
import { CollabSession } from '@ember-lattice/collab'
import type { ServerMessage } from '@ember-lattice/collab'
import { SheetHarness } from '@ember-lattice/test-support'
import { MiniEngine } from 'test-app/sheet/mini-engine'

install(QUnit)

const ids = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${i + 1}`)

const doc = (rows = 30): WorkbookDoc => ({
  styles: { bold: { bold: true } },
  sheets: [
    {
      id: 's1',
      name: 'Budget',
      rows: ids('r', rows),
      cols: ids('c', 5),
      cells: [
        { row: 'r1', col: 'c1', value: 1234.5, format: '#,##0.00' },
        { row: 'r1', col: 'c2', formula: '={{c1,r1}}*2' },
        { row: 'r2', col: 'c1', value: 'Total', style: 'bold' },
        { row: 'r3', col: 'c1', value: 50 },
        { row: 'r1', col: 'c3', value: 7, note: 'Check this' },
        { row: 'r1', col: 'c4', value: 'open' },
        { row: 'r2', col: 'c4', value: 'bogus' },
        { row: 'r1', col: 'c5', value: 'Merged' },
      ],
      merges: [{ start: { row: 'r1', col: 'c5' }, end: { row: 'r2', col: 'c5' } }],
      rules: [
        {
          id: 'big',
          kind: 'value',
          op: '>',
          value: 10,
          style: { color: '#b91c1c' },
          range: { start: { row: 'r3', col: 'c1' }, end: { row: 'r3', col: 'c1' } },
        },
      ],
      validations: [
        {
          id: 'status',
          rule: { kind: 'list', values: ['open', 'closed'] },
          range: { start: { row: 'r1', col: 'c4' }, end: { row: 'r3', col: 'c4' } },
        },
      ],
    },
    { id: 's2', name: 'Data', rows: ids('q', 5), cols: ids('k', 3), cells: [] },
  ],
})

async function setup(rows?: number) {
  const engine = new MiniEngine()
  const book = new Workbook(engine)
  await book.load(doc(rows))
  await engine.idle()
  const editing = new EditController({ onCellEdit: sheetCellEdit })
  return { engine, book, editing }
}

const sheet = () => SheetHarness.named(ember(), 'Budget')

async function idle(engine: MiniEngine) {
  await settled()
  await engine.idle()
  await settled()
}

module('Sheet | LatticeSheet', function (hooks) {
  setupRenderingTest(hooks)

  test('it renders A1 headers, row numbers and formatted, styled values in the sheet preset', async function (assert) {
    const { engine, book, editing } = await setup()
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    await idle(engine)
    const s = sheet()
    assert.strictEqual(await s.grid.self.attribute('data-lt-preset'), 'sheet')
    assert.strictEqual(await s.grid.self.attribute('data-lt-borders'), 'cells')
    const labels = await s.grid.headers().self.texts()
    assert.deepEqual(labels.map(label => label.trim()).slice(1, 6), ['A', 'B', 'C', 'D', 'E'])
    await assert.harness(s.grid.cell(2, ':row')).readsAs('3', 'the row number')
    assert.strictEqual(await s.text('A1'), '1,234.50', 'the number format')
    assert.strictEqual(await s.text('B1'), '2469', 'the engine value of B1')
    assert.strictEqual((await s.style('A2')).fontWeight, '700')
    await waitUntil(() => s.hasConditionalFormat('A3'))
    assert.strictEqual((await s.style('A3')).color, 'rgb(185, 28, 28)', 'the conditional format')
    await a11yAuditChecked()
  })

  test('a cell style takes a theme token, var(--name), with a plain fallback', async function (assert) {
    const engine = new MiniEngine()
    const book = new Workbook(engine)
    await book.load({
      styles: {
        token: { fill: 'var(--lt-test-fill)' },
        fallback: { fill: 'var(--lt-test-missing, #ff0000)' },
        unsafe: { fill: 'var(--lt-test-fill) url(x)' },
      },
      sheets: [
        {
          id: 's1',
          name: 'Budget',
          rows: ids('r', 3),
          cols: ids('c', 1),
          cells: [
            { row: 'r1', col: 'c1', value: 'a', style: 'token' },
            { row: 'r2', col: 'c1', value: 'b', style: 'fallback' },
            { row: 'r3', col: 'c1', value: 'c', style: 'unsafe' },
          ],
        },
      ],
    })
    await engine.idle()
    const editing = new EditController({ onCellEdit: sheetCellEdit })
    await render(
      <template>
        <div style="block-size: 300px; --lt-test-fill: rgb(1, 2, 3)">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    await idle(engine)
    const s = sheet()
    assert.strictEqual((await s.style('A1')).backgroundColor, 'rgb(1, 2, 3)')
    assert.strictEqual((await s.style('A2')).backgroundColor, 'rgb(255, 0, 0)')
    assert.strictEqual((await s.style('A3')).backgroundColor, 'rgba(0, 0, 0, 0)', 'not safe')
    await a11yAuditChecked()
  })

  test('the formula bar shows the A1 formula of the active cell, and Enter commits through the engine', async function (assert) {
    const { engine, book, editing } = await setup()
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    const s = sheet()
    await s.cell('B1').focus()
    assert.strictEqual(await s.address(), 'B1')
    assert.strictEqual(await s.formula(), '=A1*2')
    await s.enterFormula('=A1*3')
    await idle(engine)
    assert.strictEqual(await s.text('B1'), '3703.5')
    assert.strictEqual(book.formulaText('s1', 'r1', 'c2'), '=A1*3')
    await a11yAuditChecked()
  })

  test('a typed value or formula edits through the EditController; F2 then shows the new formula', async function (assert) {
    const { engine, book, editing } = await setup()
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    const s = sheet()
    await s.openEditor('A4')
    assert.strictEqual(await s.editorValue(), '')
    await s.typeInEditor('=A3+1')
    await s.commitEditor()
    await idle(engine)
    assert.strictEqual(await s.text('A4'), '51')
    await s.openEditor('A4', 'F2')
    assert.strictEqual(await s.editorValue(), '=A3+1', 'the editor shows the formula')
    await s.cancelEditor()
    assert.strictEqual(book.formulaText('s1', 'r4', 'c1'), '=A3+1')
    await a11yAuditChecked()
  })

  test('the fill handle moves the formula refs; a paste writes the cells', async function (assert) {
    const { engine, book, editing } = await setup()
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    const s = sheet()
    await s.fill('B1', 'B3')
    await idle(engine)
    assert.strictEqual(book.formulaText('s1', 'r2', 'c2'), '=A2*2')
    assert.strictEqual(book.formulaText('s1', 'r3', 'c2'), '=A3*2')
    assert.strictEqual(await s.text('B3'), '100')

    await s.paste('A5', '4\t5')
    await idle(engine)
    assert.strictEqual(await s.text('A5'), '4')
    assert.strictEqual(await s.text('B5'), '5')
    await a11yAuditChecked()
  })

  test('the engine watches the visible range, and a scroll moves the watch', async function (assert) {
    const { engine, book, editing } = await setup(2000)
    await render(
      <template>
        <div style="block-size: 300px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    await idle(engine)
    const first = engine.watched.at(-1)!
    assert.ok(first, 'the surface called watch')
    assert.strictEqual(first[0]!.rows[0], 'r1')
    assert.ok(first[0]!.rows.length < 200, 'it watches the viewport, not all rows')
    await sheet().scrollTo({ top: 28 * 1000 })
    await waitUntil(() => engine.watched.at(-1)?.[0]?.rows.includes('r1010'))
    await idle(engine)
    assert.notOk(engine.watched.at(-1)![0]!.rows.includes('r1'))
    await a11yAuditChecked()
  })

  test('sheet tabs switch, add and rename sheets', async function (assert) {
    const { engine, book, editing } = await setup()
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    const s = sheet()
    assert.deepEqual(await s.tabs(), ['Budget', 'Data'])
    assert.strictEqual(await s.activeTab(), 'Budget')
    await s.switchTo('Data')
    assert.strictEqual(await s.activeTab(), 'Data')
    assert.strictEqual(await s.text('A1'), '', 'the grid shows the Data sheet')
    assert.strictEqual(await s.grid.rowCount(), 5, 'the 5 rows of the Data sheet')
    await s.addSheet()
    await idle(engine)
    assert.strictEqual((await s.tabs()).length, 3)
    assert.strictEqual(await s.activeTab(), 'Sheet3')
    await s.renameSheet('Sheet3', 'Plan')
    assert.strictEqual(await s.activeTab(), 'Plan')
    assert.strictEqual(book.sheets[2]!.name, 'Plan')
    await a11yAuditChecked()
  })

  test('frozen rows and columns are pinned; merges are grid spans; notes and validation show', async function (assert) {
    const { engine, book, editing } = await setup()
    await book.apply([{ type: 'freeze', sheet: 's1', rows: 1, cols: 1 }])
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    await idle(engine)
    const s = sheet()
    assert.strictEqual(await s.grid.cell(0, ':row').self.attribute('data-pinned'), 'start')
    assert.deepEqual(await s.pinned('A1'), { row: 'top', column: 'start' }, 'column A is frozen')
    assert.deepEqual(await s.pinned('B1'), { row: 'top', column: null })
    assert.deepEqual(await s.pinned('B2'), { row: null, column: null })
    await s.scrollTo({ top: 28 * 10 })
    const r1 = await s.cell('B1').self.boundingBox()
    const head = await s.grid.header('B').self.boundingBox()
    assert.ok(Math.abs(r1.y - (head.y + head.height)) < 2, 'the frozen row stays under the header')
    await s.scrollTo({ top: 0 })

    await book.apply([{ type: 'freeze', sheet: 's1', rows: 0, cols: 1 }])
    await settled()
    // A merge in the frozen rows would split at the pane edge, so test it in the center rows.
    assert.deepEqual(await s.span('E1'), { rows: 2, cols: 1 }, 'the merge is one cell for the grid')
    assert.strictEqual(await s.text('E1'), 'Merged')
    await assert.harness(s.cell('E2')).isAbsent()

    // The grid notes (`@notes`, contract section 11): the mark and the note box of the grid.
    assert.true(await s.hasNote('C1'))
    await s.cell('C1').focus()
    assert.strictEqual(await s.note(), 'Check this')
    const inGrid = createQuery(ember(), [role('grid', { name: 'Budget' })], role('note'))
    assert.strictEqual(await inGrid.count(), 0, 'the note is outside the grid')
    const notes = createQuery(ember(), [], role('note'))
    assert.strictEqual(await notes.count(), 1, 'the sheet has no note box of its own')

    await s.waitForInvalid('D2')
    assert.false(await s.isInvalid('D1'))
    await s.openEditor('D1')
    assert.deepEqual(
      await s.editorOptions(),
      ['open', 'closed'],
      'a list validation edits with a select',
    )
    await s.cancelEditor()
    await a11yAuditChecked()
  })

  test('a merge of rows and columns is one cell with aria-rowspan and aria-colspan', async function (assert) {
    const { engine, book, editing } = await setup()
    const range = { sheet: 's1', start: { row: 'r5', col: 'c2' }, end: { row: 'r6', col: 'c3' } }
    await book.apply([
      { type: 'setCell', sheet: 's1', row: 'r5', col: 'c2', value: 'Block' },
      { type: 'merge', range },
    ])
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    await idle(engine)
    const s = sheet()
    assert.deepEqual(await s.span('B5'), { rows: 2, cols: 2 })
    assert.strictEqual(await s.text('B5'), 'Block')
    const one = await s.cell('D5').self.boundingBox()
    const box = await s.cell('B5').self.boundingBox()
    assert.ok(Math.abs(box.height - 2 * one.height) < 1, 'two rows high')
    assert.ok(Math.abs(box.x + box.width - one.x) < 1, 'two columns wide')
    for (const ref of ['C5', 'B6', 'C6']) {
      await assert.harness(s.cell(ref)).isAbsent(`${ref} is covered`)
    }
    await book.apply([{ type: 'unmerge', range }])
    await settled()
    await assert.harness(s.cell('C6')).isPresent('an unmerge gives the cells back')
    await a11yAuditChecked()
  })

  test('the engine watches only the columns in view, and the frozen panes', async function (assert) {
    const { engine, book, editing } = await setup()
    await book.apply([
      { type: 'insertCols', sheet: 's1', ids: ids('w', 195), before: null },
      { type: 'freeze', sheet: 's1', rows: 1, cols: 1 },
    ])
    await render(
      <template>
        <div style="block-size: 300px; inline-size: 600px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    await idle(engine)
    let cols = engine.watched.at(-1)![0]!.cols
    assert.true(cols.includes('c2'))
    assert.false(cols.includes('w190'), 'a far column is not watched')
    await sheet().scrollTo({ left: 100 * 150, top: 28 * 100 })
    await waitUntil(() => engine.watched.at(-1)?.[0]?.cols.includes('w150'))
    await idle(engine)
    const last = engine.watched.at(-1)![0]!
    cols = last.cols
    assert.true(cols.includes('c1'), 'the frozen column stays watched')
    assert.false(cols.includes('c3'), 'a column far to the left is not watched')
    assert.true(last.rows.includes('r1'), 'the frozen row stays watched')
    await a11yAuditChecked()
  })

  test('the formula bar lists the functions with signatures, from the keyboard', async function (assert) {
    const { book, editing } = await setup()
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    const s = sheet()
    await s.cell('A4').focus()
    await assert.harness(s.formulaBar).isPresent('the formula bar is a combobox')
    assert.false(await s.isHelpOpen())
    await s.typeInBar('=su')
    assert.true(await s.isHelpOpen())
    assert.strictEqual((await s.functions()).length, 2)
    assert.true((await s.highlightedFunction())?.includes('SUM(number1, [number2], ...)'))
    const inGrid = createQuery(ember(), [role('grid', { name: 'Budget' })], role('listbox'))
    assert.strictEqual(await inGrid.count(), 0, 'the list is outside the grid')
    await s.pressInBar('ArrowDown')
    assert.true((await s.highlightedFunction())?.includes('SUMIF'))
    assert.strictEqual(
      await s.activeFunction(),
      await s.highlightedFunction(),
      'aria-activedescendant points to the selected option',
    )
    await s.pressInBar('Enter')
    assert.strictEqual(await s.formula(), '=SUMIF(', 'Enter inserts the name and does not commit')
    assert.false(await s.isHelpOpen())
    assert.deepEqual(await s.functions(), [])
    assert.strictEqual(
      await s.signatureHint(),
      'SUMIF(range, criteria, [sum_range])',
      'the hint describes the formula bar',
    )
    assert.strictEqual(book.formulaText('s1', 'r4', 'c1'), '', 'nothing is committed yet')
    await s.typeInBar('=ROUND(1')
    assert.false(await s.isHelpOpen(), 'no list after a number')
    await s.typeInBar('=R')
    await s.pressInBar('Escape')
    assert.false(await s.isHelpOpen(), 'Escape closes the list')
    assert.strictEqual(await s.formula(), '=R', 'and keeps the text')
    await a11yAuditChecked()
  })

  test('with a CollabSession, Ctrl+Z and Ctrl+Y undo and redo through the session', async function (assert) {
    const { engine, book, editing } = await setup()
    const sent: { type?: string; ops?: unknown[] }[] = []
    const collab = new CollabSession({
      doc: book,
      transport: { send: m => sent.push(m) },
      docId: 'd1',
      clientId: 'me',
      seq: 0,
    })
    collab.open()
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet
            @workbook={{book}}
            @label="Budget"
            @editing={{editing}}
            @collab={{collab}}
          />
        </div>
      </template>,
    )
    const s = sheet()
    await s.edit('B1', '=A1*5')
    await idle(engine)
    assert.strictEqual(book.formulaText('s1', 'r1', 'c2'), '=A1*5')
    await s.cell('B1').focus()
    await s.undo()
    await idle(engine)
    assert.strictEqual(book.formulaText('s1', 'r1', 'c2'), '=A1*2', 'the session undid the edit')
    assert.false(collab.canUndo)
    assert.true(collab.canRedo)
    await s.openEditor('B1', 'F2')
    assert.strictEqual(await s.editorValue(), '=A1*2', 'the editor shows the old formula')
    await s.cancelEditor()
    await s.redo()
    await idle(engine)
    assert.strictEqual(book.formulaText('s1', 'r1', 'c2'), '=A1*5', 'the session redid the edit')
    assert.strictEqual(sent.filter(m => m.type === 'submit').length, 3, 'edit, undo and redo')
    await a11yAuditChecked()
    collab.close()
  })

  test('a column drag sends throttled resize ops and a final op, and one undo step goes back', async function (assert) {
    const { engine, book, editing } = await setup()
    const sent: { type?: string; ops?: { type: string; sheet?: string; sizes?: unknown }[] }[] = []
    const collab = new CollabSession({
      doc: book,
      transport: { send: m => sent.push(m) },
      docId: 'd1',
      clientId: 'me',
      seq: 0,
    })
    collab.open()
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet
            @workbook={{book}}
            @label="Budget"
            @editing={{editing}}
            @collab={{collab}}
          />
        </div>
      </template>,
    )
    const s = sheet()
    await s.select('C3')
    // Twelve pointer moves at once: the throttle sends the first, and the end sends the final size.
    await s.resizeColumn('B', 160, 12)
    await idle(engine)
    const resizes = sent.flatMap(m => (m.type === 'submit' ? (m.ops ?? []) : []))
    assert.true(
      resizes.length >= 2 && resizes.length < 12,
      `${resizes.length} ops, not one each move`,
    )
    assert.true(resizes.every(op => op.type === 'resizeCols'))
    assert.deepEqual(resizes.at(-1), { type: 'resizeCols', sheet: 's1', sizes: { c2: 160 } })
    assert.deepEqual(book.sheet('s1').colSizes, { c2: 160 })
    assert.strictEqual(await s.columnWidth('B'), 160)
    assert.strictEqual(await s.address(), 'C3', 'the drag keeps the active cell')
    // The row number column has no separator: its ID is not a sheet column.
    assert.false(await s.grid.header('Row').hasResizeHandle())

    await s.cell('C3').focus()
    await s.undo()
    await idle(engine)
    assert.deepEqual(book.sheet('s1').colSizes, {}, 'one undo step for the whole drag')
    assert.strictEqual(await s.columnWidth('B'), 100)
    assert.false(collab.canUndo)
    await s.redo()
    await idle(engine)
    assert.strictEqual(await s.columnWidth('B'), 160)

    // A key resize, a drag to the same width, and a click on the separator with no move.
    sent.length = 0
    await s.grid.header('B').resizeWithKey('ArrowRight')
    await s.resizeColumn('B', 170)
    await s.grid.header('C').resizeBy(0)
    await idle(engine)
    assert.deepEqual(
      sent.flatMap(m => (m.type === 'submit' ? (m.ops ?? []) : [])),
      [{ type: 'resizeCols', sheet: 's1', sizes: { c2: 170 } }],
      'the key resize sends one op; a drag with no change and a click send nothing',
    )
    await a11yAuditChecked()
    collab.close()
  })

  test('a remote resize shows at once and keeps the open editor; the doc sizes load', async function (assert) {
    const engine = new MiniEngine()
    const book = new Workbook(engine)
    const data = doc()
    data.sheets[0]!.colSizes = { c3: 150 }
    await book.load(data)
    await engine.idle()
    const editing = new EditController({ onCellEdit: sheetCellEdit })
    const collab = new CollabSession({
      doc: book,
      transport: { send: () => {} },
      docId: 'd1',
      clientId: 'me',
      seq: 0,
    })
    collab.open()
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet
            @workbook={{book}}
            @label="Budget"
            @editing={{editing}}
            @collab={{collab}}
          />
        </div>
      </template>,
    )
    const s = sheet()
    assert.strictEqual(await s.columnWidth('C'), 150, 'the width from the doc')
    await s.openEditor('A3')
    collab.receive({
      v: 1,
      type: 'ops',
      docId: 'd1',
      seq: 1,
      clientId: 'ann',
      opId: 'ann-1',
      ops: [{ type: 'resizeCols', sheet: 's1', sizes: { c1: 180, c3: null } }],
      changes: [],
    })
    await settled()
    assert.strictEqual(await s.columnWidth('A'), 180)
    assert.strictEqual(await s.columnWidth('C'), 100, 'null goes back to the default width')
    assert.true(await s.isEditorOpen(), 'the table did not rebuild under the editor')
    await s.cancelEditor()
    await a11yAuditChecked()
    collab.close()
  })

  test('a row drag sends throttled resizeRows ops, a remote row size shows, and one undo step goes back', async function (assert) {
    const { engine, book, editing } = await setup()
    const sent: { type?: string; ops?: { type: string; sheet?: string; sizes?: unknown }[] }[] = []
    const collab = new CollabSession({
      doc: book,
      transport: { send: m => sent.push(m) },
      docId: 'd1',
      clientId: 'me',
      seq: 0,
    })
    collab.open()
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet
            @workbook={{book}}
            @label="Budget"
            @editing={{editing}}
            @collab={{collab}}
          />
        </div>
      </template>,
    )
    const s = sheet()
    await s.select('C3')
    assert.strictEqual(await s.rowHeight(3), 28)
    await s.resizeRow(3, 60, 12)
    await idle(engine)
    const ops = sent.flatMap(m => (m.type === 'submit' ? (m.ops ?? []) : []))
    assert.true(ops.length >= 2 && ops.length < 12, `${ops.length} ops, not one each move`)
    assert.deepEqual(ops.at(-1), { type: 'resizeRows', sheet: 's1', sizes: { r3: 60 } })
    assert.deepEqual(book.sheet('s1').rowSizes, { r3: 60 })
    assert.strictEqual(await s.rowHeight(3), 60)
    assert.strictEqual(await s.address(), 'C3', 'the drag keeps the active cell')
    // The merge E1:E2 is as high as its two rows.
    collab.receive({
      v: 1,
      type: 'ops',
      docId: 'd1',
      seq: 1,
      clientId: 'ann',
      opId: 'ann-1',
      ops: [{ type: 'resizeRows', sheet: 's1', sizes: { r1: 50 } }],
      changes: [],
    })
    await settled()
    assert.strictEqual(await s.rowHeight(1), 50, 'the row size of another user shows')
    assert.strictEqual(await s.cellHeight('E1'), 50 + 28, 'a merge spans the row heights')

    await s.cell('C3').focus()
    await s.undo()
    await idle(engine)
    assert.deepEqual(book.sheet('s1').rowSizes, { r1: 50 }, 'one undo step for the whole drag')
    assert.strictEqual(await s.rowHeight(3), 28)
    await a11yAuditChecked()
    collab.close()
  })

  test('a frozen row with a size stays under the header, and the doc row sizes load', async function (assert) {
    const engine = new MiniEngine()
    const book = new Workbook(engine)
    const data = doc(200)
    data.sheets[0]!.rowSizes = { r1: 40 }
    data.sheets[0]!.frozen = { rows: 2, cols: 0 }
    await book.load(data)
    await engine.idle()
    const editing = new EditController({ onCellEdit: sheetCellEdit })
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    const s = sheet()
    assert.strictEqual(await s.rowHeight(1), 40)
    await s.scrollTo({ top: 2000 })
    await idle(engine)
    assert.deepEqual(await s.pinned('A2'), { row: 'top', column: null })
    assert.strictEqual(await s.rowHeight(2), 28)
    await a11yAuditChecked()
  })

  test('a remote edit refreshes the open editor, or marks a conflict when the user typed', async function (assert) {
    const { engine, book, editing } = await setup()
    const collab = new CollabSession({
      doc: book,
      transport: { send: () => {} },
      docId: 'd1',
      clientId: 'me',
      seq: 0,
    })
    collab.open()
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet
            @workbook={{book}}
            @label="Budget"
            @editing={{editing}}
            @collab={{collab}}
          />
        </div>
      </template>,
    )
    const remote = (seq: number, value: number): ServerMessage => ({
      v: 1,
      type: 'ops',
      docId: 'd1',
      seq,
      clientId: 'ann',
      opId: `ann-${seq}`,
      ops: [{ type: 'setCell', sheet: 's1', row: 'r3', col: 'c1', value }],
      changes: [],
    })
    const s = sheet()
    await s.openEditor('A3')
    assert.strictEqual(await s.editorValue(), '50')
    collab.receive(remote(1, 60))
    await settled()
    assert.strictEqual(await s.editorValue(), '60', 'an untouched editor takes the new value')
    assert.false(await s.isEditorConflict())
    await s.typeInEditor('61')
    collab.receive(remote(2, 70))
    await settled()
    assert.strictEqual(await s.editorValue(), '61', 'the typed text stays')
    assert.true(await s.isEditorConflict())
    assert.true((await s.message()).includes('Another user changed A3'))
    await s.cancelEditor()
    await idle(engine)
    assert.strictEqual(await s.text('A3'), '70')
    await a11yAuditChecked()
    collab.close()
  })

  test('the page can show the state of the lock: the editor does not send it during a render', async function (assert) {
    const { engine, book, editing } = await setup()
    class Page {
      @tracked sent = 0
    }
    const page = new Page()
    const collab = new CollabSession({
      doc: book,
      transport: { send: () => page.sent++ },
      docId: 'd1',
      clientId: 'me',
      seq: 0,
    })
    collab.open()
    await render(
      <template>
        <p>{{page.sent}} messages</p>
        <div style="block-size: 400px">
          <LatticeSheet
            @workbook={{book}}
            @label="Budget"
            @editing={{editing}}
            @collab={{collab}}
          />
        </div>
      </template>,
    )
    const s = sheet()
    await s.openEditor('A3')
    assert.strictEqual(await s.editorValue(), '50')
    const open = page.sent
    await s.cancelEditor()
    await idle(engine)
    assert.true(page.sent > open, 'the end of the lock goes out')
    await a11yAuditChecked()
    collab.close()
  })

  test('with a CollabSession, ops go to the session, and peers show cursors, selections and locks', async function (assert) {
    const { engine, book, editing } = await setup()
    const sent: unknown[] = []
    const collab = new CollabSession({
      doc: book,
      transport: { send: m => sent.push(m) },
      docId: 'd1',
      clientId: 'me',
      seq: 0,
    })
    collab.open()
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet
            @workbook={{book}}
            @label="Budget"
            @editing={{editing}}
            @collab={{collab}}
          />
        </div>
      </template>,
    )
    const presence: ServerMessage = {
      v: 1,
      type: 'presence',
      docId: 'd1',
      clientId: 'ann',
      name: 'Ann',
      cursor: { sheet: 's1', row: 'r2', col: 'c2' },
      selection: { sheet: 's1', start: { row: 'r2', col: 'c2' }, end: { row: 'r3', col: 'c3' } },
      editing: { sheet: 's1', row: 'r2', col: 'c2' },
    }
    collab.receive(presence)
    await settled()
    const s = sheet()
    assert.deepEqual(await s.peerAt('B2'), { cursor: 'Ann', selection: true, locked: true })
    assert.true((await s.peerAt('C3')).selection)
    assert.false((await s.peerAt('C4')).selection)
    assert.true((await s.otherUsers()).some(user => user.includes('Ann')))

    await s.cell('A4').focus()
    assert.ok(
      sent.some(m => JSON.stringify(m).includes('"cursor":{"sheet":"s1","row":"r4","col":"c1"}')),
      'the cursor goes to the session',
    )
    await s.edit('A4', '9')
    await idle(engine)
    assert.ok(
      sent.some(m => JSON.stringify(m).includes('"type":"submit"')),
      'the edit goes to the server through the session',
    )
    assert.strictEqual(await s.text('A4'), '9')
    await a11yAuditChecked()
    collab.close()
  })
})
