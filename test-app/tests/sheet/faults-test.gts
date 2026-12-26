// Faults of the Sheet surface that had no test: another workbook, a removed sheet, an undo after a
// switch to another sheet, and remote ops on a row that goes.
import { module, test } from 'qunit'
import * as QUnit from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { focus, render, settled, triggerKeyEvent } from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import { ember } from '@harnessed-ts/ember'
import { install } from '@harnessed-ts/qunit'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { Workbook } from '@ember-lattice/sheet'
import { LatticeSheet, sheetCellEdit } from '@ember-lattice/sheet/surface'
import { EditController } from '@ember-lattice/editing'
import { CollabSession } from '@ember-lattice/collab'
import type { ServerMessage } from '@ember-lattice/collab'
import { SheetHarness } from '@ember-lattice/test-support'
import { MiniEngine } from 'test-app/sheet/mini-engine'

install(QUnit)

const ids = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${i + 1}`)

/** Two sheets with the same row and column IDs. */
async function setup(first = 'one') {
  const engine = new MiniEngine()
  const book = new Workbook(engine)
  const sheet = (id: string, name: string, value: string) => ({
    id,
    name,
    rows: ids('r', 5),
    cols: ids('c', 3),
    cells: [{ row: 'r1', col: 'c1', value }],
  })
  await book.load({ sheets: [sheet('s1', 'Main', first), sheet('s2', 'Data', 'two')] })
  await engine.idle()
  const editing = new EditController({ onCellEdit: sheetCellEdit })
  return { engine, book, editing }
}

const sheet = () => SheetHarness.named(ember(), 'Budget')

function session(book: Workbook) {
  const collab = new CollabSession({
    doc: book,
    transport: { send: () => {} },
    docId: 'd1',
    clientId: 'me',
    seq: 0,
  })
  collab.open()
  const remote = (seq: number, ops: Extract<ServerMessage, { type: 'ops' }>['ops']) =>
    collab.receive({
      v: 1,
      type: 'ops',
      docId: 'd1',
      seq,
      clientId: 'ann',
      opId: `ann-${seq}`,
      ops,
      changes: [],
    })
  return { collab, remote }
}

module('Sheet | faults', function (hooks) {
  setupRenderingTest(hooks)

  test('it shows the new workbook when @workbook changes', async function (assert) {
    const one = await setup('first book')
    const other = await setup('second book')
    class State {
      @tracked book = one.book
    }
    const state = new State()
    await render(
      <template>
        <div style="block-size: 300px">
          <LatticeSheet @workbook={{state.book}} @label="Budget" @editing={{one.editing}} />
        </div>
      </template>,
    )
    assert.strictEqual(await sheet().text('A1'), 'first book')
    state.book = other.book
    await settled()
    await other.engine.idle()
    await settled()
    assert.strictEqual(await sheet().text('A1'), 'second book')
    await a11yAuditChecked()
  })

  /** The values of A1 on the two sheets of `setup`. */
  const firstCells = (book: Workbook) =>
    ['s1', 's2'].map(id => book.sheet(id).cell('r1', 'c1')?.value)

  test('a tab, the arrow keys on the tabs and "Add sheet" save the open editor on its own sheet', async function (assert) {
    const { engine, book, editing } = await setup()
    await render(
      <template>
        <div style="block-size: 300px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    const s = sheet()
    const type = async (text: string) => {
      await s.openEditor('A1')
      await s.typeInEditor(text)
    }
    const done = async () => {
      await engine.idle()
      await settled()
      assert.strictEqual(editing.active, null, 'the editor is closed')
    }
    await type('by the tab')
    await s.switchTo('Data')
    await done()
    assert.strictEqual(await s.activeTab(), 'Data')
    assert.deepEqual(firstCells(book), ['by the tab', 'two'])

    await type('by the keys')
    const tab = document.querySelector('[role="tab"][aria-selected="true"]')!
    await focus(tab)
    await triggerKeyEvent(tab, 'keydown', 'ArrowLeft')
    await done()
    assert.strictEqual(await s.activeTab(), 'Main')
    assert.deepEqual(firstCells(book), ['by the tab', 'by the keys'])

    await type('by the button')
    await s.addSheet()
    await done()
    assert.strictEqual(await s.activeTab(), 'Sheet3')
    assert.deepEqual(firstCells(book), ['by the button', 'by the keys'])
    await a11yAuditChecked()
  })

  test('the formula bar takes the text of the open editor', async function (assert) {
    const { engine, book, editing } = await setup()
    await render(
      <template>
        <div style="block-size: 300px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    const s = sheet()
    await s.openEditor('A1')
    await s.typeInEditor('typed')
    await s.formulaBar.click()
    await engine.idle()
    await settled()
    assert.strictEqual(editing.active, null, 'the editor is closed')
    assert.strictEqual(await s.formula(), 'typed')
    await s.enterFormula('in the bar')
    await engine.idle()
    await settled()
    assert.deepEqual(firstCells(book), ['in the bar', 'two'])
    await a11yAuditChecked()
  })

  test('a remote change after a switch does not put a value of the other sheet into the open editor', async function (assert) {
    const { engine, book, editing } = await setup()
    const { collab, remote } = session(book)
    await render(
      <template>
        <div style="block-size: 300px">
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
    const idle = async () => {
      await engine.idle()
      await settled()
    }
    // The user types nothing, and selects the other sheet.
    await s.openEditor('A1')
    await s.switchTo('Data')
    remote(1, [{ type: 'setCell', sheet: 's2', row: 'r2', col: 'c1', value: 'by Ann' }])
    await idle()
    if (await s.isEditorOpen()) await s.commitEditor()
    await idle()
    assert.deepEqual(firstCells(book), ['one', 'two'])
    assert.strictEqual(editing.active, null, 'the editor is closed')

    // A click with no press and no focus, as some assistive technology sends it: the editor stays.
    await s.switchTo('Main')
    await s.openEditor('A1')
    const tab = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].at(-1)!
    tab.click()
    await settled()
    remote(2, [{ type: 'setCell', sheet: 's2', row: 'r2', col: 'c1', value: 'by Bo' }])
    await idle()
    assert.strictEqual(await s.activeTab(), 'Data')
    assert.strictEqual(await s.editorValue(), 'one', 'the text of its own sheet')
    await s.commitEditor()
    await idle()
    assert.deepEqual(firstCells(book), ['one', 'two'])
    await a11yAuditChecked()
    collab.close()
  })

  test('another user removes the sheet of the open editor', async function (assert) {
    const { engine, book, editing } = await setup()
    const { collab, remote } = session(book)
    await render(
      <template>
        <div style="block-size: 300px">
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
    await s.switchTo('Data')
    await s.openEditor('A1')
    remote(1, [{ type: 'removeSheet', id: 's2' }])
    await settled()
    assert.strictEqual(await s.activeTab(), 'Main')
    editing.cancel()
    await engine.idle()
    await settled()
    assert.strictEqual(await s.text('A1'), 'one')
    await a11yAuditChecked()
    collab.close()
  })

  test('an undo after a switch goes to the sheet of the edit', async function (assert) {
    const { engine, book, editing } = await setup()
    await render(
      <template>
        <div style="block-size: 300px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    const s = sheet()
    await s.edit('A1', 'changed')
    await engine.idle()
    await settled()
    await s.switchTo('Data')
    await editing.undo()
    await engine.idle()
    await settled()
    assert.strictEqual(book.sheet('s1').cell('r1', 'c1')?.value, 'one', 'the edit is undone')
    assert.strictEqual(book.sheet('s2').cell('r1', 'c1')?.value, 'two', 'the open sheet stays')
    await a11yAuditChecked()
  })

  test('a redo of a fill after a switch moves the formula on the sheet of the fill', async function (assert) {
    const { engine, book, editing } = await setup()
    await book.apply([
      { type: 'addSheet', id: 's3', name: 'Other', rows: ids('x', 5), cols: ids('y', 3) },
      { type: 'setCell', sheet: 's1', row: 'r1', col: 'c1', formula: '={{c2,r1}}' },
    ])
    await engine.idle()
    await render(
      <template>
        <div style="block-size: 300px">
          <LatticeSheet @workbook={{book}} @label="Budget" @editing={{editing}} />
        </div>
      </template>,
    )
    const s = sheet()
    const filled = () => ['r2', 'r3'].map(row => book.sheet('s1').cell(row, 'c1')?.formula ?? null)
    await s.fill('A1', 'A3')
    await engine.idle()
    await settled()
    assert.deepEqual(filled(), ['={{c2,r2}}', '={{c2,r3}}'])
    await editing.undo()
    await engine.idle()
    await settled()
    assert.deepEqual(filled(), [null, null])
    await s.switchTo('Other')
    await editing.redo()
    await engine.idle()
    await settled()
    assert.deepEqual(filled(), ['={{c2,r2}}', '={{c2,r3}}'])
    await a11yAuditChecked()
  })

  test('when another user removes the open sheet, the first sheet shows and takes edits', async function (assert) {
    const { engine, book, editing } = await setup()
    const { collab, remote } = session(book)
    await render(
      <template>
        <div style="block-size: 300px">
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
    await s.switchTo('Data')
    assert.strictEqual(await s.text('A1'), 'two')
    remote(1, [{ type: 'removeSheet', id: 's2' }])
    await settled()
    assert.strictEqual(await s.text('A1'), 'one')
    assert.strictEqual(await s.activeTab(), 'Main')
    await s.edit('A2', 'typed')
    await engine.idle()
    await settled()
    assert.strictEqual(book.sheet('s1').cell('r2', 'c1')?.value, 'typed')
    await a11yAuditChecked()
    collab.close()
  })

  test('remote ops on a row that goes in the same message do not throw', async function (assert) {
    const { book, editing } = await setup()
    const { collab, remote } = session(book)
    await render(
      <template>
        <div style="block-size: 300px">
          <LatticeSheet
            @workbook={{book}}
            @label="Budget"
            @editing={{editing}}
            @collab={{collab}}
          />
        </div>
      </template>,
    )
    remote(1, [
      { type: 'setCell', sheet: 's1', row: 'r2', col: 'c1', value: 'late' },
      { type: 'deleteRows', sheet: 's1', ids: ['r2'] },
      { type: 'resizeCols', sheet: 's1', sizes: { c1: 180 } },
    ])
    await settled()
    const width = Math.round(await sheet().columnWidth('A'))
    assert.strictEqual(width, 180, 'the size of the same message shows')
    await a11yAuditChecked()
    collab.close()
  })

  test('a style value that is not an alignment does not go into the style attribute', async function (assert) {
    const engine = new MiniEngine()
    const book = new Workbook(engine)
    const align = 'left; background-color: rgb(1, 2, 3)' as 'left'
    await book.load({
      styles: { bad: { align }, good: { align: 'center' } },
      sheets: [
        {
          id: 's1',
          name: 'Main',
          rows: ids('r', 2),
          cols: ids('c', 1),
          cells: [
            { row: 'r1', col: 'c1', value: 'a', style: 'bad' },
            { row: 'r2', col: 'c1', value: 'b', style: 'good' },
          ],
        },
      ],
    })
    await engine.idle()
    await render(
      <template>
        <div style="block-size: 300px">
          <LatticeSheet @workbook={{book}} @label="Budget" />
        </div>
      </template>,
    )
    assert.notStrictEqual((await sheet().style('A1')).backgroundColor, 'rgb(1, 2, 3)')
    assert.strictEqual((await sheet().style('A2')).textAlign, 'center')
    await a11yAuditChecked()
  })
})
