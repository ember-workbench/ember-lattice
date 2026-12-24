import { fromR1C1, toA1, toR1C1, toStored } from '@ember-lattice/formula'
import type { RefContext } from '@ember-lattice/formula'
import type { Sheet } from './sheet.ts'
import type { Area } from './types.ts'

type Place = Area['start']

/** A stored formula for the top-left cell of `rule.range`, moved to the cell `to`. */
export function formulaAt(
  sheet: Sheet,
  rule: { range: Area; formula: string },
  to: Place,
  ctx: RefContext,
): string {
  const at = ({ row, col }: Place) => ({
    row: sheet.rows.indexOf(row),
    col: sheet.cols.indexOf(col),
  })
  const from = toR1C1(toA1(rule.formula, sheet.id, ctx), at(rule.range.start))
  const moved = fromR1C1(from, at(to))
  return toStored(moved, sheet.id, ctx)
}
