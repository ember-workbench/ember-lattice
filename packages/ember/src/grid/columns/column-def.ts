// The column def of a `<g.Column>` declaration (ADR 0028). The args map one to one to the
// options of a column def of `@ember-lattice/core`, so the template form and the engine form make
// the same table. A pure function: no Ember import.
import type { ComponentLike } from '@glint/template'
import type {
  GridColumn,
  GridColumnType,
  GridEditTrigger,
  GridRow,
  LatticeCellSignature,
  LatticeColumnMeta,
  LatticeHeaderLabelSignature,
  LatticeHeaderSignature,
} from '../types.ts'

/** A column def that the grid gives to `constructTable`. A structural type, as `GridTable`. */
export interface GridColumnDef {
  id: string
  header?: unknown
  accessorKey?: string
  accessorFn?: (row: never, index: number) => unknown
  columns?: ReadonlyArray<GridColumnDef>
  meta?: { lattice?: LatticeColumnMeta; columnType?: GridColumnType; [key: string]: unknown }
  [option: string]: unknown
}

/**
 * The args of `<g.Column>`. Each arg maps to one option of the column def. The interface is open:
 * `@ember-lattice/editing` and `@ember-lattice/ui` add their args to it (declaration merging),
 * and `columnDefOf` puts them in the `meta` key of their package.
 */
export interface LatticeColumnArgs {
  /** The column ID: the key of the column in the table state and in a saved view. */
  id: string
  /** The header text. Export, menus, filters, the editor and the wire request read it. */
  label: string
  /** The key of the value in a data row (`accessorKey`). Default: `@id`. */
  field?: string
  /** The value of a data row (`accessorFn`), in place of `@field`. */
  value?: (row: never, index: number) => unknown
  size?: number
  minSize?: number
  maxSize?: number
  /** The share of the free width (the flex column feature). */
  flex?: number
  /** True: the user can sort the column (`enableSorting`). Default: false. */
  sortable?: boolean
  /** The sort function, or the name of one in the `sortFns` of the features (`sortFn`). */
  sortFn?: unknown
  /** True: the user can resize the column (`enableResizing`). Default: false. */
  resizable?: boolean
  /** False: the user cannot hide the column (`enableHiding`). */
  hideable?: boolean
  /** False: the user cannot pin the column (`enablePinning`). */
  pinnable?: boolean
  /** The filter function, or the name of one in the `filterFns` of the features (`filterFn`). */
  filterFn?: unknown
  /** False: the user cannot filter the column (`enableColumnFilter`). */
  filterable?: boolean
  /** True: the user can group by the column (`enableGrouping`). */
  groupable?: boolean
  /** The aggregation function, or the name of one (`aggregationFn`). */
  aggregate?: unknown
  /** A column type of `@ember-lattice/column-types` (`meta.columnType`). */
  type?: GridColumnType
  /** The pin of the column in the first render: `start` or `end`. */
  pinned?: 'start' | 'end'
  /** True: the column is hidden in the first render. */
  hidden?: boolean
  /** The text of a cell with no cell block (`meta.lattice.format`). */
  format?: (value: unknown) => string
  align?: 'start' | 'end' | 'center'
  /** `cheap`: a cell reuses its row slot. `full` (default): a cell is keyed by row ID (ADR 0002). */
  cellKind?: 'cheap' | 'full'
  tooltip?: (value: unknown, row: GridRow) => string | undefined
  editMode?: 'cell' | 'popup'
  editTrigger?: GridEditTrigger
  rowDrag?: boolean
  cellDescription?: (row: GridRow, column: GridColumn) => string | undefined
  cellInvalid?: (row: GridRow, column: GridColumn) => boolean
  /** A cell component, in place of a cell block (`meta.lattice.cell`). */
  cell?: ComponentLike<LatticeCellSignature>
  /** A component in place of the header text (`meta.lattice.headerLabel`). */
  headerLabel?: ComponentLike<LatticeHeaderLabelSignature>
  /** A component after the header text (`meta.lattice.header`). */
  headerEnd?: ComponentLike<LatticeHeaderSignature>
  /** More `meta`: the keys of other packages. */
  meta?: Record<string, unknown>
  /** More column def options, for a feature that has no arg. The args win. */
  columnDef?: Record<string, unknown>
}

/**
 * The key of a data row, for `@field`. With no row type (`unknown`, or `never` inside the grid),
 * any text.
 */
export type FieldOf<T> = [T] extends [never]
  ? string
  : unknown extends T
    ? string
    : keyof T & string

/**
 * The args of `<g.Column>` for the rows of type `T`: `@field` is a key of `T`, and `@value` takes a
 * `T`. `LatticeGrid` infers `T` from `@data`, so Glint checks a field name.
 */
export type TypedColumnArgs<T> = Omit<LatticeColumnArgs, 'field' | 'value'> & {
  field?: FieldOf<T>
  value?: (row: T, index: number) => unknown
}

/** The named blocks of a declaration. */
export interface DeclaredBlocks {
  cell: boolean
  header: boolean
  headerEnd: boolean
  editor?: boolean
}

export const NO_BLOCKS: DeclaredBlocks = { cell: false, header: false, headerEnd: false }

/** The keys of `meta.lattice` that have an arg of the same name. */
const LATTICE_KEYS = [
  'format',
  'align',
  'tooltip',
  'editMode',
  'editTrigger',
  'rowDrag',
  'cellDescription',
  'cellInvalid',
  'cell',
  'headerLabel',
] as const

