// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/core/table/coreTablesFeature.utils.ts @ 9.3.1.
import { cloneState, functionalUpdate } from '../../utils.ts'
import type { RowData, Updater } from '../../types/type-utils.ts'
import type { TableFeatures } from '../../types/TableFeatures.ts'
import type { Table_Internal } from '../../types/Table.ts'
import type { TableOptions } from '../../types/TableOptions.ts'
import type { TableState } from '../../types/TableState.ts'
import type { WritableAtom } from '../../reactivity/atom.ts'

/**
 * Synchronizes externally controlled state slices into the table's base atoms.
 *
 * This keeps `options.state` values mirrored in the atom graph so derived
 * atoms, stores, and table APIs read a consistent snapshot.
 *
 * Adapters that update options during their host's render phase pass the
 * state snapshot captured by the committed render as `capturedState` — the
 * shared options object may already hold values from a newer render that
 * never commits. Pass `null` to publish nothing (a captured "no controlled
 * state"); omitting the argument reads the current `table.options.state`
 * instead. An optional `compare` suppresses semantically unchanged slice
 * writes; the default remains reference equality.
 *
 * @example
 * ```ts
 * table_syncExternalStateToBaseAtoms(table)
 * table_syncExternalStateToBaseAtoms(table, capturedState ?? null, shallow)
 * ```
 */
export function table_syncExternalStateToBaseAtoms<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  table: Table_Internal<TFeatures, TData>,
  capturedState?: Partial<TableState<TFeatures>> | null,
  compare: (currentState: unknown, externalState: unknown) => boolean = (
    currentState,
    externalState,
  ) => currentState === externalState,
): void {
  const state = capturedState === undefined ? table.options.state : capturedState

  table._reactivity.batch(() => {
    if (state) {
      for (const key in state) {
        const baseAtom = (table.baseAtoms as Record<string, WritableAtom<unknown> | undefined>)[key]
        if (!baseAtom) {
          continue
        }

        // An explicitly `undefined` controlled slice syncs the slice's
        // initial state instead so the base atom never holds `undefined`.
        const rawExternalState = state[key as keyof typeof state]
        const externalState =
          rawExternalState === undefined
            ? (table.initialState as Record<string, unknown>)[key]
            : rawExternalState
        const currentState = table._reactivity.untrack(() => baseAtom.get())
        if (!compare(currentState, externalState)) {
          baseAtom.set(() => externalState)
        }
      }
    }
  })
}

/**
 * Publishes captured controlled state after a host framework commits.
 *
 * Render-phase adapters stage options without synchronizing base atoms, then
 * pass the state captured by the committed render here. The commit signal also
 * invalidates ownership changes when no base atom was written.
 */
export function table_publishExternalState<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  state: Partial<TableState<TFeatures>> | null,
  compare: (currentState: unknown, externalState: unknown) => boolean = (
    currentState,
    externalState,
  ) => currentState === externalState,
): void {
  table._reactivity.batch(() => {
    table_syncExternalStateToBaseAtoms(table, state, compare)
    table._reactivity.commit?.()
  })
}

/**
 * Resets all internal table base atoms to `table.initialState`, then clears
 * transient instance data through registered feature reset hooks.
 *
 * This resets internally owned state slices in a single reactivity batch. Use
 * feature-specific reset APIs when a slice may be externally owned.
 *
 * @example
 * ```ts
 * table_reset(table)
 * ```
 */
export function table_reset<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): void {
  const snap = cloneState(table.initialState)
  table._reactivity.batch(() => {
    const keys = Object.keys(snap) as Array<keyof typeof snap>
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]!
      ;(table.baseAtoms as Record<keyof typeof snap, WritableAtom<unknown>>)[key].set(snap[key])
    }
  })

  const features = Object.values(table._features)
  for (let i = 0; i < features.length; i++) {
    features[i]!.resetTableInstanceData?.(table)
  }
}

function dataProperty(value: unknown): PropertyDescriptor {
  return { value, enumerable: true, configurable: true, writable: true }
}

/**
 * Merges new table options with the current resolved options.
 *
 * If `options.mergeOptions` is provided, it owns the merge behavior; otherwise
 * options are shallow-merged. Static options that should never change after
 * initialization are restored on a fresh object so framework merge helpers may
 * return readonly getter/proxy objects.
 *
 * @example
 * ```ts
 * const options = table_mergeOptions(table, nextOptions)
 * ```
 */
export function table_mergeOptions<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  newOptions: TableOptions<TFeatures, TData>,
) {
  const { features, atoms, initialState } = table.options

  // simple merge if no mergeOptions is provided - performant
  if (!table.options.mergeOptions) {
    return {
      ...table.options,
      ...newOptions,
      features,
      atoms,
      initialState,
    }
  }

  // else use the mergeOptions function and preserve getters/setters
  const mergedOptions = table.options.mergeOptions(
    table.options as TableOptions<TFeatures, TData>,
    newOptions,
  )
  const descriptors: PropertyDescriptorMap = {
    ...Object.getOwnPropertyDescriptors(mergedOptions),
  }

  return Object.defineProperties(Object.create(Object.getPrototypeOf(mergedOptions)), {
    ...descriptors,
    features: dataProperty(features),
    atoms: dataProperty(atoms),
    initialState: dataProperty(initialState),
  }) as TableOptions<TFeatures, TData>
}

/**
 * Updates the table options object.
 *
 * The updater receives the current resolved options and the merged result is
 * immediately assigned to the table instance.
 *
 * @example
 * ```ts
 * table_setOptions(table, (old) => old)
 * table_setOptions(table, (old) => old, { syncExternalState: false })
 * ```
 */
export function table_setOptions<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  updater: Updater<TableOptions<TFeatures, TData>>,
  options?: {
    syncExternalState?: boolean
  },
): void {
  const newOptions = functionalUpdate(updater, table.options as TableOptions<TFeatures, TData>)
  const mergedOptions = table_mergeOptions(table, newOptions)

  if (table.optionsStore) {
    table.optionsStore.set(() => mergedOptions)
  } else {
    table.options = mergedOptions
  }
  if (options?.syncExternalState !== false) {
    table_publishExternalState(table, mergedOptions.state ?? null)
  }
}
