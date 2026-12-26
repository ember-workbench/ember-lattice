// Editing: the default editor and parse of a typed column (`meta.columnType`). The test app does
// not depend on `@ember-lattice/column-types`, so the types here are small stand-ins of its shape.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, typeIn } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridEditHarness } from '@ember-lattice/test-support'
import { constructTable, setLatticeLocale } from '@ember-lattice/core'
import type { ColumnDef } from '@ember-lattice/core'
import { LatticeGrid } from '@ember-lattice/ember'
import { EditController } from '@ember-lattice/editing'
import { editFeatures } from 'test-app/editing/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

interface Status {
  value: string
  label: string
}
const OPEN: Status = { value: 'open', label: 'Open' }
const HELD: Status = { value: 'held', label: 'On hold' }

interface Task {
  id: string
  qty: number
  status: Status
  done: boolean
  due: Date
  note: number
}

const numberType = {
  name: 'number',
  format: (v: unknown) => String(v ?? ''),
  parse: (text: string) => {
    const plain = text.replaceAll(',', '').trim()
    return /^-?\d+$/.test(plain) ? Number(plain) : undefined
  },
}
const enumType = {
  name: 'enum',
  format: (v: unknown) => (v as Status | undefined)?.label ?? '',
  values: () => [OPEN, HELD],
}
const booleanType = { name: 'boolean', format: (v: unknown) => (v ? 'Yes' : 'No') }
const dateType = {
  name: 'date',
  format: (v: unknown) => (v as Date).toISOString().slice(0, 10),
  plain: (v: unknown) => (v as Date).toISOString().slice(0, 10),
}

const columns: Array<ColumnDef<typeof editFeatures, Task>> = [
  {
    id: 'qty',
    header: 'Qty',
    accessorKey: 'qty',
    meta: { columnType: numberType, lattice: { editable: true } },
  },
  {
    id: 'status',
    header: 'Status',
    accessorKey: 'status',
    meta: { columnType: enumType, lattice: { editable: true } },
  },
  {
    id: 'done',
    header: 'Done',
    accessorKey: 'done',
    meta: { columnType: booleanType, lattice: { editable: true } },
  },
  {
    id: 'due',
    header: 'Due',
    accessorKey: 'due',
    meta: { columnType: dateType, lattice: { editable: true } },
  },
  // A typed column that is not editable: a type alone does not make a column editable.
  { id: 'note', header: 'Note', accessorKey: 'note', meta: { columnType: numberType } },
]

