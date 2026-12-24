// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/utils.ts @ 9.3.1.
import { isDevelopingApp } from '@embroider/macros'
import type { Table_Internal } from './types/Table.ts'
import type { NoInfer, RowData, Updater } from './types/type-utils.ts'
import type { TableFeatures } from './types/TableFeatures.ts'
import type { TableState, TableState_All } from './types/TableState.ts'
import type { WritableAtom } from './reactivity/atom.ts'

/**
 * Applies a TanStack updater to a value.
 *
 * If the updater is a function it is called with the previous value; otherwise the updater value is returned directly.
 */
export function functionalUpdate<T>(updater: Updater<T>, input: T): T {
  return typeof updater === 'function' ? (updater as (i: T) => T)(input) : updater
}

/**
 * Clones table state values while preserving non-plain objects.
 *
 * Plain objects and arrays are copied recursively so state updates can avoid mutating existing references.
 */
export function cloneState<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map(cloneState) as T
  }

  if (value && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value)

    if (proto !== Object.prototype && proto !== null) {
      return value
    }

    const copy: Record<string, unknown> = proto === null ? makeObjectMap() : {}
    const keys = Object.keys(value)

    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]!
      Object.defineProperty(copy, key, {
        configurable: true,
        enumerable: true,
        value: cloneState((value as Record<string, unknown>)[key]),
        writable: true,
      })
    }

    return copy as T
  }

  return value
}

/**
 * Copies prototype-instance own properties without carrying over lazy memo
 * closures or the per-row cell cache, both of which are bound to the source
 * instance (cached cells reference the source row).
 */
export function copyInstancePropertiesWithoutMemos<TTarget extends object, TSource extends object>(
  target: TTarget,
  source: TSource,
): TTarget & TSource {
  const keys = Object.keys(source)
  const targetRecord = target as Record<string, unknown>
  const sourceRecord = source as Record<string, unknown>

  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!
    if (!key.startsWith('_memo_') && key !== '_cellsCache') {
      targetRecord[key] = sourceRecord[key]
    }
  }

  return target as TTarget & TSource
}

/**
 * Creates an object intended only for string-keyed dictionary lookups.
 *
 * The null prototype keeps user-controlled ids such as `__proto__` and
 * `hasOwnProperty` as plain data keys.
 */
export function makeObjectMap<TValue = unknown>(): Record<string, TValue> {
  return Object.create(null) as Record<string, TValue>
}

/**
 * Checks whether an object owns a key, including null-prototype dictionaries.
 */
export function hasOwn(obj: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key)
}

/**
 * Creates a table state updater for a single state slice.
 *
 * The updater writes through the table base atom for the slice and supports both value and functional updater forms.
 */
export function makeStateUpdater<
  TFeatures extends TableFeatures,
  K extends
    | (string & Record<never, never>)
    | (keyof TableState_All & string)
    | (keyof TableState<TFeatures> & string),
>(
  key: K,
  // Minimal structural shape so any table view (public `Table`,
  // `Table_Internal`, or a custom plugin table) can be passed without forcing
  // the compiler to relate the full table types.
  instance: {
    readonly options: { readonly atoms?: object | undefined }
    readonly baseAtoms: object
  },
) {
  type SliceAtoms = Record<string, WritableAtom<StateSliceForKey<K>> | undefined>
  return (updater: Updater<StateSliceForKey<K>>) => {
    const externalAtom = (instance.options.atoms as SliceAtoms | undefined)?.[key]
    const targetAtom = externalAtom ?? (instance.baseAtoms as SliceAtoms)[key]!
    targetAtom.set(old => functionalUpdate(updater, old))
  }
}

/**
 * Checks whether a value is an array or a plain (or null-prototype) object.
 * Class instances, dates, and other exotic values compare by reference only,
 * mirroring the `cloneState` plain-object policy.
 */
