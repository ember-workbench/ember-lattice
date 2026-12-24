// The `LatticeSheet` catalog entry (`@ember-lattice/marquetry/sheet`): cells by A1 ref, with
// formulas in A1 form, on the engine that the app gives.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { clearRender, render, settled } from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import { ember } from '@harnessed-ts/ember'
import { SheetHarness } from '@ember-lattice/test-support'
import { Render } from '@ember-marquetry/ember'
import type { Spec } from '@ember-marquetry/core'
import { createLatticeSheetRegistry, latticeSheetCatalog } from '@ember-lattice/marquetry/sheet'
import { MiniEngine } from 'test-app/sheet/mini-engine'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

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

  test('an engine that cannot load is reported', async function (assert) {
    class BrokenEngine extends HeldEngine {
      override load() {
        return Promise.reject(new Error('no wasm'))
      }
    }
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
