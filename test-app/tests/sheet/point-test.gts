// Formulas with the mouse (ADR 0017, amendment 2): a press on a cell adds its ref to the open
// formula, a drag adds a range, and the bar has the buttons and the function menu.
import { module, test } from 'qunit'
import * as QUnit from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, settled } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { install } from '@harnessed-ts/qunit'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { Workbook } from '@ember-lattice/sheet'
import type { WorkbookDoc } from '@ember-lattice/sheet'
import { LatticeSheet, sheetCellEdit } from '@ember-lattice/sheet/surface'
import { EditController } from '@ember-lattice/editing'
import { CollabSession } from '@ember-lattice/collab'
import { focusedName, SheetHarness } from '@ember-lattice/test-support'
import { MiniEngine } from 'test-app/sheet/mini-engine'

install(QUnit)

const ids = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${i + 1}`)

const doc = (): WorkbookDoc => ({
  sheets: [
    {
      id: 's1',
      name: 'Budget',
      rows: ids('r', 8),
      cols: ids('c', 5),
      cells: [
        { row: 'r1', col: 'c2', value: 10 },
        { row: 'r2', col: 'c2', value: 20 },
        { row: 'r3', col: 'c2', value: 30 },
        { row: 'r1', col: 'c3', value: '007' },
        { row: 'r5', col: 'c5', value: 'Merged' },
      ],
      merges: [{ start: { row: 'r5', col: 'c5' }, end: { row: 'r6', col: 'c5' } }],
      validations: [
        {
          id: 'status',
          rule: { kind: 'list', values: ['open', 'closed'] },
          range: { start: { row: 'r1', col: 'c4' }, end: { row: 'r1', col: 'c4' } },
        },
      ],
    },
    { id: 's2', name: 'Data', rows: ids('q', 5), cols: ids('k', 3), cells: [] },
  ],
})

/** The first row of the grid in the page: a hint must not move it. */
const gridTop = () => document.querySelector('.lt-body .lt-row')!.getBoundingClientRect().top

const caret = () => {
  const field = document.activeElement
  return field instanceof HTMLInputElement ? field.selectionStart : null
}

/** Sends one mouse event to a cell, for a test that stops in the middle of a drag. */
async function mouse(row: string, col: string, type: string, buttons: number) {
  const cell = document.querySelector(`[data-row-id="${row}"] [data-column-id="${col}"]`)!
  cell.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, buttons }))
  await settled()
}

/** Sends a key to the element with the focus. */
async function press(key: string) {
  const init = { key, bubbles: true, cancelable: true }
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', init))
  await settled()
}

module('Sheet | formulas with the mouse', function (hooks) {
  setupRenderingTest(hooks)

  async function setup(readOnly = false) {
    const engine = new MiniEngine()
    const book = new Workbook(engine)
    await book.load(doc())
    await engine.idle()
    const editing = readOnly ? undefined : new EditController({ onCellEdit: sheetCellEdit })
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
        <div style="block-size: 420px">
          <LatticeSheet
            @workbook={{book}}
            @label="Budget"
            @editing={{editing}}
            @collab={{collab}}
          />
        </div>
      </template>,
    )
    const idle = async () => {
      await settled()
      await engine.idle()
      await settled()
    }
    const text = (row: string, col: string) => book.formulaText('s1', row, col)
    let seq = 0
    /** Another user writes a number in C1. */
    const remote = async (value: number) => {
      const op = { type: 'setCell' as const, sheet: 's1', row: 'r1', col: 'c3', value }
      const id = { seq: ++seq, clientId: 'ann', opId: `ann-${seq}` }
      collab.receive({ v: 1, type: 'ops', docId: 'd1', ...id, ops: [op], changes: [] })
      await idle()
    }
    return { s: SheetHarness.named(ember(), 'Budget'), idle, text, remote }
  }

  test('in the cell editor, a drag adds a range, and the next press replaces it', async function (assert) {
    const { s, idle, text } = await setup()
    await s.openEditor('A4')
    await s.typeInEditor('=SUM(')
    const top = gridTop()
    await s.pointRange('B3', 'B1')
    assert.strictEqual(await s.editorValue(), '=SUM(B1:B3', 'a drag in the other direction')
    assert.strictEqual(await s.formula(), '=SUM(B1:B3', 'the bar shows the same text')
    assert.strictEqual(focusedName(), 'A4', 'the focus stays in the editor')
    assert.strictEqual(caret(), 10, 'the caret is after the ref')
    assert.deepEqual(await s.refAt('B2'), { color: 1, pending: true })
    assert.strictEqual(await s.refAt('B4'), null)
    assert.deepEqual(await s.refsInField(), [{ text: 'B1:B3', color: 1 }])
    assert.strictEqual(await s.address(), 'A4', 'the active cell stays')
    assert.strictEqual(gridTop(), top, 'the hint does not move the grid')
    await a11yAuditChecked()
    await s.point('B2')
    assert.strictEqual(await s.editorValue(), '=SUM(B2')
    await s.typeInEditor('=SUM(B2,')
    assert.deepEqual(await s.refAt('B2'), { color: 1, pending: false })
    await s.point('B3')
    assert.strictEqual(await s.editorValue(), '=SUM(B2,B3')
    assert.deepEqual(await s.refAt('B3'), { color: 2, pending: true })
    await s.commitEditor()
    await idle()
    assert.strictEqual(text('r4', 'c1'), '=SUM(B2,B3)', 'the save closes the bracket')
    assert.strictEqual(await s.text('A4'), '50')
    assert.strictEqual(await s.refAt('B3'), null, 'the marks go')
    await a11yAuditChecked()
  })

  test('a press after a complete formula saves it and goes to the cell', async function (assert) {
    const { s, idle, text } = await setup()
    await s.openEditor('A4')
    await s.typeInEditor('=B1')
    await s.point('B2')
    await idle()
    assert.false(await s.isEditorOpen())
    assert.strictEqual(text('r4', 'c1'), '=B1')
    assert.strictEqual(await s.address(), 'B2')
    await a11yAuditChecked()
  })

  test('the edited cell, a row number and a header add nothing and keep the edit', async function (assert) {
    const { s } = await setup()
    await s.openEditor('A4')
    await s.typeInEditor('=')
    await s.point('A4')
    for (const selector of ['.lt-header-cell[data-column-id="c2"]', '[data-column-id=":row"]']) {
      const target = document.querySelector(selector)!
      const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      target.dispatchEvent(event)
      assert.true(event.defaultPrevented, selector)
      document.body.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    }
    assert.true(await s.isEditorOpen())
    assert.strictEqual(await s.editorValue(), '=')
    await s.point('E5')
    assert.strictEqual(await s.editorValue(), '=E5', 'a merge has the ref of its first cell')
    await s.cancelEditor()
    await a11yAuditChecked()
  })

  test('in the bar, a press adds a ref and a double click opens no editor', async function (assert) {
    const { s, idle, text } = await setup()
    await s.cell('A4').focus()
    await s.formulaBar.click()
    await s.typeInBar('=')
    await s.point('B1')
    await s.cell('B1').doubleClick()
    assert.false(await s.isEditorOpen())
    assert.strictEqual(await s.formula(), '=B1')
    assert.strictEqual(await s.text('A4'), '=B1', 'the cell shows the text of the bar')
    assert.strictEqual(focusedName(), 'Formula')
    await s.typeInBar('=B1+')
    await s.point('B2')
    assert.strictEqual(await s.formula(), '=B1+B2')
    await a11yAuditChecked()
    await s.acceptButton.click()
    await idle()
    assert.strictEqual(text('r4', 'c1'), '=B1+B2')
    assert.strictEqual(await s.text('A4'), '30')
    assert.strictEqual(await s.address(), 'A4')
    assert.true(document.activeElement?.matches('[role="gridcell"]'), 'the focus is on the cell')
    await a11yAuditChecked()
  })

  test('a press on another cell saves the text of the bar in its own cell', async function (assert) {
    const { s, idle, text } = await setup()
    await s.cell('A4').focus()
    await s.formulaBar.click()
    await s.typeInBar('typed')
    await s.point('B2')
    await idle()
    assert.strictEqual(text('r4', 'c1'), 'typed')
    assert.strictEqual(text('r2', 'c2'), '20')
    assert.strictEqual(await s.address(), 'B2')
    await a11yAuditChecked()
  })

  test('the text of the bar saves when the focus goes to no element', async function (assert) {
    const { s, idle, text } = await setup()
    await s.cell('A4').focus()
    await s.formulaBar.click()
    await s.typeInBar('typed')
    // A press on an empty part of the page.
    const bar = document.activeElement
    if (bar instanceof HTMLElement) bar.blur()
    await idle()
    assert.strictEqual(text('r4', 'c1'), 'typed')
    await s.edit('A4', 'new')
    await idle()
    await s.switchTo('Data')
    await idle()
    assert.strictEqual(text('r4', 'c1'), 'new', 'an old text does not come back')
    await a11yAuditChecked()
  })

  test('Escape in the middle of a drag cancels the formula of the bar', async function (assert) {
    const { s, idle, text } = await setup()
    await s.cell('A4').focus()
    await s.formulaBar.click()
    await s.typeInBar('=1+')
    await mouse('r1', 'c2', 'mousedown', 1)
    assert.strictEqual(await s.formula(), '=1+B1')
    await press('Escape')
    await mouse('r2', 'c2', 'mouseover', 1)
    await mouse('r2', 'c2', 'mouseup', 0)
    assert.strictEqual(await s.formula(), '', 'the drag does not open it again')
    await s.point('C2')
    await idle()
    assert.strictEqual(text('r4', 'c1'), '')
    await a11yAuditChecked()
  })

  test('a remote change goes into a bar with no typed text, and a typed text stays', async function (assert) {
    const { s, idle, text, remote } = await setup()
    await s.openEditor('C1')
    await s.formulaBar.click()
    await remote(9)
    assert.strictEqual(await s.formula(), '9')
    await s.point('B2')
    await idle()
    assert.strictEqual(text('r1', 'c3'), '9', 'the value of the other user stays')
    await s.openEditor('C1')
    await s.formulaBar.click()
    await s.typeInBar('mine')
    await remote(10)
    assert.strictEqual(await s.formula(), 'mine')
    assert.true((await s.message()).includes('Another user changed C1'))
    await a11yAuditChecked()
  })

  test('an editor that opens with a formula does not open the function list', async function (assert) {
    const { s, idle, text } = await setup()
    await s.edit('A4', '=SUM(B1:B2)')
    await s.edit('A5', '100')
    await idle()
    await s.cell('A4').doubleClick()
    await settled()
    assert.true(await s.isEditorOpen())
    assert.strictEqual(document.querySelectorAll('[role="listbox"]').length, 0)
    await press('Enter')
    await idle()
    assert.false(await s.isEditorOpen())
    assert.strictEqual(text('r4', 'c1'), '=SUM(B1:B2)')
    await a11yAuditChecked()
  })

  test('the function menu inserts at the caret of the bar, also before the user types', async function (assert) {
    const { s, idle } = await setup()
    await s.edit('A4', '=ROUND(B1)')
    await idle()
    await s.cell('A4').focus()
    await s.formulaBar.click()
    const bar = document.activeElement
    if (bar instanceof HTMLInputElement) bar.setSelectionRange(7, 7)
    await s.insertFunction('SUM')
    assert.strictEqual(await s.formula(), '=ROUND(SUM(B1)')
    await a11yAuditChecked()
  })

  test('the colored text follows a formula that is longer than its field', async function (assert) {
    const { s } = await setup()
    await s.openEditor('A4')
    await s.typeInEditor(`=${'B1+'.repeat(60)}`)
    await s.point('B2')
    const input = document.activeElement!
    const copy = input.parentElement!.querySelector('.lt-sheet-refs')!
    assert.true(input.scrollLeft > 0, 'the field scrolls')
    assert.strictEqual(Math.round(copy.scrollLeft), Math.round(input.scrollLeft))
    await a11yAuditChecked()
  })

  test('a move into the bar and out again does not change a value', async function (assert) {
    const { s, idle, text } = await setup()
    await s.openEditor('C1')
    await s.formulaBar.click()
    assert.false(await s.isEditorOpen(), 'the bar has the edit')
    assert.strictEqual(await s.formula(), '007')
    await s.point('B2')
    await idle()
    assert.strictEqual(text('r1', 'c3'), '007')
    await a11yAuditChecked()
  })

  test('the function menu starts a formula in the cell, and inserts in an open one', async function (assert) {
    const { s, idle, text } = await setup()
    await s.cell('A4').focus()
    assert.false(await s.acceptButton.isEnabled(), 'no edit is open')
    assert.false(await s.cancelButton.isEnabled())
    await s.functionButton.click()
    await a11yAuditChecked()
    await s.functionButton.click()
    await s.insertFunction('SUM')
    assert.strictEqual(await s.editorValue(), '=SUM(')
    assert.strictEqual(caret(), 5)
    await s.pointRange('B1', 'B2')
    await s.typeInEditor('=SUM(B1:B2)')
    await s.insertFunction('ROUND')
    assert.strictEqual(await s.editorValue(), '=SUM(B1:B2)+ROUND(', 'a + joins the two')
    await s.point('B3')
    await s.acceptButton.click()
    await idle()
    assert.strictEqual(text('r4', 'c1'), '=SUM(B1:B2)+ROUND(B3)')
    await s.openEditor('A4')
    await s.typeInEditor('=1')
    await s.cancelButton.click()
    await idle()
    assert.false(await s.isEditorOpen())
    assert.strictEqual(text('r4', 'c1'), '=SUM(B1:B2)+ROUND(B3)')
    // A cell with a list validation has a select: the formula starts in the bar.
    await s.cell('D1').focus()
    await s.insertFunction('SUM')
    assert.strictEqual(await s.formula(), '=SUM(')
    assert.false(await s.isEditorOpen())
    await a11yAuditChecked()
  })

  test('the function menu works from the keyboard', async function (assert) {
    const { s } = await setup()
    await s.cell('A4').focus()
    await s.functionButton.click()
    assert.strictEqual(focusedName(), 'SUM', 'the first function has the focus')
    await press('End')
    assert.strictEqual(focusedName(), 'SUMIF')
    await press('ArrowDown')
    assert.strictEqual(focusedName(), 'SUM', 'the arrows go around')
    await press('r')
    assert.strictEqual(focusedName(), 'ROUND')
    await press('Escape')
    assert.strictEqual(focusedName(), 'fx: Insert a function', 'Escape closes the menu')
    assert.strictEqual(document.querySelectorAll('[role="menu"]').length, 0)
    await a11yAuditChecked()
  })

  test('the cell editor has the function list; Escape closes it before the edit', async function (assert) {
    const { s } = await setup()
    await s.openEditor('A4')
    await s.typeInEditor('=su')
    const list = () => document.querySelectorAll('[role="listbox"] [role="option"]').length
    assert.strictEqual(list(), 2)
    await a11yAuditChecked()
    await press('Escape')
    assert.strictEqual(list(), 0)
    assert.true(await s.isEditorOpen(), 'the edit stays open')
    await s.typeInEditor('=sum')
    await press('Enter')
    assert.strictEqual(await s.editorValue(), '=SUM(', 'Enter inserts and does not save')
    await press('Escape')
    assert.false(await s.isEditorOpen())
    await s.openEditor('A4')
    await s.typeInEditor('=su')
    assert.strictEqual(list(), 2, 'a closed list opens again in the next edit')
    await a11yAuditChecked()
  })

  test('with no @editing the bar is read-only: no buttons, no refs and no writes', async function (assert) {
    const { s, idle, text } = await setup(true)
    const before = text('r4', 'c1')
    await s.cell('A4').focus()
    await assert.harness(s.functionButton).isAbsent()
    await assert.harness(s.acceptButton).isAbsent()
    assert.notStrictEqual(await s.formulaBar.attribute('readonly'), null)
    // An extension or a script can still send an `input` event.
    const bar = document.querySelector<HTMLInputElement>('.lt-sheet-formula')!
    bar.focus()
    bar.value = '=su'
    bar.dispatchEvent(new InputEvent('input', { bubbles: true }))
    await settled()
    assert.false(await s.isHelpOpen())
    await s.point('B1')
    await idle()
    assert.strictEqual(text('r4', 'c1'), before, 'nothing saves')
    await a11yAuditChecked()
  })
})
