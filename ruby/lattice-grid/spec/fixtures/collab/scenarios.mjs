// The client message sequences of the cross-implementation fixture. Each step is
// ['connect', client], ['send', client, message] or ['close', client].

const join = (clientId, sinceSeq = 0, name) => [
  'send',
  clientId,
  { v: 1, type: 'join', docId: 'd1', clientId, sinceSeq, ...(name ? { name } : {}) },
]
const submit = (clientId, opId, ops, baseSeq = 0) => [
  'send',
  clientId,
  { v: 1, type: 'submit', docId: 'd1', clientId, opId, baseSeq, ops },
]
const open = (clientId, sinceSeq = 0, name) => [['connect', clientId], join(clientId, sinceSeq, name)]
const set = (row, col, value, sheet = 's1') => ({ type: 'setCell', sheet, row, col, value })
const formula = (row, col, f, sheet = 's1') => ({ type: 'setCell', sheet, row, col, formula: f })
const note = (row, col, text, sheet = 's1') => ({ type: 'setNote', sheet, row, col, note: text })
const freeze = (rows, cols, sheet = 's1') => ({ type: 'freeze', sheet, rows, cols })
const cols = (sizes, sheet = 's1') => ({ type: 'resizeCols', sheet, sizes })
const rows = (sizes, sheet = 's1') => ({ type: 'resizeRows', sheet, sizes })
const range = (r0, c0, r1, c1, sheet = 's1') => ({
  sheet,
  start: { row: r0, col: c0 },
  end: { row: r1, col: c1 },
})

const base = () => ({
  sheets: [
    {
      id: 's1',
      name: 'Sheet1',
      rows: ['r1', 'r2', 'r3', 'r4'],
      cols: ['c1', 'c2'],
      cells: [
        { row: 'r1', col: 'c1', value: 2 },
        { row: 'r2', col: 'c1', value: 3 },
        { row: 'r4', col: 'c1', formula: '=SUM({{c1,r1:c1,r3}})' },
      ],
    },
  ],
})

