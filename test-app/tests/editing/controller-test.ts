// The edit controller with no grid: two saves at the same time, a save that fails in part, and a
// second commit while the first one validates.
import { module, test } from 'qunit'
import { setupTest } from 'ember-qunit'
import { EditController } from '@ember-lattice/editing'
import type { EditCell, EditControllerOptions } from '@ember-lattice/editing'

type Values = Record<string, unknown>

/** The cells of a row list: each save writes the row. */
function cells(rows: Record<string, Values>, lattice: object = {}) {
  return (id: string, columnId: string) =>
    ({
      row: { id, getValue: (key: string) => rows[id]![key] },
      column: {
        id: columnId,
        columnDef: { header: columnId, meta: { lattice: { editor: 'input', ...lattice } } },
      },
    }) as unknown as EditCell
}

/** A controller whose saves end when the test says so. */
function held(rows: Record<string, Values>, options: EditControllerOptions = {}) {
  const calls: { value: unknown; ok(): void; fail(): void }[] = []
  const editing = new EditController({
    ...options,
    onCellEdit: (row, columnId, value) =>
      new Promise<void>((resolve, reject) => {
        calls.push({
          value,
          ok: () => {
            rows[row.id]![columnId] = value
            resolve()
          },
          fail: () => reject(new Error('offline')),
        })
      }),
  })
  return { calls, editing }
}

const tick = () => new Promise(resolve => setTimeout(resolve))

module('Editing | controller', function (hooks) {
  setupTest(hooks)

  test('a failed save of a batch keeps a newer staged value', async function (assert) {
    const rows = { a: { name: 'Old' } }
    const cell = cells(rows)('a', 'name')
    const { calls, editing } = held(rows, { batch: true })
    const stage = async (value: string) => {
      editing.begin(cell)
      editing.setDraft(value)
      await editing.commit()
    }
    await stage('One')
    const saving = editing.commitAll()
    await stage('Two')
    calls[0]!.fail()
    await saving
    assert.strictEqual(editing.valueOf(cell), 'Two')
    assert.strictEqual(editing.dirtyCount, 1)
    assert.strictEqual(editing.lastError, 'offline')
    const again = editing.commitAll()
    calls[1]!.fail()
    await again
    assert.strictEqual(editing.valueOf(cell), 'Two', 'the failed value stays staged')
    assert.strictEqual(editing.dirtyCount, 1)
  })

  test('the undo of a paste that saved in part writes back the saved cells', async function (assert) {
    const rows: Record<string, Values> = { a: { x: 1, y: 2 } }
    const at = cells(rows)
    const { calls, editing } = held(rows)
    const pasted = editing.paste('8\t9', (_, col) => at('a', ['x', 'y'][col]!))
    await tick()
    calls[0]!.ok()
    calls[1]!.fail()
    await pasted
    assert.deepEqual(rows, { a: { x: '8', y: 2 } })
    const undone = editing.undo()
    await tick()
    assert.deepEqual(
      calls.slice(2).map(call => call.value),
      [1],
    )
    calls[2]!.ok()
    await undone
    assert.deepEqual(rows, { a: { x: 1, y: 2 } })
  })

  test('a save that fails has no undo step', async function (assert) {
    const rows = { a: { name: 'Old' } }
    const { calls, editing } = held(rows)
    editing.begin(cells(rows)('a', 'name'))
    editing.setDraft('New')
    await editing.commit()
    calls[0]!.fail()
    await tick()
    await editing.undo()
    assert.strictEqual(calls.length, 1)
    assert.strictEqual(editing.state, 'failed')
  })

  test('a second commit while the first one validates does nothing', async function (assert) {
    let release = () => {}
    const schema = {
      '~standard': {
        version: 1,
        vendor: 'test-app',
        validate: (value: unknown) => new Promise(resolve => (release = () => resolve({ value }))),
      },
    }
    const rows = { a: { name: 'Old' } }
    const cell = cells(rows, { schema })('a', 'name')
    const { calls, editing } = held(rows)
    editing.begin(cell)
    editing.setDraft('New')
    const first = editing.commit()
    assert.false(await editing.commit())
    release()
    assert.true(await first)
    assert.deepEqual(
      calls.map(call => call.value),
      ['New'],
    )
    calls[0]!.ok()

    editing.beginRow(cell.row, [cell.column])
    editing.setRowValue('name', 'Row')
    const row = editing.commitRow()
    assert.false(await editing.commitRow())
    release()
    assert.true(await row)
    calls[1]!.ok()
    await tick()
    assert.deepEqual(rows, { a: { name: 'Row' } })
  })
})
