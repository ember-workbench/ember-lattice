// The columns of `makeTable` in the template form (ADR 0028), for the tests of the grid UI. Put
// `<DemoColumns>` in the block of a `LatticeGrid` with `@data={{demoRows n}}` and
// `@getRowId={{demoRowId}}`. It declares one `<g.Column>` for each demo column. As in `makeTable`,
// each column is 100 px wide, sorts with `basic`, and the user can sort and resize it.
import Component from '@glimmer/component'
import { cached } from '@glimmer/tracking'
import type { TOC } from '@ember/component/template-only'
import type { GridColumns, LatticeColumnArgs } from '@ember-lattice/ember'
import { demoColumns } from './fixtures.ts'
import type { DemoColumn, DemoRow } from './fixtures.ts'

/** The column args that a test can add to a demo column: the `meta.lattice` keys of a spec. */
export type DemoColumnArgs = Pick<
  LatticeColumnArgs,
  | 'align'
  | 'cell'
  | 'cellKind'
  | 'tooltip'
  | 'rowDrag'
  | 'headerLabel'
  | 'headerEnd'
  | 'cellDescription'
  | 'cellInvalid'
  | 'format'
>

type Declared = DemoColumn & DemoColumnArgs & { size: number }

interface DemoGroup {
  id: string
  label: string
  columns: Declared[]
}

type ColumnComponent = GridColumns<DemoRow>['Column']

/** One `<g.Column>`, with the args of a demo column. */
const DemoColumnDeclaration: TOC<{ Args: { part: ColumnComponent; column: Declared } }> = <template>
  <@part
    @id={{@column.id}}
    @label={{@column.label}}
    @value={{@column.value}}
    @size={{@column.size}}
    @sortFn="basic"
    @sortable={{true}}
    @resizable={{true}}
    @align={{@column.align}}
    @cell={{@column.cell}}
    @cellKind={{@column.cellKind}}
    @tooltip={{@column.tooltip}}
    @rowDrag={{@column.rowDrag}}
    @headerLabel={{@column.headerLabel}}
    @headerEnd={{@column.headerEnd}}
    @cellDescription={{@column.cellDescription}}
    @cellInvalid={{@column.cellInvalid}}
    @format={{@column.format}}
  />
</template>

export interface DemoColumnsSignature {
  Args: {
    /** The declarations that the grid yields: `as |g|`. */
    g: GridColumns<DemoRow>
    /** The number of data columns: `Column 0` to `Column count - 1`. */
    count: number
    /** The width of each data column in px. Default: 100. */
    width?: number
    /** More args of a column, by the column index. */
    columnArgs?: Readonly<Record<number, DemoColumnArgs>>
    /** Column groups from the first column: each has a header and a number of columns. */
    groups?: ReadonlyArray<{ header: string; size: number }>
    /** True: a row number column comes first. */
    rowNumbers?: boolean
    /** True: a selection column comes first. */
    selection?: boolean
  }
}

export default class DemoColumns extends Component<DemoColumnsSignature> {
  @cached get columns(): Declared[] {
    const size = this.args.width ?? 100
    return demoColumns(this.args.count).map((column, col) => ({
      ...column,
      size,
      ...this.args.columnArgs?.[col],
    }))
  }

  @cached get groups(): DemoGroup[] {
    let at = 0
    return (this.args.groups ?? []).map((group, index) => ({
      id: `g${index}`,
      label: group.header,
      columns: this.columns.slice(at, (at += group.size)),
    }))
  }

  /** The columns after the groups. */
  @cached get rest(): Declared[] {
    const grouped = (this.args.groups ?? []).reduce((sum, group) => sum + group.size, 0)
    return this.columns.slice(grouped)
  }

  <template>
    {{#if @rowNumbers}}
      <@g.RowNumberColumn />
    {{/if}}
    {{#if @selection}}
      <@g.SelectionColumn />
    {{/if}}
    {{#each this.groups as |group|}}
      <@g.ColumnGroup @id={{group.id}} @label={{group.label}} as |inGroup|>
        {{#each group.columns as |column|}}
          <DemoColumnDeclaration @part={{inGroup.Column}} @column={{column}} />
        {{/each}}
      </@g.ColumnGroup>
    {{/each}}
    {{#each this.rest as |column|}}
      <DemoColumnDeclaration @part={{@g.Column}} @column={{column}} />
    {{/each}}
  </template>
}
