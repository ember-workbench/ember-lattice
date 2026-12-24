import { module, test } from 'qunit'
import { setupApplicationTest } from 'docs-app/tests/helpers'
import { visit, waitFor } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GuidePageHarness } from 'docs-app/tests/helpers/guide-harness'
import { until } from 'docs-app/tests/helpers/until'
import { a11yAudit } from 'ember-a11y-testing/test-support'

/**
 * Every guide page, as `<section>/<page>.md`, straight from docs-app/app/templates: a new page
 * is tested as soon as it exists, with no list to edit.
 */
const PAGES = Object.keys(
  import.meta.glob('../../app/templates/**/*.md', { query: '?raw', import: 'default' }),
)
  .map(path => path.replace('../../app/templates/', ''))
  .sort()

/** The sections, in the order of app/templates/meta.json. */
const SECTIONS = [
  'start',
  'demos',
  'surfaces',
  'features',
  'data',
  'design',
  'migrate',
  'reference',
]

module('Acceptance | guide pages', function (hooks) {
  setupApplicationTest(hooks)

  test('every section of the plan has pages', function (assert) {
    const sections = new Set(PAGES.map(page => page.split('/')[0]))
    for (const section of SECTIONS) assert.true(sections.has(section), section)
  })

  for (const page of PAGES) {
    test(`${page} renders`, async function () {
      await visit(`/${page}`)
      await waitFor('.guide-prose h1, .guide-error', { timeout: 15000 })
      const guide = new GuidePageHarness(ember())
      await guide.error().should.be.null()
      await guide.title().should.not.be.null()
      // Every section heading links to itself, so it can be shared.
      await guide.headingsWithoutAnchor().should.eql([])
      // Every <Example> on the page found its file and rendered it.
      await until(async () => (await guide.examplesWithoutPreview()).length === 0, {
        timeout: 30000,
        message: 'every example rendered',
      })
      await guide.examplesWithoutPreview().should.eql([])
      await a11yAudit()
    })
  }

  test('the sidebar lists the sections and pages in order', async function () {
    await visit('/start/introduction.md')
    await waitFor('.guide-prose h1', { timeout: 15000 })
    const guide = new GuidePageHarness(ember())
    // The sections, in the order of the plan. A section's label is its own text, without the
    // list of its pages.
    await guide
      .sections()
      .should.eql([
        'Start',
        'Demos',
        'Surfaces',
        'Features',
        'Data',
        'Design',
        'Migrate',
        'Reference',
      ])
    await guide.activeLink().should.equal('Introduction')
  })

  test('the guide starts at the landing page', async function () {
    await visit('/')
    await waitFor('.guide-prose h1', { timeout: 15000 })
    await new GuidePageHarness(ember()).title().should.equal('One grid for every collection')
  })
})
