// A small `FormulaEngine` in plain TypeScript for the Sheet tests and the demo fallback. It knows
// numbers, refs on the same sheet, + - * / and parentheses, and SUM over ranges. It recalculates
// every formula on each apply, as IronCalc does, and diffs only the watched cells.
import is from '@sindresorhus/is'

type CellValue = number | string | boolean | null | { error: string }
interface CellChange {
  sheet: string
  row: string
  col: string
  value: CellValue
}
interface WatchRange {
  sheet: string
  rows: string[]
  cols: string[]
}
interface DocSheet {
  id: string
  name: string
  rows: string[]
  cols: string[]
  cells: { row: string; col: string; value?: CellValue; formula?: string }[]
}
type Op =
  | {
      type: 'setCell'
      sheet: string
      row: string
      col: string
      value?: CellValue
      formula?: string
    }
  | { type: 'addSheet'; id: string; name: string; rows: string[]; cols: string[] }
  | { type: string }

interface Raw {
  value?: CellValue
  formula?: string
}

const key = (sheet: string, row: string, col: string) => `${sheet}\u0000${row}\u0000${col}`
const REF = /\{\{([^}]*)\}\}/g

export class MiniEngine {
  #sheets = new Map<string, { rows: string[]; cols: string[] }>()
  #raw = new Map<string, Raw>()
  #computed = new Map<string, CellValue>()
  #last = new Map<string, CellValue>()
  #watch: WatchRange[] | null = null
  #work = new Set<Promise<unknown>>()
  /** Each `watch` call, for the tests. */
  watched: (WatchRange[] | null)[] = []
  /** Each `apply` call. */
  applied: Op[][] = []

  /** Ends when no engine call is in flight. */
  async idle(): Promise<void> {
    while (this.#work.size > 0) await Promise.all([...this.#work])
  }

  #track<T>(fn: () => T): Promise<T> {
    // A macrotask delay, as a worker round trip has.
    const p = new Promise<T>(resolve => setTimeout(() => resolve(fn()), 0))
    this.#work.add(p)
    void p.finally(() => this.#work.delete(p))
    return p
  }

  load(doc: { sheets: DocSheet[] }): Promise<void> {
    return this.#track(() => {
      this.#sheets.clear()
      this.#raw.clear()
      for (const s of doc.sheets) {
        this.#sheets.set(s.id, { rows: [...s.rows], cols: [...s.cols] })
        for (const c of s.cells) this.#raw.set(key(s.id, c.row, c.col), c)
      }
      this.#recalc()
    })
  }

  apply(ops: Op[]): Promise<CellChange[]> {
    this.applied.push(ops)
    return this.#track(() => {
      for (const op of ops) {
        if (op.type === 'setCell' && 'row' in op) {
          this.#raw.set(key(op.sheet, op.row, op.col), { value: op.value, formula: op.formula })
        } else if (op.type === 'addSheet' && 'rows' in op) {
          this.#sheets.set(op.id, { rows: [...op.rows], cols: [...op.cols] })
        }
      }
      this.#recalc()
      return this.#diff()
    })
  }

  evaluate(sheet: string, formula: string): Promise<CellValue> {
    return this.#track(() => this.#eval(sheet, formula))
  }

  functions() {
    return [
      { name: 'ROUND', signature: 'ROUND(number, num_digits)' },
      { name: 'SUM', signature: 'SUM(number1, [number2], ...)' },
      { name: 'SUMIF', signature: 'SUMIF(range, criteria, [sum_range])' },
    ]
  }

  watch(ranges: WatchRange[] | null): Promise<CellChange[]> {
    this.watched.push(ranges)
    return this.#track(() => {
      this.#watch = ranges
      this.#last.clear()
      return this.#diff()
    })
  }

  #cells(): [string, string, string][] {
    if (this.#watch) {
      return this.#watch.flatMap(w =>
        w.rows.flatMap(r => w.cols.map((c): [string, string, string] => [w.sheet, r, c])),
      )
    }
    return [...this.#raw.keys()].map(k => k.split('\u0000') as [string, string, string])
  }

  #diff(): CellChange[] {
    const out: CellChange[] = []
    for (const [sheet, row, col] of this.#cells()) {
      const k = key(sheet, row, col)
      const value = this.#computed.get(k) ?? null
      if (this.#last.has(k) && this.#last.get(k) === value) continue
      this.#last.set(k, value)
      out.push({ sheet, row, col, value })
    }
    return out
  }

  #recalc() {
    this.#computed.clear()
    for (const [k, raw] of this.#raw) if (!raw.formula) this.#computed.set(k, raw.value ?? null)
    // One pass for each formula is enough for a chain of that length.
    const formulas = [...this.#raw].filter(([, raw]) => raw.formula)
    for (let pass = 0; pass < formulas.length; pass++) {
      for (const [k, raw] of formulas) {
        this.#computed.set(k, this.#eval(k.split('\u0000')[0]!, raw.formula!))
      }
    }
  }

  #value(sheet: string, row: string, col: string): CellValue {
    return this.#computed.get(key(sheet, row, col)) ?? null
  }

  #range(sheet: string, text: string): number[] {
    const [a, b] = text.replaceAll('$', '').split(':')
    const [c0, r0] = a!.split(',')
    const [c1, r1] = (b ?? a)!.split(',')
    const s = this.#sheets.get(sheet)!
    const rows = s.rows.slice(s.rows.indexOf(r0!), s.rows.indexOf(r1!) + 1)
    const cols = s.cols.slice(s.cols.indexOf(c0!), s.cols.indexOf(c1!) + 1)
    return rows.flatMap(r => cols.map(c => this.#value(sheet, r, c))).filter(is.number)
  }

  #eval(sheet: string, formula: string): CellValue {
    const text = formula
      .slice(1)
      .replace(/SUM\((\{\{[^}]*\}\}(?:,\{\{[^}]*\}\})*)\)/g, (_, refs: string) => {
        const values = [...refs.matchAll(REF)].flatMap(([, ref]) => this.#range(sheet, ref!))
        return String(values.reduce((a, b) => a + b, 0))
      })
      .replace(REF, (_, ref: string) => {
        const v = this.#range(sheet, ref)[0]
        return String(v ?? 0)
      })
    const result = arithmetic(text)
    return result === undefined ? { error: '#VALUE!' } : result
  }
}

/** Evaluates + - * / and parentheses on numbers, or undefined for other text. */
function arithmetic(text: string): number | undefined {
  const tokens = text.match(/\d+(\.\d+)?|[-+*/()]/g) ?? []
  if (tokens.join('') !== text.replace(/\s/g, '')) return undefined
  let i = 0
  const atom = (): number => {
    const t = tokens[i++]
    if (t === '(') {
      const v = sum()
      i++
      return v
    }
    if (t === '-') return -atom()
    return Number(t)
  }
  const product = (): number => {
    let v = atom()
    while (tokens[i] === '*' || tokens[i] === '/') v = tokens[i++] === '*' ? v * atom() : v / atom()
    return v
  }
  const sum = (): number => {
    let v = product()
    while (tokens[i] === '+' || tokens[i] === '-')
      v = tokens[i++] === '+' ? v + product() : v - product()
    return v
  }
  const v = sum()
  return Number.isFinite(v) ? v : undefined
}
