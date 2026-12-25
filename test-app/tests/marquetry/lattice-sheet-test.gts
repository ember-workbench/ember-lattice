// The `LatticeSheet` catalog entry (`@ember-lattice/marquetry/sheet`): cells by A1 ref, with
// formulas in A1 form, on the engine that the app gives.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { clearRender, render, rerender, settled } from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import { ember } from '@harnessed-ts/ember'
import { SheetHarness } from '@ember-lattice/test-support'
import { Render } from '@ember-marquetry/ember'
import type { Spec } from '@ember-marquetry/core'
import {
  createLatticeSheetRegistry,
  latticeSheetCatalog,
  toWorkbook,
} from '@ember-lattice/marquetry/sheet'
import { MiniEngine } from 'test-app/sheet/mini-engine'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { until } from '../helpers/until.ts'

const spec = (): Spec => ({
  root: 'sheet',
  elements: {
    sheet: {
      type: 'LatticeSheet',
      props: {
        label: 'Budget',
        sheets: [
          {
            name: 'Budget',
            rows: 20,
            cols: 4,
            cells: [
              { ref: 'A1', value: 'Cost' },
              { ref: 'A2', value: 12.5, format: '#,##0.00' },
              { ref: 'B2', formula: '=A2*2' },
              { ref: 'B3', formula: '=SUM(B2:B2)' },
            ],
          },
        ],
      },
    },
  },
  state: {},
})

