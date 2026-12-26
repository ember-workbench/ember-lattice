// The parser of the Excel number format codes.

type DatePart = 'y' | 'M' | 'd' | 'h' | 'm' | 's' | 'ampm' | 'eh' | 'em' | 'es'

export interface NumberToken {
  t: 'num'
  pattern: string
  exp?: { sign: boolean; digits: number }
}

export interface DateToken {
  t: 'date'
  part: DatePart
  len: number
  ampm?: string
}

export type Token =
  { t: 'lit'; v: string } | { t: 'text' } | { t: 'general' } | NumberToken | DateToken

export interface Section {
  tokens: Token[]
  color?: string
  cond?: { op: string; value: number }
  percent: boolean
}

const COLORS = ['black', 'blue', 'cyan', 'green', 'magenta', 'red', 'white', 'yellow']

/** An escaped character, a string, a bracket (with escapes and strings in it), or one character. */
const CODE_PART = /\\[^]?|"[^"]*(?:"|$)|\[(?:\\[^]?|"[^"]*(?:"|$)|[^\]\\"])*(?:\]|$)|[^]/g

function splitSections(code: string): string[] {
  const out = ['']
  for (const [part] of code.matchAll(CODE_PART)) {
    if (part === ';') out.push('')
    else out[out.length - 1] += part
  }
  return out
}

/** Reads one section from left to right. */
class SectionParser {
  readonly section: Section = { tokens: [], percent: false }
  #at = 0
  readonly #src: string

  constructor(src: string) {
    this.#src = src
  }

  parse(): Section {
    while (this.#at < this.#src.length) this.#next()
    this.#minutes()
    return this.section
  }

  #next() {
    const ch = this.#src[this.#at]!
    switch (ch) {
      case '"':
        return this.#until('"', text => this.#lit(text))
      case '[':
        return this.#until(']', text => this.#bracket(text))
      case '\\':
        return this.#take(2, this.#src[this.#at + 1] ?? '')
      case '_':
        return this.#take(2, ' ')
      case '*':
        this.#at += 2
        return
      default:
        if (!this.#symbol(ch) && !this.#word() && !this.#number()) this.#take(1, ch)
    }
  }

  /** Adds literal text. Literals in a row are one token. */
  #lit(v: string) {
    const last = this.section.tokens.at(-1)
    if (last?.t === 'lit') last.v += v
    else this.section.tokens.push({ t: 'lit', v })
  }

  #take(count: number, text: string) {
    this.#lit(text)
    this.#at += count
  }

  #push(count: number, token: Token): true {
    this.section.tokens.push(token)
    this.#at += count
    return true
  }

  /** Reads the text to an end character. Without one, the text goes to the end of the section. */
  #until(end: string, read: (text: string) => void) {
    const from = this.#at + 1
    const found = this.#src.indexOf(end, from)
    const to = found < 0 ? this.#src.length : found
    this.#at = to + 1
    read(this.#src.slice(from, to))
  }

  #bracket(inner: string) {
    const lower = inner.toLowerCase()
    const cond = /^(<=|>=|<>|<|>|=)\s*(-?[\d.]+)$/.exec(inner)
    if (COLORS.includes(lower)) this.section.color = lower
    else if (cond) this.section.cond = { op: cond[1]!, value: Number(cond[2]) }
    else if (/^(h+|m+|s+)$/.test(lower)) {
      this.#push(0, { t: 'date', part: `e${lower[0]}` as DatePart, len: lower.length })
    } else if (inner.startsWith('$')) this.#lit(inner.slice(1).split('-')[0]!)
  }

  #symbol(ch: string): boolean {
    if (ch === '@') return this.#push(1, { t: 'text' })
    if (ch !== '%') return false
    this.section.percent = true
    this.#take(1, '%')
    return true
  }

  /** `General`, `AM/PM` and the date letters. */
  #word(): boolean {
    const rest = this.#src.slice(this.#at)
    if (/^general/i.test(rest)) return this.#push(7, { t: 'general' })
    const ampm = /^(am\/pm|a\/p)/i.exec(rest)?.[0]
    if (ampm) {
      const len = ampm.length
      return this.#push(len, { t: 'date', part: 'ampm', len, ampm })
    }
    const run = /^([ymdhs])\1*/i.exec(rest)?.[0]
    if (!run) return false
    const letter = run[0]!.toLowerCase()
    const part = letter === 'm' ? 'M' : (letter as DatePart)
    return this.#push(run.length, { t: 'date', part, len: run.length })
  }

  #number(): boolean {
    const rest = this.#src.slice(this.#at)
    const pattern = /^[0#?.,]+/.exec(rest)?.[0]
    if (!pattern) return false
    if (!/[0#?]/.test(pattern)) {
      this.#take(pattern.length, pattern)
      return true
    }
    const exp = /^[eE]([+-])(0+)/.exec(rest.slice(pattern.length))
    if (!exp) return this.#push(pattern.length, { t: 'num', pattern })
    const [text, sign, zeros] = exp
    return this.#push(pattern.length + text.length, {
      t: 'num',
      pattern,
      exp: { sign: sign === '+', digits: zeros!.length },
    })
  }

  /** `m` is minutes after an hour or before a second, else it is the month. */
  #minutes() {
    const dates = this.section.tokens.filter(t => t.t === 'date')
    const isPart = (token: DateToken | undefined, ...parts: DatePart[]) =>
      !!token && parts.includes(token.part)
    dates.forEach((token, k) => {
      if (token.part !== 'M' || token.len > 2) return
      if (isPart(dates[k - 1], 'h', 'eh') || isPart(dates[k + 1], 's', 'es')) token.part = 'm'
    })
  }
}

const cache = new Map<string, Section[]>()

/** Parses a format code into its sections. The result is cached for each code. */
export function parseFormat(code: string): Section[] {
  let sections = cache.get(code)
  if (!sections) {
    sections = splitSections(code).map(src => new SectionParser(src).parse())
    cache.set(code, sections)
  }
  return sections
}