function isPlainContainer(value: unknown): value is object {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  if (Array.isArray(value)) {
    return true
  }
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/**
 * Returns every enumerable own key, including symbols and non-index array
 * properties. Keeping key presence explicit distinguishes sparse array holes
 * from entries whose value is `undefined`.
 */
function getEnumerableOwnKeys(value: object): Array<PropertyKey> {
  return Reflect.ownKeys(value).filter(key =>
    Object.prototype.propertyIsEnumerable.call(value, key),
  )
}

const MAX_STATE_COMPARE_DEPTH = 3

/**
 * Structurally compares two state slice values as deeply as stock feature
 * state can nest and no deeper.
 *
 * Three container levels cover flat maps and arrays, arrays of state objects,
 * array-valued filter values, and `columnResizing.columnSizingStart` tuples.
 * Deeper containers and non-plain values compare by reference. A `false`
 * result is always safe: the state update simply proceeds.
 */
export function stateSlicesEqual(a: unknown, b: unknown): boolean {
  return stateSlicesEqualAtDepth(a, b, MAX_STATE_COMPARE_DEPTH)
}

/** False when only one of the two is an array, or when the lengths of two arrays differ. */
function haveSameArrayLength(a: object, b: object): boolean {
  if (!Array.isArray(a) && !Array.isArray(b)) {
    return true
  }
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length
}

function stateSlicesEqualAtDepth(a: unknown, b: unknown, depth: number): boolean {
  if (Object.is(a, b)) {
    return true
  }
  if (depth <= 0 || !isPlainContainer(a) || !isPlainContainer(b)) {
    return false
  }
  if (!haveSameArrayLength(a, b)) {
    return false
  }

  const keysA = getEnumerableOwnKeys(a)
  const keysB = getEnumerableOwnKeys(b)
  if (keysA.length !== keysB.length) {
    return false
  }

  const recordA = a as Record<PropertyKey, unknown>
  const recordB = b as Record<PropertyKey, unknown>
  for (let i = 0; i < keysA.length; i++) {
    const key = keysA[i]!
    if (
      !Object.prototype.propertyIsEnumerable.call(b, key) ||
      !stateSlicesEqualAtDepth(recordA[key], recordB[key], depth - 1)
    ) {
      return false
    }
  }
  return true
}

type StateSliceForKey<K extends string> = K extends keyof TableState_All
  ? Exclude<TableState_All[K], undefined>
  : unknown

export type StateSliceEqualityFn<T> = (current: T, next: T) => boolean

/**
 * Routes a state slice update through the slice's `on<State>Change` handler,
 * preserving the owner's current reference for structural no-ops.
 *
 * Equality is evaluated inside the updater received by the state owner, never
 * against the table's potentially stale controlled snapshot. This keeps
 * same-tick updates composable in queued host containers such as React state,
 * evaluates the original updater only when the owner applies it, and lets atom
 * owners suppress notifications by returning their existing reference.
 *
 * A user-provided change handler is still invoked for a no-op because only that
 * handler's state container can know its latest queued value. The guarded
 * updater returns that container's previous reference, preventing a state write
 * or render in state containers with identity bailout semantics.
 *
 * Hot-path slices that skip guarding entirely (selection maps that scale with
 * row count, pointer-frequency resize state) call their change handler
 * directly instead of routing through this util. Custom feature slices with a
 * cheaper or semantic-aware comparison can pass `isEqual` to override the
 * structural default.
 */
export function setStateSlice<K extends (string & Record<never, never>) | keyof TableState_All>(
  // Minimal structural shape so any table view (public `Table`,
  // `Table_Internal`, or a custom plugin table) can be passed without forcing
  // the compiler to relate the full table types.
  instance: {
    readonly options: object
  },
  key: K,
  // Unknown keys (custom feature slices) accept any updater shape instead of
  // collapsing to `never`.
  updater: Updater<StateSliceForKey<K>>,
  isEqual: StateSliceEqualityFn<StateSliceForKey<K>> = stateSlicesEqual,
): void {
  const onChangeKey = `on${key.charAt(0).toUpperCase()}${key.slice(1)}Change`
  const onChange = (instance.options as Record<string, unknown>)[onChangeKey] as
    ((updater: Updater<StateSliceForKey<K>>) => void) | undefined
  if (!onChange) {
    return
  }

  onChange((current: StateSliceForKey<K>) => {
    const next = functionalUpdate(updater, current)
    return isEqual(current, next) ? current : next
  })
}

type AnyFunction = (...args: Array<never>) => unknown

/**
 * Returns whether a value is a function.
 */
export function isFunction<T extends AnyFunction>(d: unknown): d is T {
  return d instanceof Function
}

/**
 * Flattens a tree of nodes by recursively reading child nodes.
 *
 * The original nodes are preserved in depth-first order.
 */
export function flattenBy<TNode>(arr: Array<TNode>, getChildren: (item: TNode) => Array<TNode>) {
  const flat: Array<TNode> = []

  const recurse = (subArr: Array<TNode>) => {
    subArr.forEach(item => {
      flat.push(item)
      const children = getChildren(item)
      if (children.length) {
        recurse(children)
      }
    })
  }

  recurse(arr)

  return flat
}

interface MemoOptions<TDeps extends ReadonlyArray<unknown>, TDepArgs, TResult> {
  fn: (...args: NoInfer<TDeps>) => TResult
  memoDeps?: (depArgs?: TDepArgs) => [...TDeps] | undefined
  onAfterCompare?: (depsChanged: boolean) => void
  onAfterUpdate?: (result: TResult) => void
  onBeforeCompare?: () => void
  onBeforeUpdate?: () => void
}

/**
 * Creates a dependency-tracked memoized function for table internals.
 *
 * The memo recomputes only when its dependency tuple changes and can emit debug timing information.
 */
export const memo = <TDeps extends ReadonlyArray<unknown>, TDepArgs, TResult>({
  fn,
  memoDeps,
  onAfterCompare,
  onAfterUpdate,
  onBeforeCompare,
  onBeforeUpdate,
}: MemoOptions<TDeps, TDepArgs, TResult>): ((depArgs?: TDepArgs) => TResult) => {
  let deps: ReadonlyArray<unknown> | undefined = []
  let result: TResult | undefined

  const memoizedFn = (depArgs?: TDepArgs): TResult => {
    onBeforeCompare?.()
    const newDeps = memoDeps?.(depArgs)
    let depsChanged = !newDeps || newDeps.length !== deps?.length
    if (!depsChanged && newDeps) {
      for (let i = 0; i < newDeps.length; i++) {
        if (newDeps[i] !== deps![i]) {
          depsChanged = true
          break
        }
      }
    }
    onAfterCompare?.(depsChanged)

    if (!depsChanged) {
      return result!
    }

    deps = newDeps

    onBeforeUpdate?.()
    // Without `memoDeps` the function gets no arguments.
    try {
      result = fn(...(newDeps ?? ([] as unknown as TDeps)))
    } catch (error) {
      // Lattice: the next call must not get the old result for the new dependencies.
      deps = undefined
      throw error
    }
    onAfterUpdate?.(result)

    return result
  }

  return memoizedFn
}

/**
 * Wraps a callback so that its first invocation is skipped.
 *
 * Row-model `onAfterUpdate` hooks schedule auto-resets when their inputs
 * change. The initial computation of a row model is not a change, so state
 * resets must not fire for it — otherwise merely reading a row model on mount
 * would wipe initial or controlled state.
 */
export function skipFirstRun(fn: () => void): () => void {
  let hasRun = false
  return () => {
    if (!hasRun) {
      hasRun = true
      return
    }
    fn()
  }
}

interface TableMemoOptions<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TDeps extends ReadonlyArray<unknown>,
  TDepArgs,
  TResult,
> extends MemoOptions<TDeps, TDepArgs, TResult> {
  feature?: keyof TFeatures & string
  fnName: string
  objectId?: string
  onAfterUpdate?: () => void
  table: Table_Internal<TFeatures, TData>
}

const pad = (str: number | string, num: number) => {
  str = String(str)
  while (str.length < num) {
    str = ' ' + str
  }
  return str
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** The debug flags have computed names, such as `debugRows` or `debugRowSelectionFeature`. */
function isMemoDebugged(options: object, fnName: string, feature: string | undefined): boolean {
  const optionsByKey = options as Record<string, unknown>
  const { parentName } = getFunctionNameInfo(fnName, '.')
  const parents = parentName === 'table' ? parentName : `${parentName}s`

  // Reads each flag: the options can be tracked
  const debugAll = optionsByKey['debugAll']
  const debugByParent = optionsByKey[`debug${capitalize(parents)}`]
  const debugByFeature = feature ? optionsByKey[`debug${capitalize(feature)}`] : false

  return Boolean(debugAll || debugByParent || debugByFeature)
}

/**
 * Creates a table-aware memoized function.
 *
 * This wraps `memo` with table debug options and feature metadata so row models and derived APIs can share consistent diagnostics.
 */
export function tableMemo<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TDeps extends ReadonlyArray<unknown>,
  TDepArgs,
  TResult,
>({
  feature,
  fnName,
  objectId,
  onAfterUpdate,
  table,
  ...memoOptions
}: TableMemoOptions<TFeatures, TData, TDeps, TDepArgs, TResult>) {
  let startCalcTime: number
  let endCalcTime: number
  let runCount = 0
  let debug: boolean | undefined

  if (isDevelopingApp()) {
    debug = isMemoDebugged(table.options, fnName, feature)
  }

  function logTime(time: number, depsChanged: boolean) {
    const runType =
      runCount === 0 ? '(1st run)' : depsChanged ? '(rerun #' + runCount + ')' : '(cache)'
    runCount++

    console.groupCollapsed(
      `%c⏱ ${pad(`${time.toFixed(1)} ms`, 12)} %c${runType}%c ${fnName}%c ${objectId ? `(${fnName.split('.')[0]}Id: ${objectId})` : ''}`,
      `font-size: .6rem; font-weight: bold; ${
        depsChanged
          ? `color: hsl(
        ${Math.max(0, Math.min(120 - Math.log10(time) * 60, 120))}deg 100% 31%);`
          : ''
      } `,
      `color: ${runCount < 2 ? '#FF00FF' : '#FF1493'}`,
      'color: #666',
      'color: #87CEEB',
    )
    console.info({
      feature,
      state: table.store.state,
      deps: memoOptions.memoDeps?.toString(),
    })
    console.trace()
    console.groupEnd()
  }

  const onAfterUpdateHandler = onAfterUpdate
    ? () => {
        const { schedule, untrack } = table._reactivity
        schedule(() => untrack(() => onAfterUpdate()))
      }
    : undefined

  const debugOptions = isDevelopingApp()
    ? {
        onBeforeUpdate: () => {
          if (debug) {
            startCalcTime = performance.now()
          }
        },
        onAfterUpdate: () => {
          if (debug) {
            endCalcTime = performance.now()
            const executionTime = Math.round((endCalcTime - startCalcTime) * 100) / 100
            logTime(executionTime, true)
          }
          onAfterUpdateHandler?.()
        },
      }
    : { onAfterUpdate: onAfterUpdateHandler }

  return memo({
    ...memoOptions,
    ...debugOptions,
  })
}

/**
 * A table API entry. The `never` parameters accept a function of any signature, so one
 * registry holds APIs with different arguments. `assignTableAPIs` calls each API with the
 * arguments that the table method gets.
 */
export interface API {
  fn: (...args: Array<never>) => unknown
  memoDeps?: (depArgs?: never) => Array<unknown> | undefined
}

export type APIObject = Record<string, API>

/** The call shape of an `API`, with the arguments that the table method gets. */
interface CallableAPI {
  fn: (...args: Array<unknown>) => unknown
  memoDeps?: (depArgs?: unknown) => Array<unknown> | undefined
}

/**
 * A shared prototype for rows, columns, headers or cells. `TSelf` is the type of the
 * instances that use the prototype. It is only a type: no value has the key.
 */
export type Prototype<TSelf> = Record<string, unknown> & { readonly [prototypeSelf]?: TSelf }
declare const prototypeSelf: unique symbol

/**
 * A prototype API entry: a static function that gets the instance as its first argument.
 * The `never` parameters accept a function of any signature (see `API`).
 */
export interface PrototypeAPI<TSelf> {
  fn: (self: TSelf, ...args: Array<never>) => unknown
  memoDeps?: (self: TSelf, depArgs?: never) => Array<unknown> | undefined
}

export type PrototypeAPIObject<TSelf> = Record<string, PrototypeAPI<TSelf>>

/** The call shape of a `PrototypeAPI`, with the arguments that the method gets. */
interface CallablePrototypeAPI<TSelf> {
  fn: (self: TSelf, ...args: Array<unknown>) => unknown
  memoDeps?: (self: TSelf, depArgs?: unknown) => Array<unknown> | undefined
}

type MemoizedFn = (depArgs?: unknown) => unknown

/**
 * Assumes that a function name is in the format of `parentName_fnKey` and returns the `fnKey` and `fnName` in the format of `parentName.fnKey`.
 *
 * Splits on the first separator only, so an internal API name such as
 * `table__expandRows` has the `fnKey` `_expandRows`.
 */
export function getFunctionNameInfo(staticFnName: string, splitBy: '_' | '.' = '_') {
  // `replace` with a string pattern only replaces the first separator, and
  // function names never contain spaces
  const [parentName, fnKey] = staticFnName.replace(splitBy, ' ').split(' ') as [string, string]
  const fnName = `${parentName}.${fnKey}`
  return { fnKey, fnName, parentName }
}

/**
 * Assigns Table API methods directly to the table instance.
 * Unlike row/cell/column/header, the table is a singleton so methods are assigned directly.
 */
export function assignTableAPIs<TFeatures extends TableFeatures, TData extends RowData>(
  feature: keyof TFeatures & string,
  table: Table_Internal<TFeatures, TData>,
  apis: APIObject,
): void {
  for (const [staticFnName, api] of Object.entries(apis)) {
    const { fn, memoDeps } = api as CallableAPI
    const { fnKey, fnName } = getFunctionNameInfo(staticFnName)

    ;(table as unknown as Record<string, unknown>)[fnKey] = memoDeps
      ? tableMemo({
          memoDeps,
          fn,
          fnName,
          table,
          feature,
        })
      : fn
  }
}

/**
 * Assigns API methods to a prototype object for memory-efficient method sharing.
 * All instances created with this prototype will share the same method references.
 *
 * For memoized methods, the memo state is lazily created and stored on each instance.
 * This provides the best of both worlds: shared method code + per-instance caching.
 */
export function assignPrototypeAPIs<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TSelf extends { readonly id: string },
>(
  feature: keyof TFeatures & string,
  prototype: Prototype<TSelf>,
  table: Table_Internal<TFeatures, TData>,
  apis: PrototypeAPIObject<TSelf>,
): void {
  for (const [staticFnName, api] of Object.entries(apis)) {
    const { fn, memoDeps } = api as CallablePrototypeAPI<TSelf>
    const { fnKey, fnName } = getFunctionNameInfo(staticFnName)

    if (memoDeps) {
      // For memoized methods, create a function that lazily initializes
      // the memo on first access and stores it on the instance
      const memoKey = `_memo_${fnKey}`

      prototype[fnKey] = function (
        this: TSelf & Record<string, MemoizedFn | undefined>,
        depArgs?: unknown,
      ) {
        // Lazily create memo on first access for this instance
        let memoized = this[memoKey]
        if (!memoized) {
          memoized = tableMemo({
            memoDeps: (args?: unknown) => memoDeps(this, args),
            fn: (...deps: Array<unknown>) => fn(this, ...deps),
            fnName,
            objectId: this.id,
            table,
            feature,
          })
          ;(this as Record<string, MemoizedFn | undefined>)[memoKey] = memoized
        }
        return memoized(depArgs)
      }
    } else {
      // Non-memoized methods just call the static function with `this`
      prototype[fnKey] = function (this: TSelf, ...args: Array<unknown>) {
        return fn(this, ...args)
      }
    }
  }
}

/**
 * Looks to run the memoized function with the builder pattern on the object if it exists, otherwise fall back to the static method passed in.
 */
export function callMemoOrStaticFn<TObject extends object, TArgs extends Array<unknown>, TReturn>(
  obj: TObject,
  fnKey: string,
  staticFn: (obj: TObject, ...args: TArgs) => TReturn,
  ...args: TArgs
): TReturn {
  const method = (obj as Record<string, unknown>)[fnKey] as
    ((...args: TArgs) => TReturn) | undefined
  // Call the method on `obj`, so that the prototype method gets `this`.
  return method?.call(obj, ...args) ?? staticFn(obj, ...args)
}