module('Editing | typed editors', function (hooks) {
  setupRenderingTest(hooks)

  test('meta.columnType picks the editor and parses a typed key', async function (assert) {
    const data: Task[] = [
      { id: 't0', qty: 10, status: HELD, done: true, due: new Date('2026-03-04'), note: 1 },
    ]
    const table = constructTable({ features: editFeatures, columns, data, getRowId: t => t.id })
    const saved: unknown[] = []
    const editing = new EditController({
      onCellEdit: (_row, _column, value) => {
        saved.push(value)
        return Promise.resolve()
      },
    })
    await render(
      <template>
        <LatticeGrid @table={{table}} @label="Tasks" @rowHeight={{32}} @editing={{editing}} />
      </template>,
    )
    const grid = GridEditHarness.named(ember(), 'Tasks')
    await grid.openEditor(0, 'qty', '7')
    const qty = grid.editor('qty')
    assert.strictEqual(await qty.attribute('type'), 'number', 'a number type: the number control')
    await grid.pressInEditor('Enter')
    assert.deepEqual(saved, [7], 'the typed key reads through the type parse')

    await grid.openEditor(0, 'status')
    // An enum type: a select. The options are the type values, with the type labels.
    await grid.editorOptions().should.eql(['', 'Open', 'On hold'])
    await grid.pressInEditor('Escape')

    await grid.openEditor(0, 'done')
    const done = grid.editor('done')
    assert.strictEqual(await done.attribute('type'), 'checkbox')
    assert.true(await done.isChecked(), 'a boolean type: a checkbox')
    await grid.pressInEditor('Escape')

    await grid.openEditor(0, 'due')
    const due = grid.editor('due')
    assert.strictEqual(await due.attribute('type'), 'date', 'a date type: the date control')
    assert.strictEqual(await due.inputValue(), '2026-03-04', 'a Date value shows as ISO date text')
    await a11yAuditChecked()
    await grid.pressInEditor('Escape')

    await grid.openEditor(0, 'note')
    // No editable: no edit.
    await grid.isEditorOpen().should.be.false()
  })
  test('a money type gets a text input with the plain text, and the input reads through the type', async function (assert) {
    interface Price {
      amount: string
      currency: string
    }
    interface Line {
      id: string
      price: Price
    }
    const moneyType = {
      name: 'money',
      format: (v: unknown) => `$${(v as Price).amount}`,
      plain: (v: unknown) => (v as Price).amount,
      parse: (text: string): Price | undefined =>
        /^\d+(\.\d+)?$/.test(text.trim()) ? { amount: text.trim(), currency: 'USD' } : undefined,
    }
    const lineColumns: Array<ColumnDef<typeof editFeatures, Line>> = [
      {
        id: 'price',
        header: 'Price',
        accessorKey: 'price',
        meta: { columnType: moneyType, lattice: { editable: true } },
      },
    ]
    const table = constructTable({
      features: editFeatures,
      columns: lineColumns,
      data: [{ id: 'l0', price: { amount: '12.50', currency: 'USD' } }],
      getRowId: l => l.id,
    })
    const saved: unknown[] = []
    const editing = new EditController({
      onCellEdit: (_row, _column, value) => {
        saved.push(value)
        return Promise.resolve()
      },
    })
    await render(
      <template>
        <LatticeGrid @table={{table}} @label="Lines" @rowHeight={{32}} @editing={{editing}} />
      </template>,
    )
    const grid = GridEditHarness.named(ember(), 'Lines')
    await grid.openEditor(0, 'price')
    const price = grid.editor('price')
    assert.strictEqual(await price.attribute('type'), 'text')
    assert.strictEqual(await price.inputValue(), '12.50', 'the plain text')
    await price.fill('13.25')
    await grid.pressInEditor('Enter')
    assert.deepEqual(
      saved,
      [{ amount: '13.25', currency: 'USD' }],
      'the type parse makes the value',
    )
    await a11yAuditChecked()
  })

  test('the text that a user types key by key stays in the control', async function (assert) {
    setLatticeLocale(this.owner, { locale: 'de-DE' })
    // The shape of the decimal type: a value object, a plain text and a parse with a locale.
    const decimalType = {
      name: 'decimal',
      format: (v: unknown) => (v as { text: string }).text,
      plain: (v: unknown) => (v as { text: string }).text,
      parse: (text: string, locale?: string) => {
        const plain =
          locale === 'de-DE' ? text.replaceAll('.', '').replace(',', '.') : text.replaceAll(',', '')
        return /^\d+\.?\d*$/.test(plain) ? { text: plain.replace(/\.$/, '') } : undefined
      },
    }
    interface Line {
      id: string
      price: { text: string }
    }
    const priceColumns: Array<ColumnDef<typeof editFeatures, Line>> = [
      {
        id: 'price',
        header: 'Price',
        accessorKey: 'price',
        meta: { columnType: decimalType, lattice: { editable: true } },
      },
    ]
    const data: Line[] = [{ id: 'l0', price: { text: '7.5' } }]
    const table = constructTable({
      features: editFeatures,
      columns: priceColumns,
      data,
      getRowId: l => l.id,
    })
    const saved: string[] = []
    const editing = new EditController({
      owner: this.owner,
      onCellEdit: (_row, _column, value) => {
        saved.push((value as { text: string }).text)
        return Promise.resolve()
      },
    })
    await render(
      <template>
        <LatticeGrid @table={{table}} @label="Prices" @rowHeight={{32}} @editing={{editing}} />
      </template>,
    )
    const grid = GridEditHarness.named(ember(), 'Prices')
    for (const text of ['1.234,6', '1234,6', '1.234']) {
      await grid.openEditor(0, 'price')
      const input = document.activeElement as HTMLInputElement
      assert.strictEqual(input.value, '7,5', 'the value has the decimal sign of the locale')
      input.value = ''
      await typeIn(input, text)
      assert.strictEqual(input.value, text)
      await grid.pressInEditor('Enter')
    }
    assert.deepEqual(saved, ['1234.6', '1234.6', '1234'])
    await a11yAuditChecked()
  })
})
