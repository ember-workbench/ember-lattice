import { afterEach, expect, it, vi } from 'vitest'
import { createIronCalcEngine } from '../src/index.ts'
import { wasmBytes } from './load.ts'

afterEach(() => vi.unstubAllGlobals())

it('fetches the WASM file again after a load that failed', async () => {
  const answers = [
    () => Promise.reject(new TypeError('offline')),
    () =>
      Promise.resolve(
        new Response(wasmBytes(), { headers: { 'content-type': 'application/wasm' } }),
      ),
  ]
  const fake = vi.fn(() => answers.shift()!())
  vi.stubGlobal('fetch', fake)
  await expect(createIronCalcEngine()).rejects.toThrow('offline')
  const [engine] = await Promise.all([createIronCalcEngine(), createIronCalcEngine()])
  expect(fake).toHaveBeenCalledTimes(2)
  await engine.load({ sheets: [{ id: 's', name: 'S', rows: ['r'], cols: ['c'], cells: [] }] })
  expect(await engine.evaluate('s', '=1+1')).toBe(2)
})
