// The parts of the sheet model that the surface uses, as structural types. The `Workbook` and
// `Sheet` classes have private fields, so a class type from the source and the same class
// from the built package do not match. These types match both.
import type { Sheet } from '../sheet.ts'
import type { Workbook } from '../workbook.ts'

export type SheetModel = Pick<
  Sheet,
  | 'id'
  | 'name'
  | 'rows'
  | 'cols'
  | 'frozen'
  | 'colSizes'
  | 'rowSizes'
  | 'merges'
  | 'rules'
  | 'validations'
  | 'cell'
  | 'updateCell'
>

export interface SheetBook extends Pick<
  Workbook,
  | 'engine'
  | 'styles'
  | 'formulaText'
  | 'display'
  | 'setInput'
  | 'validate'
  | 'conditionalFormat'
  | 'apply'
  | 'refs'
> {
  readonly sheets: readonly SheetModel[]
}