export const SCENARIOS = [
  {
    name: 'a delete of all the rows of a range',
    doc: base(),
    snapshotEvery: 100,
    steps: [...open('a'), submit('a', 'a1', [{ type: 'deleteRows', sheet: 's1', ids: ['r1', 'r2', 'r3'] }])],
  },
  {
    name: 'values, formulas and recalc',
    doc: base(),
    snapshotEvery: 100,
    steps: [
      ...open('a', null, 'Ann'),
      ...open('b'),
      submit('a', 'a1', [set('r3', 'c1', 10)]),
      submit('b', 'b1', [
        formula('r1', 'c2', '=1/3'),
        formula('r2', 'c2', '=0.1+0.2'),
        formula('r3', 'c2', '=1/0'),
        set('r4', 'c2', true),
      ]),
      submit('a', 'a2', [set('r3', 'c1', '12'), set('r1', 'c1', { error: '#N/A' })], 2),
      submit('a', 'a3', [{ type: 'setCell', sheet: 's1', row: 'r1', col: 'c1' }], 3),
      submit('b', 'b2', [set('r3', 'c2', 9), formula('r3', 'c2', '={{c2,r1}}*3')], 4),
      submit('b', 'b3', [set('r2', 'c1', null), set('r2', 'c1', 7)], 5),
    ],
    docAt: [0, 2, 4],
  },
  {
    name: 'an edit to a deleted row',
    doc: base(),
    snapshotEvery: 100,
    steps: [
      ...open('a'),
      ...open('b'),
      formulaStep(),
      submit('a', 'a2', [{ type: 'deleteRows', sheet: 's1', ids: ['r2'] }], 1),
      submit('b', 'b1', [set('r2', 'c2', 7), set('r1', 'c2', 8)]),
      submit('b', 'b2', [set('r2', 'c2', 9)]),
      submit('b', 'b3', [{ type: 'deleteRows', sheet: 's1', ids: ['r2', 'r3', 'r3'] }]),
    ],
  },
  {
    name: 'late inserts, ranges and merges',
    doc: base(),
    snapshotEvery: 100,
    steps: [
      ...open('a'),
      ...open('b'),
      submit('a', 'a1', [{ type: 'deleteRows', sheet: 's1', ids: ['r2', 'r3'] }]),
      submit('b', 'b1', [
        { type: 'insertRows', sheet: 's1', ids: ['n1'], before: 'r3' },
        formula('r1', 'c2', '=SUM({{c1,r1:c1,r3}})'),
        { type: 'merge', range: range('r2', 'c1', 'r4', 'c2') },
        { type: 'setFormat', range: range('r1', 'c1', 'r3', 'c2'), format: '0.00' },
      ]),
      submit('b', 'b2', [{ type: 'insertRows', sheet: 's1', ids: ['n1'], before: null }]),
      submit('b', 'b3', [{ type: 'unmerge', range: range('n1', 'c1', 'r4', 'c2') }]),
    ],
  },
  {
    name: 'sheets, columns, names and styles',
    doc: base(),
    snapshotEvery: 3,
    steps: [
      ...open('a'),
      submit('a', 'a1', [
        { type: 'addSheet', id: 's2', name: 'Data', rows: ['q1', 'q2'], cols: ['k1'] },
        set('q1', 'k1', 4, 's2'),
        formula('q2', 'k1', '={{s1!c1,r1}}+{{k1,q1}}', 's2'),
        { type: 'setName', name: 'Total', ref: '{{s1!c1,r1:c1,r2}}' },
        formula('r3', 'c2', '=SUM(Total)'),
      ]),
      submit('a', 'a2', [
        { type: 'insertCols', sheet: 's1', ids: ['k9'], before: 'c2' },
        { type: 'setStyle', range: range('r1', 'c1', 'r2', 'k9'), style: { bold: true } },
        { type: 'setStyle', range: range('r4', 'c2', 'r4', 'c2'), style: { bold: true } },
        { type: 'renameSheet', id: 's2', name: 'Data 2' },
        { type: 'addSheet', id: 's3', name: 'data 2', rows: ['x'], cols: ['y'] },
      ]),
      submit('a', 'a3', [
        { type: 'deleteCols', sheet: 's1', ids: ['k9'] },
        formula('r1', 'c2', '=SUM({{c1,r1:k9,r2}})'),
        formula('r2', 'c2', '={{c1,r2}}'),
      ]),
      submit('a', 'a4', [{ type: 'deleteRows', sheet: 's1', ids: ['r2'] }]),
      submit('a', 'a5', [{ type: 'setStyle', range: range('r1', 'c1', 'r1', 'c1'), style: null }]),
      submit('a', 'a6', [{ type: 'removeSheet', id: 's2' }, { type: 'setName', name: 'Total', ref: null }]),
      submit('a', 'a7', [{ type: 'addSheet', id: 's2', name: 'Again', rows: ['x'], cols: ['y'] }]),
      submit('a', 'a8', [{ type: 'removeSheet', id: 's1' }]),
    ],
    docAt: [1, 3, 5],
  },
  {
    name: 'engine failure, links, resend and presence',
    doc: base(),
    snapshotEvery: 100,
    steps: [
      ...open('a', 0, 'Ann'),
      ...open('b', 0),
      submit('a', 'a1', [{ type: 'setName', name: 'Bad', ref: '((((' }]),
      submit('a', 'a2', [formula('r1', 'c2', '=((((')]),
      submit('a', 'a3', [set('r3', 'c1', 10)], 1),
      [
        'send',
        'a',
        {
          v: 1,
          type: 'presence',
          docId: 'd1',
          cursor: { sheet: 's1', row: 'r1', col: 'c1' },
          selection: range('r1', 'c1', 'r2', 'c2'),
          editing: null,
        },
      ],
      ['send', 'b', { v: 1, type: 'nope', docId: 'd1' }],
      ['send', 'b', 'hello'],
      submit('b', 'x1', [set('r1', 'c1', 1)]).map((x, i) => (i === 2 ? { ...x, clientId: 'z' } : x)),
      ['connect', 'c'],
      submit('c', 'c1', [set('r1', 'c1', 1)]),
      ['send', 'c', { v: 1, type: 'join', docId: 'nope', clientId: 'c', sinceSeq: null }],
      ['send', 'c', { v: 1, type: 'presence', docId: 'd1', cursor: null, selection: null, editing: null }],
      ['close', 'a'],
      ...open('a', 1),
      submit('a', 'a3', [set('r3', 'c1', 10)], 1),
      submit('a', 'a4', [], 2),
      ...open('d', 99),
      ...open('e', 2),
      ['close', 'b'],
    ],
  },
  {
    name: 'column and row sizes',
    doc: {
      sheets: [
        { ...base().sheets[0], colSizes: { c1: 150, c2: 5.5, gone: 80 }, rowSizes: { r2: 999 } },
      ],
    },
    snapshotEvery: 2,
    steps: [
      ...open('a'),
      ...open('b', null),
      submit('a', 'a1', [cols({ c1: 120.5, c2: null, zz: 5 }), rows({ r1: 20.5, r2: -3.5, r3: 1e308 })]),
      submit('a', 'a2', [cols({ zz: 1 }), rows({ r1: 30 }, 's9')], 1),
      submit('b', 'b1', [cols({ c3: 2000.5, c2: 19.5 }), rows({ r1: 399.5, r4: 33 })], 1),
      submit('a', 'a3', [{ type: 'deleteCols', sheet: 's1', ids: ['c1'] }, rows({ r1: null })], 2),
      submit('a', 'a4', [{ type: 'deleteRows', sheet: 's1', ids: ['r4'] }, cols({ c2: null, c3: null })], 3),
      ...open('c', null),
    ],
    docAt: [1, 3, 5],
  },
  {
    name: 'notes and frozen panes',
    doc: {
      sheets: [
        {
          ...base().sheets[0],
          frozen: { rows: 1, cols: 0 },
          cells: [...base().sheets[0].cells, { row: 'r3', col: 'c2', note: 'start' }],
        },
      ],
    },
    snapshotEvery: 2,
    steps: [
      ...open('a'),
      ...open('b', null),
      submit('a', 'a1', [note('r1', 'c1', 'hello'), freeze(2, 1)]),
      submit('a', 'a2', [note('r2', 'c2', 'x'), set('r2', 'c2', 5), formula('r1', 'c2', '={{c2,r2}}*2')], 1),
      submit('a', 'a3', [note('r1', 'c1', null), note('r3', 'c2', null), freeze(0, 0)], 2),
      submit('a', 'a4', [{ type: 'deleteRows', sheet: 's1', ids: ['r2'] }], 3),
      submit('b', 'b1', [note('r2', 'c1', 'late'), freeze(1, 1, 's9')], 1),
      submit('b', 'b2', [note('r1', 'zz', 'x'), freeze(3, 3), note('r1', 'c2', 'kept')], 1),
      submit('a', 'a5', [
        { type: 'addSheet', id: 's2', name: 'D', rows: ['q'], cols: ['k'] },
        freeze(1, 1, 's2'),
        note('q', 'k', 'n', 's2'),
      ], 5),
      ...open('c', null),
    ],
    docAt: [1, 3, 5],
  },
]

