// SheetHarness drives a real LatticeSheet: cells by A1 ref, the formula bar, the sheet tabs, the
// marks of a cell and the marks of other users.
import { module, test } from 'qunit'
import * as QUnit from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { settled } from '@ember/test-helpers'
import { render } from '@ember/test-helpers'
import { createQuery, role } from '@harnessed-ts/core'
import { ember } from '@harnessed-ts/ember'
import { install } from '@harnessed-ts/qunit'
import { Workbook } from '@ember-lattice/sheet'
import type { WorkbookDoc } from '@ember-lattice/sheet'
import { LatticeSheet, sheetCellEdit } from '@ember-lattice/sheet/surface'
import { EditController } from '@ember-lattice/editing'
import { CollabSession } from '@ember-lattice/collab'
import { SheetHarness } from '@ember-lattice/test-support'
import { MiniEngine } from 'test-app/sheet/mini-engine'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

install(QUnit)

const ids = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${i + 1}`)

const doc = (): WorkbookDoc => ({
  sheets: [
    {
      id: 's1',
      name: 'Budget',
      rows: ids('r', 20),
      cols: ids('c', 5),
      cells: [
        { row: 'r1', col: 'c1', value: 2 },
        { row: 'r1', col: 'c2', formula: '={{c1,r1}}*2' },
        { row: 'r1', col: 'c3', value: 7, note: 'Check this' },
        { row: 'r1', col: 'c4', value: 'open' },
        { row: 'r2', col: 'c4', value: 'bogus', note: 'Ask Ann' },
        { row: 'r1', col: 'c5', value: 'Merged' },
      ],
      merges: [{ start: { row: 'r1', col: 'c5' }, end: { row: 'r2', col: 'c5' } }],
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

async function setup() {
  const engine = new MiniEngine()
  const book = new Workbook(engine)
  await book.load(doc())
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
  return { engine, book, editing, collab }
}

module('Test support | SheetHarness', function (hooks) {
  setupRenderingTest(hooks)

  test('reads cells by A1 ref; the formula bar shows and commits a formula', async function (assert) {
    const { engine, book, editing, collab } = await setup()
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    await engine.idle()
    const sheet = SheetHarness.named(ember(), 'Budget')
    await assert.harness(sheet).isPresent()
    await assert.harness(SheetHarness.named(ember(), 'Other')).isAbsent()
    assert.strictEqual(await sheet.text('A1'), '2')
    assert.strictEqual(await sheet.text('B1'), '4')
    await assert.harness(sheet.cell('B1')).readsAs('4')

    await sheet.select('B1')
    assert.strictEqual(await sheet.address(), 'B1')
    assert.strictEqual(await sheet.formula(), '=A1*2')
    await sheet.enterFormula('=A1*3')
    await engine.idle()
    await settled()
    assert.strictEqual(await sheet.text('B1'), '6')

    await sheet.select('A4')
    await sheet.typeInBar('=su')
    assert.true(await sheet.isHelpOpen())
    assert.strictEqual((await sheet.functions()).length, 2)
    assert.true((await sheet.activeFunction())?.startsWith('SUM('))
    await sheet.pressInBar('ArrowDown')
    assert.true((await sheet.activeFunction())?.startsWith('SUMIF('))
    await sheet.pressInBar('Enter')
    assert.false(await sheet.isHelpOpen())
    assert.strictEqual(await sheet.formula(), '=SUMIF(')
    assert.strictEqual(await sheet.signatureHint(), 'SUMIF(range, criteria, [sum_range])')
    await sheet.pressInBar('Escape')
    assert.strictEqual(await sheet.signatureHint(), null)
    await a11yAuditChecked()
    collab.close()
  })

  test('edits a cell; switches, adds and renames sheets', async function (assert) {
    const { engine, book, editing, collab } = await setup()
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    const sheet = SheetHarness.named(ember(), 'Budget')
    await sheet.edit('A3', '=A1+1')
    await engine.idle()
    await settled()
    assert.strictEqual(await sheet.text('A3'), '3')
    await sheet.openEditor('A3', 'F2')
    assert.strictEqual(await sheet.editorValue(), '=A1+1')
    await sheet.cancelEditor()
    assert.false(await sheet.isEditorOpen())

    assert.deepEqual(await sheet.tabs(), ['Budget', 'Data'])
    assert.strictEqual(await sheet.activeTab(), 'Budget')
    await sheet.switchTo('Data')
    assert.strictEqual(await sheet.activeTab(), 'Data')
    await sheet.addSheet()
    await engine.idle()
    await settled()
    assert.deepEqual(await sheet.tabs(), ['Budget', 'Data', 'Sheet3'])
    await sheet.renameSheet('Sheet3', 'Plan')
    assert.strictEqual(await sheet.activeTab(), 'Plan')
    await a11yAuditChecked()
    collab.close()
  })

  test('resizeColumn drags a column separator, and columnWidth reads the width', async function (assert) {
    const { book, editing } = await setup()
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    const sheet = SheetHarness.named(ember(), 'Budget')
    assert.strictEqual(await sheet.columnWidth('B'), 100)
    await sheet.resizeColumn('B', 160, 4)
    await settled()
    assert.strictEqual(await sheet.columnWidth('B'), 160)
    assert.deepEqual(book.sheet('s1').colSizes, { c2: 160 }, 'the width is in the workbook')
    await a11yAuditChecked()
  })

  test('resizeRow drags a row separator; rowHeight and cellHeight read the heights', async function (assert) {
    const { book, editing } = await setup()
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    const sheet = SheetHarness.named(ember(), 'Budget')
    assert.strictEqual(await sheet.rowHeight(2), 28)
    assert.strictEqual(await sheet.cellHeight('E1'), 56, 'the merge E1:E2')
    await sheet.resizeRow(2, 44, 3)
    await settled()
    assert.strictEqual(await sheet.rowHeight(2), 44)
    assert.strictEqual(await sheet.cellHeight('E1'), 72)
    assert.deepEqual(book.sheet('s1').rowSizes, { r2: 44 }, 'the height is in the workbook')
    await a11yAuditChecked()
  })

  test('reads merges, notes, frozen panes, the list validation and the invalid marker', async function (assert) {
    const { engine, book, editing, collab } = await setup()
    await book.apply([{ type: 'freeze', sheet: 's1', rows: 0, cols: 1 }])
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    await engine.idle()
    await settled()
    const sheet = SheetHarness.named(ember(), 'Budget')
    assert.deepEqual(await sheet.span('E1'), { rows: 2, cols: 1 })
    assert.deepEqual(await sheet.span('A1'), { rows: 1, cols: 1 })
    await assert.harness(sheet.cell('E2')).isAbsent('a merge covers E2')
    assert.deepEqual(await sheet.pinned('A2'), { row: null, column: 'start' })
    assert.deepEqual(await sheet.pinned('B2'), { row: null, column: null })
    assert.true(await sheet.hasNote('C1'))
    assert.false(await sheet.hasNote('B1'))
    await sheet.select('C1')
    assert.strictEqual(await sheet.note(), 'Check this')
    await sheet.waitForInvalid('D2')
    assert.true(await sheet.isInvalid('D2'))
    assert.false(await sheet.isInvalid('D1'))
    await sheet.openEditor('D1')
    assert.deepEqual(await sheet.editorOptions(), ['open', 'closed'])
    await sheet.cancelEditor()
    await a11yAuditChecked()
    collab.close()
  })

  test('reads the marks of other users; fills, pastes, undoes and redoes', async function (assert) {
    const { engine, book, editing, collab } = await setup()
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
    collab.receive({
      v: 1,
      type: 'presence',
      docId: 'd1',
      clientId: 'ann',
      name: 'Ann',
      cursor: { sheet: 's1', row: 'r2', col: 'c2' },
      selection: { sheet: 's1', start: { row: 'r2', col: 'c2' }, end: { row: 'r3', col: 'c3' } },
      editing: { sheet: 's1', row: 'r2', col: 'c2' },
    })
    await settled()
    const sheet = SheetHarness.named(ember(), 'Budget')
    assert.deepEqual(await sheet.peerAt('B2'), { cursor: 'Ann', selection: true, locked: true })
    assert.deepEqual(await sheet.peerAt('C3'), { cursor: null, selection: true, locked: false })
    assert.deepEqual(await sheet.peerAt('A4'), { cursor: null, selection: false, locked: false })
    assert.strictEqual(await sheet.text('B2'), '', 'the peer label is not in the cell text')
    assert.strictEqual((await sheet.otherUsers())[0]?.startsWith('Ann'), true)

    await sheet.fill('B1', 'B3')
    await engine.idle()
    await settled()
    assert.strictEqual(book.formulaText('s1', 'r3', 'c2'), '=A3*2')
    await sheet.paste('A5', '4\t5')
    await engine.idle()
    await settled()
    assert.strictEqual(await sheet.text('A5'), '4')
    assert.strictEqual(await sheet.text('B5'), '5')
    await sheet.edit('A6', '7')
    await engine.idle()
    await settled()
    await sheet.cell('A6').focus()
    await sheet.undo()
    await engine.idle()
    await settled()
    assert.strictEqual(await sheet.text('A6'), '', 'the session undid the edit')
    await sheet.redo()
    await engine.idle()
    await settled()
    assert.strictEqual(await sheet.text('A6'), '7', 'the session redid the edit')
    await a11yAuditChecked()
    collab.close()
  })

  test('with @collab, one undo removes all the cells of a paste', async function (assert) {
    const { engine, book, editing, collab } = await setup()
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
    const sheet = SheetHarness.named(ember(), 'Budget')
    await sheet.paste('A5', '4\t5\n6\t7')
    await engine.idle()
    await settled()
    assert.deepEqual(
      [await sheet.text('A5'), await sheet.text('B5'), await sheet.text('A6')],
      ['4', '5', '6'],
    )
    await sheet.undo()
    await engine.idle()
    await settled()
    assert.deepEqual(
      [
        await sheet.text('A5'),
        await sheet.text('B5'),
        await sheet.text('A6'),
        await sheet.text('B6'),
      ],
      ['', '', '', ''],
      'the paste is one undo step',
    )
    await sheet.redo()
    await engine.idle()
    await settled()
    assert.strictEqual(await sheet.text('B6'), '7', 'one redo puts the paste back')
    await a11yAuditChecked()
    collab.close()
  })

  test('names the sheet parts; the gridcell has the invalid and the peer state', async function (assert) {
    const { engine, book, editing, collab } = await setup()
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
    await engine.idle()
    await settled()
    const count = (kind: string, name: string) =>
      createQuery(ember(), [], role(kind, { name })).count()
    assert.strictEqual(await count('group', 'Budget'), 1, 'the sheet root is a named group')
    assert.strictEqual(await count('status', 'Sheet messages'), 1, 'the live region has a name')
    const sheet = SheetHarness.named(ember(), 'Budget')

    await sheet.openEditor('A3')
    assert.strictEqual(await count('combobox', 'A3'), 1, 'the cell editor has the cell address')
    await sheet.cancelEditor()

    await sheet.waitForInvalid('D2')
    assert.strictEqual(await sheet.cell('D2').self.attribute('aria-invalid'), 'true')
    assert.strictEqual(await sheet.description('D2'), 'The value must be one of: open, closed')
    assert.strictEqual(await sheet.cell('D1').self.attribute('aria-invalid'), null)
    await sheet.select('D2')
    assert.strictEqual(await sheet.note(), 'Ask Ann')
    assert.strictEqual(
      await sheet.description('D2'),
      'The value must be one of: open, closed Ask Ann',
      'an open note keeps the validation message',
    )

    collab.receive({
      v: 1,
      type: 'presence',
      docId: 'd1',
      clientId: 'ann',
      name: 'Ann',
      cursor: { sheet: 's1', row: 'r2', col: 'c2' },
      selection: { sheet: 's1', start: { row: 'r2', col: 'c2' }, end: { row: 'r3', col: 'c3' } },
      editing: { sheet: 's1', row: 'r2', col: 'c2' },
    })
    await settled()
    assert.strictEqual(await sheet.description('B2'), 'Locked: Ann is editing this cell.')
    assert.strictEqual(await sheet.description('C3'), 'Ann selected this cell.')
    assert.strictEqual(await sheet.description('A4'), '')
    assert.strictEqual(await sheet.text('B2'), '', 'the description is not in the cell text')
    await a11yAuditChecked()
    collab.close()
  })

  test('Ctrl+D fills down and Ctrl+R fills right, as one undo step', async function (assert) {
    const { engine, book, editing, collab } = await setup()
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
    const sheet = SheetHarness.named(ember(), 'Budget')
    await sheet.fill('B1', 'B4')
    await engine.idle()
    await settled()
    assert.deepEqual(
      [2, 3, 4].map(n => book.formulaText('s1', `r${n}`, 'c2')),
      ['=A2*2', '=A3*2', '=A4*2'],
      'Ctrl+D copies the top cell down; the formula moves',
    )
    await sheet.fill('A1', 'C1')
    await engine.idle()
    await settled()
    assert.deepEqual([await sheet.text('B1'), await sheet.text('C1')], ['2', '2'])
    await sheet.undo()
    await engine.idle()
    await settled()
    assert.deepEqual(
      [await sheet.text('B1'), await sheet.text('C1')],
      ['4', '7'],
      'one undo removes the fill',
    )
    await a11yAuditChecked()
    collab.close()
  })
})
