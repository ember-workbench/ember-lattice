// Server-side tree data (ADR 0022): the server row model loads the children of a tree row when
// the row expands. Each level has its own block cache.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { until } from '../helpers/until.ts'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import { arrayDataSource, ServerRowModel } from '@ember-lattice/data'
import { constructTable } from '@ember-lattice/core'
import type { AllowList, RowsRequest, RowsResponse } from '@ember-lattice/protocol'
import { serverFeatures } from 'test-app/data/fixtures'

interface Folder {
  id: number
  parent_id: number | null
  name: string
  size: number
}

const ROW_H = 32
/** The name cell of a 0-based data row of the Folders treegrid. */
const nameCell = (rowIndex: number) =>
  GridHarness.named(ember(), 'Folders', [], 'treegrid').cell(rowIndex, 'name')
/** Waits until a read of the name cell is the value (the row can still be absent). */
const nameReads = (rowIndex: number, read: 'text' | 'groupLabel', value: string) =>
  until(
    async () =>
      (await nameCell(rowIndex)
        [read]()
        .catch(() => undefined)) === value,
    {
      message: `row ${rowIndex} ${read} ${value}`,
    },
  )

const allow: AllowList = [
  { name: 'id', type: 'number', key: true, sort: true },
  { name: 'parent_id', type: 'number', parent: true },
  { name: 'name', type: 'string', sort: true },
  { name: 'size', type: 'number', sort: true },
]
const folders: Folder[] = [
  { id: 1, parent_id: null, name: 'docs', size: 10 },
  { id: 2, parent_id: null, name: 'src', size: 20 },
  { id: 3, parent_id: null, name: 'empty', size: 5 },
  { id: 4, parent_id: 2, name: 'api', size: 7 },
  { id: 5, parent_id: 2, name: 'ui', size: 3 },
  { id: 6, parent_id: 1, name: 'readme', size: 1 },
  { id: 8, parent_id: 4, name: 'v1', size: 2 },
  { id: 9, parent_id: 4, name: 'v2', size: 6 },
]

module('Data | server row model | tree data', function (hooks) {
  setupRenderingTest(hooks)

  test('tree rows load their children lazily on expand', async function (assert) {
    const inner = arrayDataSource(folders, allow)
    const requests: RowsRequest[] = []
    const source = {
      ...inner,
      getRows(request: RowsRequest, signal: AbortSignal): Promise<RowsResponse<Folder>> {
        requests.push(request)
        return inner.getRows(request, signal)
      },
    }
    const table = constructTable({
      features: serverFeatures,
      columns: [
        { id: 'name', accessorKey: 'name', header: 'Name', size: 160 },
        { id: 'size', accessorKey: 'size', header: 'Size', size: 100 },
      ],
      data: [] as Folder[],
      manualSorting: true,
      manualFiltering: true,
      manualGrouping: true,
    })
    const model = new ServerRowModel({
      source,
      table,
      blockSize: 20,
      tree: { key: 'id', label: 'name' },
    })
    await render(
      <template>
        <LatticeGrid @table={{table}} @rowModel={{model}} @label="Folders" @rowHeight={{ROW_H}} />
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Folders', [], 'treegrid')
    await until(
      () =>
        nameCell(0)
          .isExpandable()
          .catch(() => false),
      { message: 'the roots' },
    )
    // Three roots; the header row is not a data row.
    await grid.rowCount().should.equal(3)
    assert.deepEqual(requests.length, 1, 'one request for the roots')
    assert.deepEqual(requests[0]?.tree, { keys: [] })
    await nameCell(0).level().should.equal(1)
    await nameCell(0).isExpanded().should.be.false()
    // A tree row with children shows its child count.
    await nameCell(0).groupLabel().should.equal('docs (1)')
    await nameCell(1).groupLabel().should.equal('src (2)')
    await nameCell(2).level().should.equal(1)
    // A row with no children is not expandable.
    await nameCell(2).isExpandable().should.be.false()
    await nameCell(2).text().should.equal('empty')

    await nameCell(1).toggleGroup()
    await nameReads(2, 'groupLabel', 'api (2)')
    assert.deepEqual(requests.at(-1)?.tree, { keys: [2] }, 'the children load on expand')
    await nameCell(1).isExpanded().should.be.true()
    await nameCell(2).level().should.equal(2)
    await nameCell(2).isExpanded().should.be.false()
    await nameCell(3).level().should.equal(2)
    await nameCell(3).isExpandable().should.be.false()
    await nameCell(3).text().should.equal('ui')
    await grid.rowCount().should.equal(5)

    await nameCell(2).toggleGroup()
    await nameReads(3, 'text', 'v1')
    assert.deepEqual(requests.at(-1)?.tree, { keys: [2, 4] }, 'the path of keys to the parent')
    await nameCell(3).level().should.equal(3)
    await nameCell(4).text().should.equal('v2')
    await nameCell(5).text().should.equal('ui')
    await a11yAuditChecked()

    await nameCell(1).toggleGroup()
    await nameReads(2, 'text', 'empty')
    // A collapse hides the levels below.
    await grid.rowCount().should.equal(3)
    await a11yAuditChecked()
  })
})
