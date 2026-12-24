import { fromR1C1, toA1, toR1C1, toStored } from '@ember-lattice/formula'
import type { RefContext } from '@ember-lattice/formula'
import type { Sheet } from './sheet.ts'
import type { Area } from './types.ts'

/** A stored formula for the top-left cell of `area`, moved to the cell at `row`, `col`. */
export function formulaAt(
  sheet: Sheet,
  area: Area,
  formula: string,
  row: string,
  col: string,
  ctx: RefContext,
): string {
  const at = (r: string, c: string) => ({ row: sheet.rows.indexOf(r), col: sheet.cols.indexOf(c) })
  const from = at(area.start.row, area.start.col)
  const moved = fromR1C1(toR1C1(toA1(formula, sheet.id, ctx), from), at(row, col))
  return toStored(moved, sheet.id, ctx)
}