/**
 * The args of other packages, by their `meta` key. The packages declare the types of the args
 * (declaration merging). The grid does not import them: it copies each arg that the app gives.
 */
const PACKAGE_KEYS: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
  // @ember-lattice/editing
  ['lattice', ['editor', 'editable', 'schema', 'parse', 'options', 'search', 'optionComponent']],
  // @ember-lattice/ui
  ['latticeUi', ['filter', 'onRename']],
]

/** The column def options that have an arg with another name. */
const OPTIONS = [
  ['size', 'size'],
  ['minSize', 'minSize'],
  ['maxSize', 'maxSize'],
  ['flex', 'flex'],
  ['sortFn', 'sortFn'],
  ['hideable', 'enableHiding'],
  ['pinnable', 'enablePinning'],
  ['filterFn', 'filterFn'],
  ['filterable', 'enableColumnFilter'],
  ['groupable', 'enableGrouping'],
  ['aggregate', 'aggregationFn'],
] as const

type Values = Record<string, unknown>

/** The keys of `values` that have a value. */
const given = (values: Values) =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined))

/** The `meta.lattice` keys of the args and the blocks of a declaration. */
function latticeMetaOf(args: LatticeColumnArgs, blocks: DeclaredBlocks): Values {
  const lattice = given(Object.fromEntries(LATTICE_KEYS.map(key => [key, args[key]])))
  if (args.headerEnd) lattice['header'] = args.headerEnd
  if (args.cellKind) lattice['cellKind'] = args.cellKind
  if (blocks.cell) lattice['cellBlock'] = true
  if (blocks.header) lattice['headerBlock'] = true
  if (blocks.headerEnd) lattice['headerEndBlock'] = true
  if (blocks.editor) lattice['editorBlock'] = true
  return lattice
}

/** The `meta` of a column def: the args win over `@meta`, and `@meta` over `@columnDef`. */
function metaOf(args: LatticeColumnArgs, blocks: DeclaredBlocks): Values {
  const own = (args.columnDef?.['meta'] ?? {}) as Values
  const meta: Values = { ...own, ...args.meta }
  if (args.type) meta['columnType'] = args.type
  const extra: Record<string, Values> = { lattice: latticeMetaOf(args, blocks) }
  const open = args as unknown as Values
  for (const [key, names] of PACKAGE_KEYS) {
    const values = given(Object.fromEntries(names.map(name => [name, open[name]])))
    if (Object.keys(values).length > 0) extra[key] = { ...extra[key], ...values }
  }
  for (const [key, values] of Object.entries(extra)) {
    const merged = { ...(own[key] as Values | undefined), ...values }
    if (Object.keys(merged).length > 0) meta[key] = merged
  }
  return meta
}

/** The column def of one `<g.Column>`. An arg that the app does not give is not in the def. */
export function columnDefOf(args: LatticeColumnArgs, blocks: DeclaredBlocks): GridColumnDef {
  const def: GridColumnDef = { ...args.columnDef, id: args.id, header: args.label }
  if (args.value) def.accessorFn = args.value
  else def.accessorKey = args.field ?? args.id
  // In the template form, sort and resize are opt-in: the app asks for them on the column.
  def.enableSorting = args.sortable ?? false
  def.enableResizing = args.resizable ?? false
  for (const [arg, option] of OPTIONS) {
    if (args[arg] !== undefined) def[option] = args[arg]
  }
  const meta = metaOf(args, blocks)
  if (Object.keys(meta).length > 0) def.meta = meta
  return def
}

/** The initial pinning and visibility of the declarations (`@pinned`, `@hidden`). */
export function initialStateOf(args: ReadonlyArray<LatticeColumnArgs>) {
  const start = args.filter(a => a.pinned === 'start').map(a => a.id)
  const end = args.filter(a => a.pinned === 'end').map(a => a.id)
  const hidden = args.filter(a => a.hidden === true)
  const state: Record<string, unknown> = {}
  if (start.length > 0 || end.length > 0) state['columnPinning'] = { start, end }
  if (hidden.length > 0)
    state['columnVisibility'] = Object.fromEntries(hidden.map(a => [a.id, false]))
  return state
}

/** The IDs that two or more declarations have. */
export function duplicateIds(args: ReadonlyArray<LatticeColumnArgs>): string[] {
  const seen = new Set<string>()
  const twice = new Set<string>()
  for (const { id } of args) {
    if (seen.has(id)) twice.add(id)
    seen.add(id)
  }
  return [...twice]
}

/** The args that need an engine feature that is not in the default set of the grid. */
const NEEDS: ReadonlyArray<readonly [keyof LatticeColumnArgs, string]> = [
  ['groupable', 'columnGroupingFeature'],
  ['filterable', 'columnFilteringFeature'],
  ['filterFn', 'columnFilteringFeature'],
  ['aggregate', 'rowAggregationFeature'],
]

/** A column arg whose engine feature the table does not have. */
export interface MissingFeature {
  id: string
  arg: string
  feature: string
}

/**
 * The args of the declarations that need a feature that is not in `features` (the keys of the
 * table features). With no feature, the engine ignores the option, so the grid warns.
 */
export function missingFeatures(
  args: ReadonlyArray<LatticeColumnArgs>,
  features: ReadonlyArray<string>,
): MissingFeature[] {
  const has = new Set(features)
  return args.flatMap(column =>
    NEEDS.filter(([arg, feature]) => {
      const value = column[arg]
      return value !== undefined && value !== false && !has.has(feature)
    }).map(([arg, feature]) => ({ id: column.id, arg, feature })),
  )
}
