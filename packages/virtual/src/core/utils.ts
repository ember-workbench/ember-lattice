// Ported from TanStack Virtual (MIT, Copyright (c) 2021-present Tanner Linsley), packages/virtual-core/src/utils.ts @ 3.19.16.
import { isDevelopingApp } from '@embroider/macros'

// Lattice: the app build folds `isDevelopingApp()` to `false` in production, so debug code goes away.
export const DEV = isDevelopingApp()

export type NoInfer<A> = [A][A extends unknown ? 0 : never]

export type PartialKeys<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>

// Lattice: the debug log of `memo`.
function logTiming(key: false | string, depTime: number, resultTime: number) {
  const depEndTime = Math.round((Date.now() - depTime) * 100) / 100
  const resultEndTime = Math.round((Date.now() - resultTime) * 100) / 100
  const resultFpsPercentage = resultEndTime / 16

  const pad = (str: number | string, num: number) => {
    str = String(str)
    while (str.length < num) {
      str = ' ' + str
    }
    return str
  }

  console.info(
    `%c⏱ ${pad(resultEndTime, 5)} /${pad(depEndTime, 5)} ms`,
    `
        font-size: .6rem;
        font-weight: bold;
        color: hsl(${Math.max(0, Math.min(120 - 120 * resultFpsPercentage, 120))}deg 100% 31%);`,
    key,
  )
}

// Lattice: the parts of `memo`.
const isDebugged = (opts: { key: false | string; debug?: () => boolean }) =>
  !!opts.key && !!opts.debug?.()

const depsChanged = (deps: ReadonlyArray<unknown>, newDeps: ReadonlyArray<unknown>) =>
  newDeps.length !== deps.length || newDeps.some((dep, index) => deps[index] !== dep)

export function memo<TDeps extends ReadonlyArray<unknown>, TResult>(
  getDeps: () => [...TDeps],
  fn: (...args: NoInfer<[...TDeps]>) => TResult,
  opts: {
    key: false | string
    debug?: () => boolean
    onChange?: (result: TResult) => void
    initialDeps?: TDeps
    skipInitialOnChange?: boolean
  },
) {
  let deps = opts.initialDeps ?? []
  let result: TResult | undefined
  let isInitial = true

  function memoizedFunction(): TResult {
    // Debug-only timing.
    const debugEnabled = DEV && isDebugged(opts)
    let depTime = 0
    if (debugEnabled) depTime = Date.now()

    const newDeps = getDeps()

    if (!depsChanged(deps, newDeps)) {
      return result!
    }

    deps = newDeps

    let resultTime = 0
    if (debugEnabled) resultTime = Date.now()

    result = fn(...newDeps)

    if (debugEnabled) logTiming(opts.key, depTime, resultTime)

    notifyChange(result)

    return result
  }

  function notifyChange(value: TResult) {
    if (opts?.onChange && !(isInitial && opts.skipInitialOnChange)) {
      opts.onChange(value)
    }

    isInitial = false
  }

  // Attach updateDeps to the function itself
  memoizedFunction.updateDeps = (newDeps: [...TDeps]) => {
    deps = newDeps
  }

  return memoizedFunction
}

export function notUndefined<T>(value: T | undefined, msg?: string): T {
  if (value === undefined) {
    throw new Error(`Unexpected undefined${msg ? `: ${msg}` : ''}`)
  } else {
    return value
  }
}

export const approxEqual = (a: number, b: number) => Math.abs(a - b) < 1.01

export const debounce = <TArgs extends Array<unknown>>(
  targetWindow: Window & typeof globalThis,
  fn: (...args: TArgs) => void,
  ms: number,
) => {
  let timeoutId: number
  return Object.assign(
    function (this: unknown, ...args: TArgs) {
      targetWindow.clearTimeout(timeoutId)
      timeoutId = targetWindow.setTimeout(() => fn.apply(this, args), ms)
    },
    {
      // The handle is closure-local, so a caller that has already
      // unsubscribed has no way to stop a queued call. Teardown paths use
      // this to drop the pending invocation instead of letting it land.
      cancel: () => {
        targetWindow.clearTimeout(timeoutId)
      },
    },
  )
}