function formulaStep() {
  return submit('a', 'a1', [formula('r1', 'c2', '={{c1,r2}}+SUM({{c1,r1:c1,r3}})')])
}

const ok = { v: 1, type: 'submit', docId: 'd1', clientId: 'a', opId: 'a-1', baseSeq: 0 }
const sub = ops => ({ ...ok, ops })
const cell = { type: 'setCell', sheet: 's1', row: 'r1', col: 'c1', value: 2 }

export const PARSE_CASES = [
  { v: 1, type: 'join', docId: 'd1', clientId: 'a', sinceSeq: null, name: 'Ann' },
  { v: 1, type: 'join', docId: 'd1', clientId: 'a', sinceSeq: 4 },
  sub([cell, { type: 'insertRows', sheet: 's1', ids: ['n1'], before: null }]),
  sub([
    { type: 'setStyle', range: range('r1', 'c1', 'r2', 'c2'), style: { italic: false, align: 'center', valign: 'top', border: { left: 'x' } } },
    { type: 'setFormat', range: range('r1', 'c1', 'r2', 'c2'), format: null },
    { type: 'setName', name: '_x.y', ref: null },
  ]),
  'hello',
  null,
  [],
  { v: 2, type: 'join' },
  { v: '1', type: 'join' },
  { v: 1, type: 'hack', docId: 'd1' },
  { v: 1, type: 'join', docId: 'd1', clientId: 'a' },
  { v: 1, type: 'join', docId: 'd1', clientId: 'a', sinceSeq: null, admin: 1 },
  { v: 1, type: 'join', docId: 'd 1', clientId: 'a', sinceSeq: null },
  { v: 1, type: 'join', docId: 'd1', clientId: 'a', sinceSeq: -1 },
  { v: 1, type: 'join', docId: 'd1', clientId: 'a', sinceSeq: 1.5 },
  { v: 1, type: 'join', docId: 'x'.repeat(65), clientId: 'a', sinceSeq: null },
  { v: 1, type: 'join', docId: 'd1', clientId: 'a', sinceSeq: null, name: 7 },
  { ...ok, ops: 'x' },
  sub([{ ...cell, extra: 1 }]),
  sub([cell, { type: 'dropTable' }]),
  sub([cell, 5]),
  sub([{ ...cell, row: 'r 1' }]),
  sub([{ ...cell, value: { error: '=HACK()' } }]),
  sub([{ ...cell, value: { error: '#N/A', x: 1 } }]),
  sub([{ ...cell, value: [1] }]),
  sub([{ type: 'setCell', sheet: 's1', row: 'r1', col: 'c1', formula: 'SUM(1)' }]),
  sub([{ type: 'setCell', sheet: 's1', row: 'r1', col: 'c1', formula: '=' }]),
  sub([{ ...cell, value: 'a\u0000' }]),
  sub([{ ...cell, value: '\u{1F600}'.repeat(16384) }]),
  sub([{ type: 'renameSheet', id: 's1', name: 'a/b' }]),
  sub([{ type: 'renameSheet', id: 's1', name: 'x'.repeat(32) }]),
  sub([{ type: 'deleteRows', sheet: 's1', ids: [] }]),
  sub([{ type: 'deleteRows', sheet: 's1', ids: ['r1', 'r 2'] }]),
  sub([{ type: 'insertCols', sheet: 's1', ids: ['k1'] }]),
  sub([{ type: 'setStyle', range: {}, style: { border: { top: {} } } }]),
  sub([{ type: 'setStyle', range: range('r1', 'c1', 'r1', 'c1'), style: { bold: 1 } }]),
  sub([{ type: 'setStyle', range: range('r1', 'c1', 'r1', 'c1'), style: { align: 'justify' } }]),
  sub([{ type: 'setStyle', range: range('r1', 'c1', 'r1', 'c1'), style: { border: { middle: 'x' } } }]),
  sub([{ type: 'setName', name: '1x', ref: 'a' }]),
  sub([{ type: 'addSheet', id: 's2', name: 'D', rows: ['a'], cols: 'b' }]),
  sub([{ type: 'merge', range: { sheet: 's1', start: { row: 'r1' }, end: { row: 'r1', col: 'c1' } } }]),
  sub([note('r1', 'c1', 'a note'), note('r1', 'c1', null), freeze(0, 10_000)]),
  sub([note('r1', 'c1', 5)]),
  sub([note('r1', 'c1', 'x'.repeat(32_768))]),
  sub([{ type: 'setNote', sheet: 's1', row: 'r1', col: 'c1' }]),
  sub([{ ...note('r1', 'c1', 'x'), row: 'r 1' }]),
  sub([freeze(-1, 0)]),
  sub([freeze(1.5, 0)]),
  sub([freeze(0, 10_001)]),
  sub([freeze(true, 0)]),
  sub([freeze('1', 0)]),
  sub([{ type: 'freeze', sheet: 's1', rows: 1 }]),
  sub([cols({ c1: 150.5, c2: null }), rows({ r1: 40, ['__proto__']: 30 })]),
  sub([cols({})]),
  sub([cols([100])]),
  sub([rows(null)]),
  sub([rows({ 'r 1': 40 })]),
  sub([cols({ c1: '100' })]),
  sub([cols({ c1: true })]),
  sub([cols({ c1: [1] })]),
  sub([{ type: 'resizeCols', sheet: 's1' }]),
  sub([{ ...cols({ c1: 1 }), extra: 1 }]),
  sub([cols({ c1: 1 }, 's 1')]),
  { v: 1, type: 'presence', docId: 'd1', cursor: { sheet: 's1', row: 'r1' }, selection: null, editing: null },
  { v: 1, type: 'presence', docId: 'd1', cursor: null, selection: null, editing: null },
]
