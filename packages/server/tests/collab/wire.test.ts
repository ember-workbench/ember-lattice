import { describe, expect, it } from 'vitest'
import { COLLAB_LIMITS, parseClientMessage } from '../../src/index'

const submit = (ops: unknown[], extra: Record<string, unknown> = {}) => ({
  v: 1,
  type: 'submit',
  docId: 'd1',
  clientId: 'a',
  opId: 'a-1',
  baseSeq: 0,
  ops,
  ...extra,
})

const setCell = { type: 'setCell', sheet: 's1', row: 'r1', col: 'c1', value: 2 }

describe('parseClientMessage', () => {
  it('accepts join, submit and presence messages and gives a fresh copy', () => {
    const join = { v: 1, type: 'join', docId: 'd1', clientId: 'a', sinceSeq: null, name: 'Ann' }
    expect(parseClientMessage(join)).toEqual({ ok: true, message: join })
    const input = submit([setCell, { type: 'insertRows', sheet: 's1', ids: ['n1'], before: null }])
    const out = parseClientMessage(input)
    expect(out).toEqual({ ok: true, message: input })
    if (out.ok) expect(out.message).not.toBe(input)
    const presence = {
      v: 1,
      type: 'presence',
      docId: 'd1',
      cursor: { sheet: 's1', row: 'r1', col: 'c1' },
      selection: { sheet: 's1', start: { row: 'r1', col: 'c1' }, end: { row: 'r2', col: 'c2' } },
      editing: null,
    }
    expect(parseClientMessage(presence)).toEqual({ ok: true, message: presence })
  })

  it('accepts each op type', () => {
    const range = { sheet: 's1', start: { row: 'r1', col: 'c1' }, end: { row: 'r2', col: 'c2' } }
    const ops = [
      { type: 'setCell', sheet: 's1', row: 'r1', col: 'c1', formula: '=SUM({{c1,r2:c1,r3}})' },
      { type: 'setCell', sheet: 's1', row: 'r1', col: 'c1', value: { error: '#DIV/0!' } },
      { type: 'setCell', sheet: 's1', row: 'r1', col: 'c1' },
      { type: 'deleteRows', sheet: 's1', ids: ['r1'] },
      { type: 'insertCols', sheet: 's1', ids: ['k1'], before: 'c1' },
      { type: 'deleteCols', sheet: 's1', ids: ['c2'] },
      { type: 'setFormat', range, format: '0.00' },
      { type: 'setStyle', range, style: { bold: true, border: { top: '1px solid #000' } } },
      { type: 'merge', range },
      { type: 'unmerge', range },
      { type: 'setName', name: 'Total', ref: '{{s1!c1,r1}}' },
      { type: 'addSheet', id: 's2', name: 'Data', rows: ['q1'], cols: ['k1'] },
      { type: 'renameSheet', id: 's2', name: 'Data 2' },
      { type: 'removeSheet', id: 's2' },
      { type: 'setNote', sheet: 's1', row: 'r1', col: 'c1', note: 'Check this' },
      { type: 'setNote', sheet: 's1', row: 'r1', col: 'c1', note: null },
      { type: 'freeze', sheet: 's1', rows: 1, cols: 2 },
      { type: 'resizeCols', sheet: 's1', sizes: { c1: 150.5, c2: null } },
      { type: 'resizeRows', sheet: 's1', sizes: { r1: 40 } },
    ]
    expect(parseClientMessage(submit(ops))).toEqual({ ok: true, message: submit(ops) })
  })

  it.each([
    ['not an object', 'hello'],
    ['an unknown version', { ...submit([setCell]), v: 2 }],
    ['an unknown type', { v: 1, type: 'hack', docId: 'd1' }],
    ['an unknown key', { ...submit([setCell]), admin: true }],
    ['an unknown op key', submit([{ ...setCell, extra: 1 }])],
    ['an unknown op type', submit([{ type: 'dropTable', sheet: 's1' }])],
    ['a bad ID', submit([{ ...setCell, row: 'r 1' }])],
    [
      'a prototype key',
      JSON.parse('{"v":1,"type":"join","docId":"d","clientId":"a","sinceSeq":null,"__proto__":{}}'),
    ],
    ['a value that is not finite', submit([{ ...setCell, value: Infinity }])],
    ['an unknown error value', submit([{ ...setCell, value: { error: '=HACK()' } }])],
    [
      'a formula without =',
      submit([{ type: 'setCell', sheet: 's1', row: 'r1', col: 'c1', formula: 'SUM(1)' }]),
    ],
    ['a lone surrogate', submit([{ ...setCell, value: 'a\uD800' }])],
    ['a bad sheet name', submit([{ type: 'renameSheet', id: 's1', name: 'a/b' }])],
    ['a negative frozen count', submit([{ type: 'freeze', sheet: 's1', rows: -1, cols: 0 }])],
    [
      'a frozen count that is not an integer',
      submit([{ type: 'freeze', sheet: 's1', rows: 1.5, cols: 0 }]),
    ],
    [
      'too long a note',
      submit([
        {
          type: 'setNote',
          sheet: 's1',
          row: 'r1',
          col: 'c1',
          note: 'x'.repeat(COLLAB_LIMITS.maxText + 1),
        },
      ]),
    ],
    ['a negative baseSeq', submit([setCell], { baseSeq: -1 })],
    ['too many ops', submit(Array.from({ length: COLLAB_LIMITS.maxOps + 1 }, () => setCell))],
    ['too long a string', submit([{ ...setCell, value: 'x'.repeat(COLLAB_LIMITS.maxText + 1) }])],
    [
      'too many IDs',
      submit([
        {
          type: 'deleteRows',
          sheet: 's1',
          ids: Array.from({ length: COLLAB_LIMITS.maxIds + 1 }, (_, i) => `r${i}`),
        },
      ]),
    ],
    ['a deep style', submit([{ type: 'setStyle', range: {}, style: { border: { top: {} } } }])],
    ['no sizes', submit([{ type: 'resizeCols', sheet: 's1', sizes: {} }])],
    ['sizes that are a list', submit([{ type: 'resizeCols', sheet: 's1', sizes: [100] }])],
    ['a size on a bad ID', submit([{ type: 'resizeRows', sheet: 's1', sizes: { 'r 1': 40 } }])],
    ['a string size', submit([{ type: 'resizeCols', sheet: 's1', sizes: { c1: '100' } }])],
    ['a bool size', submit([{ type: 'resizeCols', sheet: 's1', sizes: { c1: true } }])],
    [
      'a size that is not finite',
      submit([{ type: 'resizeRows', sheet: 's1', sizes: { r1: Infinity } }]),
    ],
    ['a resize without sizes', submit([{ type: 'resizeCols', sheet: 's1' }])],
    [
      'too many sizes',
      submit([
        {
          type: 'resizeCols',
          sheet: 's1',
          sizes: Object.fromEntries(
            Array.from({ length: COLLAB_LIMITS.maxIds + 1 }, (_, i) => [`c${i}`, 100]),
          ),
        },
      ]),
    ],
  ])('rejects %s and never throws', (_name, input) => {
    const out = parseClientMessage(input)
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.error).toMatch(/\S/)
  })
})
