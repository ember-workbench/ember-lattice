import { describe, expect, it } from 'vitest'
import { FakeEngine } from './fake-engine.ts'
import { Workbook } from '../src/index.ts'
import type { ConditionalRule, WorkbookDoc } from '../src/index.ts'

const at = (row: string, col: string) => ({ row, col })
const area = (r0: string, c0: string, r1 = r0, c1 = c0) => ({ start: at(r0, c0), end: at(r1, c1) })

async function setup(doc: Partial<WorkbookDoc> = {}, locale?: string) {
  const engine = new FakeEngine()
  const book = new Workbook(engine, { locale })
  const sheet = (id: string) => ({
    id,
    name: id === 's1' ? 'Main' : 'Data',
    rows: ['r1', 'r2', 'r3', 'r4'],
    cols: ['c1', 'c2'],
    cells: [],
  })
  await book.load({ sheets: [sheet('s1'), sheet('s2')], ...doc })
  return { book, engine, s1: book.sheet('s1') }
}

describe('Workbook: the text of the editor', () => {
  it.each([123_456_789_012, 1_234_567_890, 0.123_456_789_012_3, -2.5, 1e21])(
    'gives the full value of %d, so an edit with no change keeps it',
    async value => {
      const { book, s1 } = await setup({}, 'de-DE')
      await book.apply([{ type: 'setCell', sheet: 's1', row: 'r1', col: 'c1', value }])
      await book.setInput('s1', 'r1', 'c1', book.formulaText('s1', 'r1', 'c1'))
      expect(s1.cell('r1', 'c1')?.value).toBe(value)
    },
  )
})

describe('Workbook: list validation', () => {
  it('takes an option that reads as a boolean or a number', async () => {
    const { book } = await setup()
    await book.apply([
      {
        type: 'addValidation',
        sheet: 's1',
        validation: {
          id: 'l',
          range: area('r1', 'c1'),
          rule: { kind: 'list', values: ['TRUE', 'FALSE', '1.0'] },
        },
      },
    ])
    for (const option of ['TRUE', 'FALSE', '1.0']) {
      expect(await book.setInput('s1', 'r1', 'c1', option)).toEqual({ ok: true })
    }
    expect(await book.setInput('s1', 'r1', 'c1', '2')).toMatchObject({ ok: false })
  })
})