module('Marquetry | LatticeSheet', function (hooks) {
  setupRenderingTest(hooks)

  test('the catalog rejects a cell ref that is not A1', function (assert) {
    const bad = spec()
    const sheet = bad.elements['sheet']!
    bad.elements['sheet'] = {
      ...sheet,
      props: { ...sheet.props, sheets: [{ name: 'S', rows: 2, cols: 2, cells: [{ ref: 'x' }] }] },
    }
    assert.deepEqual(
      latticeSheetCatalog.validate(bad).map(issue => issue.elementId),
      ['sheet'],
    )
  })

  test('toWorkbook gives the cells, the formulas and the refs outside each sheet', function (assert) {
    const cells = [
      { ref: 'A1', value: null },
      { ref: 'b2', formula: '=A1', value: 5, format: '0' },
      { ref: 'A2', format: '0.0' },
      { ref: 'B1' },
      { ref: 'C1', value: 1 },
      { ref: 'A3', formula: '=A1' },
      { ref: 'A', value: 1 },
    ]
    assert.deepEqual(
      toWorkbook([
        { name: 'One', rows: 2, cols: 2, cells },
        { name: 'Two', rows: 3, cols: 1, cells: [{ ref: 'A3', formula: '=1' }] },
      ]),
      {
        doc: {
          sheets: [
            {
              id: 's1',
              name: 'One',
              rows: ['r1', 'r2'],
              cols: ['c1', 'c2'],
              cells: [
                { row: 'r1', col: 'c1', value: null },
                { row: 'r2', col: 'c2', format: '0' },
                { row: 'r2', col: 'c1', format: '0.0' },
              ],
            },
            {
              id: 's2',
              name: 'Two',
              rows: ['r1', 'r2', 'r3'],
              cols: ['c1'],
              cells: [{ row: 'r3', col: 'c1' }],
            },
          ],
        },
        formulas: [
          { sheet: 's1', row: 'r2', col: 'c2', formula: '=A1' },
          { sheet: 's2', row: 'r3', col: 'c1', formula: '=1' },
        ],
        dropped: ['One!C1', 'One!A3', 'One!A'],
      },
    )
  })

  test('a spec renders as a sheet with A1 formulas on the app engine', async function (assert) {
    const engines: MiniEngine[] = []
    const registry = createLatticeSheetRegistry({
      engine: () => {
        const engine = new MiniEngine()
        engines.push(engine)
        return engine
      },
    })
    const doc = spec()
    await render(
      <template>
        <Render @spec={{doc}} @catalog={{latticeSheetCatalog}} @registry={{registry}} />
      </template>,
    )
    await engines[0]!.idle()
    await settled()
    const sheet = SheetHarness.named(ember(), 'Budget')
    assert.strictEqual(await sheet.count(), 1, 'the grid is named Budget')
    assert.strictEqual(await sheet.text('A1'), 'Cost')
    assert.strictEqual(await sheet.text('A2'), '12.50', 'the number format')
    assert.strictEqual(await sheet.text('B2'), '25', 'the A1 formula')
    assert.strictEqual(await sheet.text('B3'), '25', 'the SUM over a range')
    await a11yAuditChecked()
  })

  /** One sheet with the text in A1. */
  const sheets = (text: string) => [
    { name: 'Budget', rows: 5, cols: 2, cells: [{ ref: 'A1', value: text }] },
  ]
  /** The spec of `sheets`, and it changes as a model streams it. */
  class Streamed {
    @tracked doc: Spec = streamed('First')
  }
  const streamed = (text: string): Spec => ({
    root: 'sheet',
    elements: {
      sheet: { type: 'LatticeSheet', props: { label: 'Budget', sheets: sheets(text) } },
    },
    state: {},
  })
  /** An engine with a load that the test ends, and a record of `dispose`. */
  class HeldEngine extends MiniEngine {
    disposed = false
    release = () => {}
    held: Promise<void> | null = null
    hold() {
      this.held = new Promise(resolve => (this.release = resolve))
      return this
    }
    override async load(doc: Parameters<MiniEngine['load']>[0]) {
      await this.held
      await super.load(doc)
    }
    dispose() {
      this.disposed = true
    }
  }
  class BrokenEngine extends HeldEngine {
    override load() {
      return Promise.reject(new Error('no wasm'))
    }
  }

  test('new sheets in the spec replace the sheet, and each old engine ends', async function (assert) {
    const engines: HeldEngine[] = []
    const registry = createLatticeSheetRegistry({
      engine: () => {
        const engine = new HeldEngine()
        engines.push(engine)
        return engine
      },
    })
    const view = new Streamed()
    await render(
      <template>
        <Render @spec={{view.doc}} @catalog={{latticeSheetCatalog}} @registry={{registry}} />
      </template>,
    )
    const sheet = SheetHarness.named(ember(), 'Budget')
    assert.strictEqual(await sheet.text('A1'), 'First')
    view.doc = streamed('Second')
    await settled()
    assert.strictEqual(await sheet.count(), 1)
    assert.strictEqual(await sheet.text('A1'), 'Second')
    assert.deepEqual(
      engines.map(engine => engine.disposed),
      [true, false],
    )
    await a11yAuditChecked()
    await clearRender()
    assert.deepEqual(
      engines.map(engine => engine.disposed),
      [true, true],
    )
  })

  test('a slow load of old sheets does not replace the new sheets', async function (assert) {
    const slow = new HeldEngine().hold()
    const fast = new HeldEngine()
    const engines = [slow, fast]
    const registry = createLatticeSheetRegistry({ engine: () => engines.shift()! })
    const view = new Streamed()
    const done = render(
      <template>
        <Render @spec={{view.doc}} @catalog={{latticeSheetCatalog}} @registry={{registry}} />
      </template>,
    )
    await new Promise(resolve => setTimeout(resolve, 50))
    view.doc = streamed('Second')
    await new Promise(resolve => setTimeout(resolve, 50))
    slow.release()
    await done
    await settled()
    assert.strictEqual(await SheetHarness.named(ember(), 'Budget').text('A1'), 'Second')
    assert.true(slow.disposed, 'the old engine ends')
    assert.false(fast.disposed)
    await a11yAuditChecked()
  })

  test('the edits of the user stay when a different part of the spec changes', async function (assert) {
    const engines: HeldEngine[] = []
    const registry = createLatticeSheetRegistry({
      engine: () => {
        const engine = new HeldEngine()
        engines.push(engine)
        return engine
      },
    })
    const view = new Streamed()
    await render(
      <template>
        <Render @spec={{view.doc}} @catalog={{latticeSheetCatalog}} @registry={{registry}} />
      </template>,
    )
    const sheet = SheetHarness.named(ember(), 'Budget')
    await sheet.select('A1')
    await sheet.enterFormula('Mine')
    assert.strictEqual(await sheet.text('A1'), 'Mine')
    // The state, then a prop of the same element. The `sheets` are equal each time.
    view.doc = { ...streamed('First'), state: { note: 'typed' } }
    await settled()
    assert.strictEqual(await sheet.text('A1'), 'Mine', 'after a change of the state')
    const taller = streamed('First')
    taller.elements['sheet']!.props = { ...taller.elements['sheet']!.props, height: 300 }
    view.doc = taller
    await settled()
    assert.strictEqual(await sheet.text('A1'), 'Mine', 'after a change of the height')
    assert.deepEqual(
      engines.map(engine => engine.disposed),
      [false],
      'the first engine stays, and the component makes no other one',
    )
    await a11yAuditChecked()
  })

  test('the sheet shows while a model streams changes faster than a load', async function (assert) {
    const engines = [new HeldEngine().hold(), new HeldEngine().hold(), new HeldEngine().hold()]
    const queue = [...engines]
    const registry = createLatticeSheetRegistry({ engine: () => queue.shift()! })
    const view = new Streamed()
    const done = render(
      <template>
        <Render @spec={{view.doc}} @catalog={{latticeSheetCatalog}} @registry={{registry}} />
      </template>,
    )
    await until(() => Promise.resolve(queue.length === 2))
    view.doc = streamed('Second')
    await until(() => Promise.resolve(queue.length === 1))
    view.doc = streamed('Third')
    await until(() => Promise.resolve(queue.length === 0))
    const sheet = SheetHarness.named(ember(), 'Budget')
    engines[0]!.release()
    await until(async () => (await sheet.count()) === 1, { message: 'the first sheet' })
    assert.strictEqual(await sheet.text('A1'), 'First', 'the newer loads did not end')
    // The two loads end in one task, so the second sheet does not render.
    engines[1]!.release()
    engines[2]!.release()
    await done
    await settled()
    assert.strictEqual(await sheet.text('A1'), 'Third')
    assert.deepEqual(
      engines.map(engine => engine.disposed),
      [true, true, false],
    )
    await a11yAuditChecked()
  })

  test('a load that failed runs again on the next change of the spec', async function (assert) {
    const engines = [new BrokenEngine(), new HeldEngine()]
    const registry = createLatticeSheetRegistry({ engine: () => engines.shift()! })
    const view = new Streamed()
    await render(
      <template>
        <Render @spec={{view.doc}} @catalog={{latticeSheetCatalog}} @registry={{registry}} />
      </template>,
    )
    const sheet = SheetHarness.named(ember(), 'Budget')
    assert.strictEqual(await sheet.count(), 0)
    view.doc = { ...streamed('First'), state: { note: 'typed' } }
    await settled()
    assert.strictEqual(await sheet.text('A1'), 'First')
    await a11yAuditChecked()
  })

  /** The spec of `streamed`, after a change of the state: the user typed in a text field. */
  const typedElsewhere = (text: string): Spec => ({
    ...streamed(text),
    state: { note: 'typed' },
  })

  test('an open editor closes with the old sheet, and its text does not show as saved', async function (assert) {
    const engines: HeldEngine[] = []
    const registry = createLatticeSheetRegistry({
      engine: () => {
        const engine = new HeldEngine()
        engines.push(engine)
        return engine
      },
    })
    const view = new Streamed()
    await render(
      <template>
        <Render @spec={{view.doc}} @catalog={{latticeSheetCatalog}} @registry={{registry}} />
      </template>,
    )
    const sheet = SheetHarness.named(ember(), 'Budget')
    await sheet.edit('A2', 'Saved')
    await settled()
    assert.strictEqual(await sheet.text('A2'), 'Saved')
    const old = engines[0]!.applied.length
    await sheet.openEditor('A1')
    await sheet.typeInEditor('Typed')
    // The state changes: the editor and its text stay.
    view.doc = typedElsewhere('First')
    await settled()
    assert.strictEqual(await sheet.editorValue(), 'Typed')
    // The model changes the sheets.
    view.doc = streamed('Second')
    await settled()
    await sheet.select('A1')
    assert.false(await sheet.isEditorOpen(), 'the editor closes with its sheet')
    assert.strictEqual(await sheet.text('A1'), 'Second')
    assert.strictEqual((await sheet.grid.live()).edit, '', 'nothing says that the text is saved')
    await sheet.undo()
    await settled()
    assert.strictEqual(engines[0]!.applied.length, old, 'an undo does not go to the old sheet')
    // The new sheet saves the edits of the user.
    await sheet.edit('A1', 'Mine')
    await settled()
    assert.strictEqual(await sheet.text('A1'), 'Mine')
    assert.strictEqual((await sheet.grid.live()).edit, 'Saved A')
    await a11yAuditChecked()
  })

  test('the edits stay after new sheets that failed to load, until other sheets load', async function (assert) {
    const engines = [new HeldEngine(), new BrokenEngine(), new HeldEngine()]
    const registry = createLatticeSheetRegistry({ engine: () => engines.shift()! })
    const view = new Streamed()
    await render(
      <template>
        <Render @spec={{view.doc}} @catalog={{latticeSheetCatalog}} @registry={{registry}} />
      </template>,
    )
    const sheet = SheetHarness.named(ember(), 'Budget')
    view.doc = streamed('Second')
    await settled()
    await sheet.edit('A1', 'Mine')
    await settled()
    await sheet.openEditor('A2')
    await sheet.typeInEditor('Typed')
    view.doc = typedElsewhere('Second')
    await settled()
    assert.strictEqual(await sheet.text('A1'), 'Mine', 'after a change of the state')
    assert.strictEqual(await sheet.editorValue(), 'Typed')
    // The model takes its change back: the spec has the sheets on the page again.
    view.doc = streamed('First')
    await settled()
    assert.strictEqual(await sheet.text('A1'), 'Mine', 'after the first sheets again')
    assert.strictEqual(await sheet.editorValue(), 'Typed')
    assert.strictEqual(engines.length, 1, 'no other load')
    view.doc = streamed('Third')
    await settled()
    assert.strictEqual(await sheet.text('A1'), 'Third')
    await a11yAuditChecked()
  })

  test('the edits stay when the first sheets come back during the load of other sheets', async function (assert) {
    const second = new HeldEngine().hold()
    const engines = [new HeldEngine(), second, new HeldEngine()]
    const registry = createLatticeSheetRegistry({ engine: () => engines.shift()! })
    const view = new Streamed()
    await render(
      <template>
        <Render @spec={{view.doc}} @catalog={{latticeSheetCatalog}} @registry={{registry}} />
      </template>,
    )
    const sheet = SheetHarness.named(ember(), 'Budget')
    await sheet.edit('A1', 'Mine')
    view.doc = streamed('Second')
    await until(() => Promise.resolve(engines.length === 1))
    view.doc = streamed('First')
    // Not `settled()`: the load of the second sheets did not end.
    await rerender()
    second.release()
    await settled()
    assert.strictEqual(await sheet.text('A1'), 'Mine')
    assert.true(second.disposed, 'the load is too old')
    assert.strictEqual(engines.length, 1, 'no other load')
    await a11yAuditChecked()
  })

  test('a load that failed before the first sheet shows does not run again over it', async function (assert) {
    const first = new HeldEngine().hold()
    const engines = [first, new BrokenEngine(), new HeldEngine()]
    const registry = createLatticeSheetRegistry({ engine: () => engines.shift()! })
    const view = new Streamed()
    const done = render(
      <template>
        <Render @spec={{view.doc}} @catalog={{latticeSheetCatalog}} @registry={{registry}} />
      </template>,
    )
    await until(() => Promise.resolve(engines.length === 2))
    view.doc = streamed('Second')
    await until(() => Promise.resolve(engines.length === 1))
    first.release()
    await done
    await settled()
    const sheet = SheetHarness.named(ember(), 'Budget')
    await sheet.edit('A1', 'Mine')
    view.doc = typedElsewhere('Second')
    await settled()
    assert.strictEqual(await sheet.text('A1'), 'Mine')
    assert.strictEqual(engines.length, 1, 'no other load')
    await a11yAuditChecked()
  })

  test('a load that is too old does not replace the sheets that the spec has now', async function (assert) {
    const held = [new HeldEngine().hold(), new HeldEngine().hold(), new HeldEngine().hold()]
    const engines = [...held]
    const registry = createLatticeSheetRegistry({ engine: () => engines.shift()! })
    const view = new Streamed()
    const done = render(
      <template>
        <Render @spec={{view.doc}} @catalog={{latticeSheetCatalog}} @registry={{registry}} />
      </template>,
    )
    await until(() => Promise.resolve(engines.length === 2))
    view.doc = streamed('Second')
    await until(() => Promise.resolve(engines.length === 1))
    view.doc = streamed('First')
    await until(() => Promise.resolve(engines.length === 0))
    held[0]!.release()
    const sheet = SheetHarness.named(ember(), 'Budget')
    await until(async () => (await sheet.count()) === 1, { message: 'the first sheet' })
    held[1]!.release()
    held[2]!.release()
    await done
    await settled()
    assert.strictEqual(await sheet.text('A1'), 'First')
    assert.deepEqual(
      held.map(engine => engine.disposed),
      [false, true, true],
      'the first sheet, and the edits of the user in it, stay',
    )
    await a11yAuditChecked()
  })

  test('an `engine` function that throws is a load that failed', async function (assert) {
    let broken = true
    const registry = createLatticeSheetRegistry({
      engine: () => {
        if (broken) throw new Error('no worker')
        return new HeldEngine()
      },
    })
    const errors: string[] = []
    const onError = (error: Error) => errors.push(error.message)
    const view = new Streamed()
    await render(
      <template>
        <Render
          @spec={{view.doc}}
          @catalog={{latticeSheetCatalog}}
          @registry={{registry}}
          @onError={{onError}}
        />
      </template>,
    )
    assert.deepEqual(errors, ['The sheet did not load: no worker'])
    broken = false
    view.doc = typedElsewhere('First')
    await settled()
    assert.strictEqual(await SheetHarness.named(ember(), 'Budget').text('A1'), 'First')
    await a11yAuditChecked()
  })

  test('an engine that cannot load is reported', async function (assert) {
    const broken = new BrokenEngine()
    const registry = createLatticeSheetRegistry({ engine: () => broken })
    const errors: string[] = []
    const onError = (error: Error) => errors.push(error.message)
    const doc = spec()
    await render(
      <template>
        <Render
          @spec={{doc}}
          @catalog={{latticeSheetCatalog}}
          @registry={{registry}}
          @onError={{onError}}
        />
      </template>,
    )
    assert.deepEqual(errors, ['The sheet did not load: no wasm'])
    assert.true(broken.disposed)
  })
})
