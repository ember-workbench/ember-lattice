// The drop zones of the columns panel (row groups, values and pivot columns) and their changes.
import type { ColumnVO } from '@ember-lattice/protocol'
import type { LatticeLocale, LatticeLocaleKey } from '@ember-lattice/core'
import type { PivotState, ValueColumnVO } from './pivot-state.ts'
import type { UiShowValuesAs } from './types.ts'

export type ZoneKey = 'rowGroupCols' | 'valueCols' | 'pivotCols'

export const ZONES = [
  {
    key: 'rowGroupCols',
    zone: 'group',
    label: 'ui.columnsPanel.rowGroups',
    hint: 'ui.columnsPanel.rowGroupsHint',
  },
  {
    key: 'valueCols',
    zone: 'values',
    label: 'ui.columnsPanel.values',
    hint: 'ui.columnsPanel.valuesHint',
  },
  {
    key: 'pivotCols',
    zone: 'pivot',
    label: 'ui.columnsPanel.columnLabels',
    hint: 'ui.columnsPanel.columnLabelsHint',
  },
] as const satisfies ReadonlyArray<{
  key: ZoneKey
  zone: string
  label: LatticeLocaleKey
  hint: LatticeLocaleKey
}>

/** Alt and a letter adds the item to a zone. The code is checked: macOS changes the Alt key. */
const ZONE_KEYS: Record<string, ZoneKey> = {
  g: 'rowGroupCols',
  v: 'valueCols',
  p: 'pivotCols',
}

export const zoneKey = (event: KeyboardEvent): ZoneKey | undefined =>
  event.altKey
    ? (ZONE_KEYS[event.code.replace(/^Key/, '').toLowerCase()] ??
      ZONE_KEYS[event.key.toLowerCase()])
    : undefined

/** The "show values as" modes of a value. The empty value is no calculation. */
const SHOW_AS = [
  ['', 'ui.columnsPanel.noCalculation'],
  ['percentOfGrandTotal', 'ui.columnsPanel.percentOfGrandTotal'],
  ['percentOfRowTotal', 'ui.columnsPanel.percentOfRowTotal'],
  ['percentOfColumnTotal', 'ui.columnsPanel.percentOfColumnTotal'],
] as const satisfies ReadonlyArray<readonly [UiShowValuesAs | '', LatticeLocaleKey]>

/** A zone with its chips, for the template. */
export const zoneView = (z: (typeof ZONES)[number], state: PivotState, l: LatticeLocale) => ({
  ...z,
  label: l.t(z.label),
  hint: l.t(z.hint),
  chips: state[z.key].map((vo: ValueColumnVO) => ({
    id: vo.id,
    vo,
    aggFunc: vo.aggFunc ?? 'sum',
    showAsValue: vo.showAs ?? '',
    showAs: SHOW_AS.map(([value, key]) => ({ value, label: l.t(key) })),
  })),
  isValues: z.key === 'valueCols',
})

const hasColumn = (columns: ColumnVO[], id: string) => columns.some(c => c.id === id)

/** Adds a column to a zone, once. A value aggregates with `sum` at first. */
export function withColumn(state: PivotState, key: ZoneKey, vo: ColumnVO): PivotState | undefined {
  if (hasColumn(state[key], vo.id)) return undefined
  const added = key === 'valueCols' ? { ...vo, aggFunc: 'sum' } : vo
  return { ...state, [key]: [...state[key], added] }
}

export const withoutColumn = (state: PivotState, key: ZoneKey, id: string): PivotState => ({
  ...state,
  [key]: state[key].filter(c => c.id !== id),
})

const withValue = (
  state: PivotState,
  id: string,
  change: (value: ValueColumnVO) => ValueColumnVO,
): PivotState => ({
  ...state,
  valueCols: state.valueCols.map(c => (c.id === id ? change(c) : c)),
})

export const withAggregate = (state: PivotState, id: string, aggFunc: string): PivotState =>
  withValue(state, id, c => ({ ...c, aggFunc }))

export const withShowAs = (state: PivotState, id: string, mode: string): PivotState =>
  withValue(state, id, ({ showAs: _, ...value }) =>
    // No calculation: the key is not in the state.
    mode ? { ...value, showAs: mode as UiShowValuesAs } : value,
  )

/** Moves a column one place in its zone. Undefined at the end of the zone. */
export function withMoved(
  state: PivotState,
  key: ZoneKey,
  id: string,
  delta: 1 | -1,
): PivotState | undefined {
  const list = [...state[key]]
  const at = list.findIndex(c => c.id === id)
  const to = at + delta
  if (to < 0 || to >= list.length) return undefined
  list.splice(to, 0, ...list.splice(at, 1))
  return { ...state, [key]: list }
}
