import { module, test } from 'qunit'
import { setupApplicationTest } from 'docs-app/tests/helpers'
import { visit, waitFor } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { ApiReferenceHarness } from 'docs-app/tests/helpers/guide-harness'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import API_PACKAGES from 'docs-app/api-packages.json'

const moduleOf = (id: string) => `[data-test-api-module="${id}"]`
const exportOf = (name: string) => `[data-test-api-export="${name}"]`

const reference = () => new ApiReferenceHarness(ember())

/** Opens a module of the page's reference, and waits for its docs to render. */
async function open(id: string, expected: string) {
  await reference().toggle(id)
  await waitFor(`${moduleOf(id)} ${expected}`, { timeout: 20000 })
}

/**
 * The Reference pages come from each package's type declarations (Kolay's TypeDoc JSON, refined
 * by api-docs.mjs): every public module, and opened, each export's docs.
 */
module('Acceptance | API reference', function (hooks) {
  setupApplicationTest(hooks)

  test('each package has its page, and the page lists its modules', async function () {
    for (const name of API_PACKAGES) {
      const page = name.replace('@ember-lattice/', '')
      await visit(`/reference/${page}.md`)
      await waitFor(`[data-test-api-reference="${name}"] [data-test-api-module]`, {
        timeout: 20000,
      })
      await reference().count().should.include('modules')
    }
  })

  // The protocol, not the engine: the engine has hundreds of exports, and to render all their
  // docs at once takes longer than the browser timeout of the test runner on a busy machine.
  test("a plain TypeScript package: a function's docs", async function () {
    await visit('/reference/protocol.md')
    await waitFor('[data-test-api-module]', { timeout: 20000 })
    // Modules start closed.
    await reference().isOpen('index').should.be.false()
    await reference().summary('index').should.include('@ember-lattice/protocol')
    await open('index', `${exportOf('parseRowsRequest')} .typedoc__declaration`)
    await reference().exportKind('parseRowsRequest').should.equal('function')
    await reference().importText('index').should.include("from '@ember-lattice/protocol'")
    await a11yAudit()
  })

  test("an open module's import line is highlighted as TypeScript", async function () {
    await visit('/reference/protocol.md')
    await waitFor('[data-test-api-module]', { timeout: 20000 })
    // A closed module has no import line.
    await reference().importText('index').should.be.null()

    await open('index', `${exportOf('parseRowsRequest')} .typedoc__declaration`)
    // Shiki highlights the line.
    await reference().isImportHighlighted('index').should.be.true()
    // The text of the line.
    await reference().importText('index').should.include("from '@ember-lattice/protocol'")
    // The keywords are tokens.
    await reference().importTokens('index').should.include('import')
    await reference().importTokens('index').should.include('from')
    await a11yAudit()
  })

  test("the surfaces: a component's arguments", async function () {
    await visit('/reference/ember.md')
    await waitFor('[data-test-api-module]', { timeout: 20000 })
    await open('index', `${exportOf('LatticeGrid')} .typedoc__component-signature__arg`)
    await reference().exportKind('LatticeGrid').should.equal('component')
    await reference().componentArgs('LatticeGrid').should.include('@table')
    await reference().componentArgs('LatticeGrid').should.include('@label')
    await reference().componentArgs('LatticeGrid').should.include('@rowHeight')
    await reference().componentArgs('LatticeGrid').should.include('@rowModel')
    await a11yAudit()
  })

  test('the harnesses of the test support', async function () {
    await visit('/reference/test-support.md')
    await waitFor('[data-test-api-module]', { timeout: 20000 })
    // One entry point.
    await reference().moduleIds().should.eql(['index'])
    await open('index', `${exportOf('GridHarness')} .typedoc__declaration`)
    await reference().exportText('GridHarness').should.include('rowCount')
    await a11yAudit()
  })
})
