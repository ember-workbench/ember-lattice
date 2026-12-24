// The delete of rows or columns: the areas and the formulas of the model follow it.
import { shrinkDeleted } from '@ember-lattice/formula'
import type { SheetOp } from '@ember-lattice/formula'
import { formulaAt } from './relative.ts'
import type { Sheet } from './sheet.ts'
import { applySizes } from './sizes.ts'
import type { Area } from './types.ts'
import type { Workbook } from './workbook.ts'

type DeleteOp = Extract<SheetOp, { type: 'deleteRows' | 'deleteCols' }>
type Shrink = (area: Area) => Area | undefined

/** Gives a function that moves the ends of an area inward. Undefined when no cell stays. */
function shrinkArea(sheet: Sheet, rows: boolean, gone: Set<string>): Shrink {
  const key = rows ? 'row' : 'col'
  const ids = rows ? sheet.rows : sheet.cols
  return area => {
    const from = ids.indexOf(area.start[key])
    const to = ids.indexOf(area.end[key])
    const keep = ids.slice(from, to + 1).filter(id => !gone.has(id))
    if (keep.length === 0) return undefined
    return {
      start: { ...area.start, [key]: keep[0] },
      end: { ...area.end, [key]: keep[keep.length - 1] },
    }
  }
}

function shrinkAll<T extends { range: Area }>(items: T[], shrink: Shrink): T[] {
  return items.flatMap(item => {
    const range = shrink(item.range)
    return range ? [{ ...item, range }] : []
  })
}

/** Changes the formulas of the conditional formats and the validations of a sheet. */
function mapRuleFormulas(sheet: Sheet, change: (range: Area, formula: string) => string) {
  if (sheet.rules.some(r => r.kind === 'formula')) {
    sheet.rules = sheet.rules.map(r =>
      r.kind === 'formula' ? { ...r, formula: change(r.range, r.formula) } : r,
    )
  }
  if (sheet.validations.some(v => v.rule.kind === 'formula')) {
    sheet.validations = sheet.validations.map(v =>
      v.rule.kind === 'formula'
        ? { ...v, rule: { ...v.rule, formula: change(v.range, v.rule.formula) } }
        : v,
    )
  }
}

/** Moves the range ends in each formula and name inward, as Excel does. */
function shrinkFormulas(book: Workbook, op: DeleteOp, shrink: Shrink) {
  const deletion = { sheet: op.sheet, [op.type === 'deleteRows' ? 'rows' : 'cols']: op.ids }
  // The order from before the delete.
  const ctx = book.refs()
  for (const s of book.sheets) {
    for (const [row, col, cell] of [...s.entries()]) {
      if (!cell.formula) continue
      const formula = shrinkDeleted(cell.formula, s.id, ctx, deletion)
      if (formula !== cell.formula) s.updateCell(row, col, { formula })
    }
    mapRuleFormulas(s, (range, formula) => {
      // The formula of a rule is for the top-left cell of its range, so it moves with that cell.
      const start = s.id === op.sheet ? shrink(range)?.start : undefined
      const moved = start ? formulaAt(s, range, formula, start.row, start.col, ctx) : formula
      return shrinkDeleted(moved, s.id, ctx, deletion)
    })
  }
  book.names = Object.fromEntries(
    Object.entries(book.names).map(([name, ref]) => [
      name,
      shrinkDeleted(ref, op.sheet, ctx, deletion),
    ]),
  )
}

export function deleteLines(book: Workbook, op: DeleteOp) {
  const sheet = book.sheet(op.sheet)
  const rows = op.type === 'deleteRows'
  const gone = new Set(op.ids)
  const shrink = shrinkArea(sheet, rows, gone)
  shrinkFormulas(book, op, shrink)
  sheet.merges = sheet.merges.flatMap(m => shrink(m) ?? [])
  sheet.rules = shrinkAll(sheet.rules, shrink)
  sheet.validations = shrinkAll(sheet.validations, shrink)
  sheet.dropCells(rows ? gone : new Set(), rows ? new Set() : gone)
  const drop = Object.fromEntries(op.ids.map(id => [id, null]))
  if (rows) {
    sheet.rowSizes = applySizes('row', sheet.rowSizes, drop)
    sheet.rows = sheet.rows.filter(id => !gone.has(id))
  } else {
    sheet.colSizes = applySizes('col', sheet.colSizes, drop)
    sheet.cols = sheet.cols.filter(id => !gone.has(id))
  }
}
