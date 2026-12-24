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
