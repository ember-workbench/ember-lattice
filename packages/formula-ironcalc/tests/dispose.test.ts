import { expect, it, vi } from 'vitest'
import { createWorkerEngine } from '../src/index.ts'

/** A port that sends no reply, as a worker that is busy. */
const port = () => ({ postMessage: vi.fn(), addEventListener: vi.fn() })

it('dispose() ends the worker, and rejects the call in flight and each later call', async () => {
  const worker = { ...port(), terminate: vi.fn() }
  const engine = createWorkerEngine(worker)
  const load = engine.load({ sheets: [] })
  engine.dispose()
  expect(worker.terminate).toHaveBeenCalledOnce()
  await expect(load).rejects.toThrow(/disposed/)
  await expect(engine.evaluate('s1', '=1')).rejects.toThrow(/disposed/)
  expect(worker.postMessage).toHaveBeenCalledOnce()
})

it('dispose() closes a MessagePort, and needs no method on the port', () => {
  const channel = { ...port(), close: vi.fn() }
  createWorkerEngine(channel).dispose()
  expect(channel.close).toHaveBeenCalledOnce()
  expect(() => createWorkerEngine(port()).dispose()).not.toThrow()
})

it('a watch that dispose() ends gives no changes, and so does each later watch', async () => {
  const engine = createWorkerEngine(port())
  const watch = engine.watch([{ sheet: 's1', rows: ['r1'], cols: ['c1'] }])
  engine.dispose()
  await expect(watch).resolves.toEqual([])
  await expect(engine.watch(null)).resolves.toEqual([])
})

it('a watch that the worker refuses still rejects', async () => {
  let answer = (_event: { data: unknown }) => {}
  const worker = {
    postMessage: vi.fn(),
    addEventListener: (_type: 'message', listener: typeof answer) => (answer = listener),
  }
  const watch = createWorkerEngine(worker).watch(null)
  answer({ data: { id: 0, ok: false, error: 'no sheet' } })
  await expect(watch).rejects.toThrow('no sheet')
})
