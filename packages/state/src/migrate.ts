import is from '@sindresorhus/is'
import { SCHEMA_VERSION } from './grid-state.ts'
import { consoleWarn } from './internal.ts'
import type { GridState } from './grid-state.ts'

type Raw = Record<string, unknown>

/** `migrations[v]` upgrades a state from version `v` to version `v + 1`. */
export type Migrations = Record<number, (state: Raw) => Raw>

/** The migrations of this release. Version 1 is the first schema, so there is none yet. */
export const migrations: Migrations = {}

export interface MigrateOptions {
  migrations?: Migrations
  version?: number
  /** Gets each dev warning. The default is `console.warn`. */
  warn?: (message: string) => void
}

const strings = (x: unknown) => is.array(x) && x.every(is.string)
const record = (x: unknown, value: (v: unknown) => boolean) =>
  is.plainObject(x) && Object.values(x).every(value)
const finite = (x: unknown): x is number => is.number(x) && Number.isFinite(x)
const intAtLeast = (min: number) => (x: unknown) => is.integer(x) && x >= min
const optional = (check: (x: unknown) => boolean) => (x: unknown) => x === undefined || check(x)
const json = (x: unknown): boolean =>
  is.string(x) ||
  is.boolean(x) ||
  is.null(x) ||
  finite(x) ||
  (is.array(x) && x.every(json)) ||
  record(x, json)

// One check for each known key. A key that is not here is unknown, also `__proto__`.
const VALID: Record<string, (x: unknown) => boolean> = {
  columnOrder: strings,
  columnPinning: x =>
    is.plainObject(x) &&
    Object.keys(x).every(k => k === 'start' || k === 'end') &&
    optional(strings)(x['start']) &&
    optional(strings)(x['end']),
  columnSizing: x => record(x, finite),
  columnVisibility: x => record(x, is.boolean),
  sorting: x =>
    is.array(x) && x.every(s => is.plainObject(s) && is.string(s['id']) && is.boolean(s['desc'])),
  columnFilters: x =>
    is.array(x) &&
    x.every(
      f => is.plainObject(f) && is.string(f['id']) && f['value'] !== undefined && json(f['value']),
    ),
  globalFilter: json,
  grouping: strings,
  expanded: x => x === true || record(x, is.boolean),
  rowSelection: x => record(x, v => v === true),
  pagination: x =>
    is.plainObject(x) && intAtLeast(0)(x['pageIndex']) && intAtLeast(1)(x['pageSize']),
  scroll: x => is.plainObject(x) && finite(x['top']) && finite(x['left']),
  activeCell: x =>
    x === null || (is.plainObject(x) && is.string(x['rowId']) && is.string(x['columnId'])),
}

type Warn = (message: string) => void

/** Runs the migrations from the version of `input`. Gives undefined, with a warning, when one fails. */
function upgrade(input: Raw, options: Required<MigrateOptions>): Raw | undefined {
  const { migrations: steps, version, warn } = options
  let state: unknown = input
  try {
    for (let v = input['v'] as number; v < version; v++) {
      const step = steps[v]
      if (step) state = step(state as Raw)
      else warn(`Lattice state: no migration from version ${v}; the keys are checked as they are.`)
    }
  } catch (error) {
    warn(`Lattice state: a migration failed, so the state is not used. ${String(error)}`)
    return undefined
  }
  if (is.plainObject(state)) return state
  warn('Lattice state: a migration did not give a state, so the state is not used.')
  return undefined
}

function isValid(key: string, value: unknown, warn: Warn): boolean {
  // `hasOwn`: the name of a key can come from a URL, for example `constructor`.
  const check = Object.hasOwn(VALID, key) ? VALID[key] : undefined
  if (!check) warn(`Lattice state: unknown key "${key}" is dropped.`)
  else if (check(value)) return true
  else warn(`Lattice state: key "${key}" has a bad value and is dropped.`)
  return false
}

/**
 * Upgrades `input` to the current schema, one version at a time, then checks each key.
 * An unknown key or a key with a bad value drops only that key, with a dev warning. A value
 * that is not a state at all gives `undefined`. It never throws: the input can come from a URL.
 */
export function migrate(input: unknown, options: MigrateOptions = {}): GridState | undefined {
  const { migrations: steps = migrations, version = SCHEMA_VERSION, warn = consoleWarn } = options
  if (!is.plainObject(input) || !is.integer(input['v']) || input['v'] < 1) return undefined
  const state = upgrade(input, { migrations: steps, version, warn })
  if (!state) return undefined
  const out: Raw = { v: version }
  for (const [key, value] of Object.entries(state)) {
    if (key !== 'v' && isValid(key, value, warn)) out[key] = value
  }
  return out as unknown as GridState
}
