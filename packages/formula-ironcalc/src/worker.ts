// A message protocol that runs a `FormulaEngine` in a worker, so the UI thread never waits on
// a recalc. The page side is `createWorkerEngine(worker)`; the worker side is
// `serveEngine(self, () => createIronCalcEngine())`. Both sides take a small port, so the same
// code runs on a browser `Worker`, a `MessagePort` and Node `worker_threads` (with an adapter).
import type {
  CellChange,
  CellValue,
  FormulaEngine,
  FunctionInfo,
  SheetDoc,
  SheetOp,
  WatchRange,
} from '@ember-lattice/formula'

export interface PortLike {
  postMessage(message: unknown): void
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void
  /** Ends a `Worker`. `dispose` of the engine calls it. */
  terminate?(): void
  /** Closes a `MessagePort`. `dispose` of the engine calls it. */
  close?(): void
}

export type EngineRequest =
  | { id: number; method: 'load'; args: [SheetDoc] }
  | { id: number; method: 'apply'; args: [SheetOp[]] }
  | { id: number; method: 'evaluate'; args: [string, string] }
  | { id: number; method: 'watch'; args: [WatchRange[] | null] }

export type EngineResponse =
  { id: number; ok: true; result: unknown } | { id: number; ok: false; error: string }

/** Runs one request on the engine. `load` also gives the functions, for the page side. */
async function answer(engine: FormulaEngine, request: EngineRequest): Promise<unknown> {
  switch (request.method) {
    case 'load':
      await engine.load(...request.args)
      return engine.functions()
    case 'apply':
      return engine.apply(...request.args)
    case 'evaluate':
      return engine.evaluate(...request.args)
    case 'watch':
      return engine.watch ? engine.watch(...request.args) : []
  }
}

/** The worker side: answers each request with the result or the error message. */
export function serveEngine(port: PortLike, create: () => Promise<FormulaEngine>): void {
  const engine = create()
  // Each request gets the error. With no handler here, an engine that cannot start ends a Node worker.
  engine.catch(() => {})
  port.addEventListener('message', async event => {
    const request = event.data as EngineRequest
    try {
      const result = await answer(await engine, request)
      port.postMessage({ id: request.id, ok: true, result } satisfies EngineResponse)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      port.postMessage({ id: request.id, ok: false, error: message } satisfies EngineResponse)
    }
  })
}

/**
 * The page side: a `FormulaEngine` whose calls go to the engine in the worker. `dispose` ends the
 * worker (or closes the port), and rejects the calls in flight and each later call. Only a `watch`
 * does not reject then: it gives no changes.
 */
export function createWorkerEngine(port: PortLike): FormulaEngine & {
  watch(ranges: WatchRange[] | null): Promise<CellChange[]>
  dispose(): void
} {
  let next = 0
  let disposed = false
  let functions: FunctionInfo[] = []
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  port.addEventListener('message', event => {
    const response = event.data as EngineResponse
    const call = pending.get(response.id)
    if (!call) return
    pending.delete(response.id)
    if (response.ok) call.resolve(response.result)
    else call.reject(new Error(response.error))
  })
  const ended = () => new Error('Lattice: the engine is disposed')
  const send = <T>(method: EngineRequest['method'], args: unknown[]) =>
    new Promise<T>((resolve, reject) => {
      if (disposed) return reject(ended())
      const id = next++
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject })
      port.postMessage({ id, method, args })
    })
  return {
    async load(doc) {
      functions = await send<FunctionInfo[]>('load', [doc])
    },
    apply: ops => send<CellChange[]>('apply', [ops]),
    evaluate: (sheet, formula) => send<CellValue>('evaluate', [sheet, formula]),
    // A sheet starts a watch at each scroll and does not wait for it: with no engine, no cell changes.
    watch: ranges =>
      send<CellChange[]>('watch', [ranges]).catch((error: unknown) => {
        if (disposed) return []
        throw error
      }),
    functions: () => functions,
    dispose() {
      disposed = true
      port.terminate?.()
      port.close?.()
      for (const call of pending.values()) call.reject(ended())
      pending.clear()
    },
  }
}
