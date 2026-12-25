import { Worker } from 'node:worker_threads'
import { afterEach, expect, it } from 'vitest'
import type { FormulaEngine } from '@ember-lattice/formula'
import type { PortLike } from '../src/index.ts'
import { createWorkerEngine, serveEngine } from '../src/index.ts'
import { WASM_PATH } from './load.ts'

let worker: Worker | undefined
afterEach(() => worker?.terminate())

// Node's `Worker` is an EventEmitter; a browser `Worker` has `addEventListener`.
function port(w: Worker): PortLike {
  return {
    postMessage: message => w.postMessage(message),
    addEventListener: (_type, listener) => w.on('message', data => listener({ data })),
  }
}

it('runs the engine in a worker thread and gives errors back as rejections', async () => {
  worker = new Worker(new URL('./worker-entry.ts', import.meta.url), { argv: [WASM_PATH] })
  const engine = createWorkerEngine(port(worker))
  await engine.load({
    sheets: [
      {
        id: 's1',
        name: 'Sheet1',
        rows: ['r1', 'r2'],
        cols: ['c1', 'c2'],
        cells: [{ row: 'r1', col: 'c2', formula: '={{c1,r1}}*2' }],
      },
    ],
  })
  expect(engine.functions().length).toBeGreaterThan(100)
  const changes = await engine.apply([
    { type: 'setCell', sheet: 's1', row: 'r1', col: 'c1', value: 21 },
  ])
  expect(changes).toHaveLength(2)
  expect(changes).toEqual(
    expect.arrayContaining([
      { sheet: 's1', row: 'r1', col: 'c1', value: 21 },
      { sheet: 's1', row: 'r1', col: 'c2', value: 42 },
    ]),
  )
  expect(await engine.evaluate('s1', '={{c2,r1}}+1')).toBe(43)
  await expect(engine.evaluate('s9', '=1')).rejects.toThrow(/s9/)
})

/** Two ports that send to each other, with no worker. */
function channel(): [PortLike, PortLike] {
  const side = () => ({ listeners: [] as ((event: { data: unknown }) => void)[] })
  const [a, b] = [side(), side()]
  const portOf = (own: typeof a, other: typeof a): PortLike => ({
    postMessage: data => queueMicrotask(() => other.listeners.forEach(fn => fn({ data }))),
    addEventListener: (_type, listener) => void own.listeners.push(listener),
  })
  return [portOf(a, b), portOf(b, a)]
}

it('gives the error of an engine that cannot start to each call', async () => {
  const [page, side] = channel()
  serveEngine(side, () => Promise.reject(new Error('no wasm')))
  // A rejection with no handler ends a Node worker, so wait before the first call.
  await new Promise(resolve => setTimeout(resolve, 5))
  const engine = createWorkerEngine(page)
  await expect(engine.load({ sheets: [] })).rejects.toThrow('no wasm')
  await expect(engine.watch(null)).rejects.toThrow('no wasm')
})

it('gives no changes for watch() on an engine with no watch', async () => {
  const [page, side] = channel()
  const plain = {
    load: () => Promise.resolve(),
    functions: () => [{ name: 'SUM' }],
  } as unknown as FormulaEngine
  serveEngine(side, () => Promise.resolve(plain))
  const engine = createWorkerEngine(page)
  expect(engine.functions()).toEqual([])
  await engine.load({ sheets: [] })
  expect(engine.functions()).toEqual([{ name: 'SUM' }])
  expect(await engine.watch(null)).toEqual([])
})
