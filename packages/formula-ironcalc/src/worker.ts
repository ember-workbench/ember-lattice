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
}

export type EngineRequest =
  | { id: number; method: 'load'; args: [SheetDoc] }
  | { id: number; method: 'apply'; args: [SheetOp[]] }
  | { id: number; method: 'evaluate'; args: [string, string] }
  | { id: number; method: 'watch'; args: [WatchRange[] | null] }

export type EngineResponse =
  { id: number; ok: true; result: unknown } | { id: number; ok: false; error: string }

/** The worker side: answers each request with the result or the error message. */
export function serveEngine(port: PortLike, create: () => Promise<FormulaEngine>): void {
  const engine = create()
  // Each request gets the error. With no handler here, an engine that cannot start ends a Node worker.
  engine.catch(() => {})
  port.addEventListener('message', async event => {
    const request = event.data as EngineRequest
    try {
      const e = await engine
      let result: unknown
      switch (request.method) {
        case 'load':
          await e.load(...request.args)
          result = e.functions()
          break
        case 'apply':
          result = await e.apply(...request.args)
          break
        case 'evaluate':
          result = await e.evaluate(...request.args)
          break
        case 'watch':
          result = e.watch ? await e.watch(...request.args) : []
          break
      }
      port.postMessage({ id: request.id, ok: true, result } satisfies EngineResponse)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      port.postMessage({ id: request.id, ok: false, error: message } satisfies EngineResponse)
    }
  })
}

/** The page side: a `FormulaEngine` whose calls go to the engine in the worker. */
export function createWorkerEngine(port: PortLike): FormulaEngine & {
  watch(ranges: WatchRange[] | null): Promise<CellChange[]>
} {
  let next = 0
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
  const send = <T>(method: EngineRequest['method'], args: unknown[]) =>
    new Promise<T>((resolve, reject) => {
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
    watch: ranges => send<CellChange[]>('watch', [ranges]),
    functions: () => functions,
  }
}
