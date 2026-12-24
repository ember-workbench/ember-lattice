// Lattice: the calculated column expression language (ADR 0019). Not ported.
// A small recursive-descent parser and a tree walker. It never calls `eval` or `Function`: a
// name is a column ref or one of six functions, so an expression cannot reach JavaScript.

export type ExpressionErrorCode = '#PARSE!' | '#NAME?' | '#REF!' | '#VALUE!' | '#DIV/0!' | '#CYCLE!'

/** An error value. A calculated cell shows it in place of a value. It goes through operators. */
export class ExpressionError {
  readonly code: ExpressionErrorCode
  readonly message: string
  constructor(code: ExpressionErrorCode, message: string = code) {
    this.code = code
    this.message = message
  }
  toString(): string {
    return this.code
  }
}

type BinaryOp = '+' | '-' | '*' | '/' | '=' | '<>' | '<' | '>' | '<=' | '>='
const FUNCTIONS = ['IF', 'ROUND', 'ABS', 'MIN', 'MAX', 'CONCAT'] as const
type FunctionName = (typeof FUNCTIONS)[number]

interface BinaryExpression {
  kind: 'binary'
  op: BinaryOp
  left: Expression
  right: Expression
}

/** A compiled expression: a tree of nodes. */
export type Expression =
  | { kind: 'literal'; value: number | string }
  | { kind: 'ref'; name: string }
  | { kind: 'neg'; arg: Expression }
  | BinaryExpression
  | { kind: 'call'; fn: FunctionName; args: Expression[] }

const MAX_LENGTH = 10_000
const MAX_DEPTH = 100

type Token =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'name'; v: string }
  | { t: 'op'; v: string }
  | { t: 'end' }

function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  const re =
    /\s*(?:(\d+(?:\.\d*)?|\.\d+)|"((?:[^"]|"")*)"|\[([^\]]+)\]|([A-Za-z_][\w.]*)|(<>|<=|>=|[-+*/(),=<>]))/y
  let at = 0
  while (at < text.length) {
    if (/^\s*$/.test(text.slice(at))) break
    re.lastIndex = at
    const m = re.exec(text)
    if (!m) throw new ExpressionError('#PARSE!', `bad text at ${at}`)
    at = re.lastIndex
    if (m[1] !== undefined) tokens.push({ t: 'num', v: Number(m[1]) })
    else if (m[2] !== undefined) tokens.push({ t: 'str', v: m[2].replaceAll('""', '"') })
    else if (m[3] !== undefined) tokens.push({ t: 'name', v: m[3].trim() })
    else if (m[4] !== undefined) tokens.push({ t: 'name', v: m[4] })
    else tokens.push({ t: 'op', v: m[5]! })
  }
  tokens.push({ t: 'end' })
  return tokens
}

class Parser {
  private i = 0
  private depth = 0
  private readonly tokens: Token[]
  constructor(tokens: Token[]) {
    this.tokens = tokens
  }

  private peek(): Token {
    return this.tokens[this.i]!
  }
  private isOp(v: string): boolean {
    const tok = this.peek()
    return tok.t === 'op' && tok.v === v
  }
  private expect(v: string): void {
    if (!this.isOp(v)) throw new ExpressionError('#PARSE!', `"${v}" expected`)
    this.i++
  }

  parse(): Expression {
    const e = this.comparison()
    if (this.peek().t !== 'end') throw new ExpressionError('#PARSE!', 'text after the end')
    return e
  }

  private comparison(): Expression {
    if (++this.depth > MAX_DEPTH) throw new ExpressionError('#PARSE!', 'too deep')
    let left = this.additive()
    for (const op of ['=', '<>', '<=', '>=', '<', '>'] as const) {
      if (this.isOp(op)) {
        this.i++
        left = { kind: 'binary', op, left, right: this.additive() }
        break
      }
    }
    this.depth--
    return left
  }

  private additive(): Expression {
    let left = this.term()
    while (this.isOp('+') || this.isOp('-')) {
      const op = (this.tokens[this.i++] as { v: '+' | '-' }).v
      left = { kind: 'binary', op, left, right: this.term() }
    }
    return left
  }

  private term(): Expression {
    let left = this.unary()
    while (this.isOp('*') || this.isOp('/')) {
      const op = (this.tokens[this.i++] as { v: '*' | '/' }).v
      left = { kind: 'binary', op, left, right: this.unary() }
    }
    return left
  }

  private unary(): Expression {
    if (this.isOp('-')) {
      this.i++
      if (++this.depth > MAX_DEPTH) throw new ExpressionError('#PARSE!', 'too deep')
      const arg = this.unary()
      this.depth--
      return { kind: 'neg', arg }
    }
    return this.primary()
  }

  private primary(): Expression {
    const tok = this.tokens[this.i++]!
    if (tok.t === 'num' || tok.t === 'str') return { kind: 'literal', value: tok.v }
    if (tok.t === 'name') {
      return this.isOp('(') ? this.call(tok.v) : { kind: 'ref', name: tok.v }
    }
    if (tok.t === 'op' && tok.v === '(') {
      const e = this.comparison()
      this.expect(')')
      return e
    }
    throw new ExpressionError('#PARSE!', 'a value expected')
  }

  private call(name: string): Expression {
    const fn = FUNCTIONS.find(f => f === name.toUpperCase())
    if (!fn) throw new ExpressionError('#NAME?', `unknown function ${name}`)
    this.i++
    const args: Expression[] = []
    if (!this.isOp(')')) {
      args.push(this.comparison())
      while (this.isOp(',')) {
        this.i++
        args.push(this.comparison())
      }
    }
    this.expect(')')
    const [min, max] = ARITY[fn]
    if (args.length < min || args.length > max) {
      throw new ExpressionError('#PARSE!', `${fn} takes ${min} to ${max} arguments`)
    }
    return { kind: 'call', fn, args }
  }
}

const ARITY: Record<FunctionName, [number, number]> = {
  IF: [3, 3],
  ROUND: [1, 2],
  ABS: [1, 1],
  MIN: [1, Infinity],
  MAX: [1, Infinity],
  CONCAT: [1, Infinity],
}

/** Parses an expression once. Bad text gives an `ExpressionError`; it never throws. */
export function compileExpression(text: string): Expression | ExpressionError {
  if (text.length > MAX_LENGTH) return new ExpressionError('#PARSE!', 'too long')
  try {
    return new Parser(tokenize(text)).parse()
  } catch (error) {
    if (error instanceof ExpressionError) return error
    throw error
  }
}

/** A blank value is zero; a number is itself; other values are not numbers. */
function toNumber(v: unknown): number | ExpressionError {
  if (v instanceof ExpressionError) return v
  if (v === null || v === undefined || v === '') return 0
  if (typeof v === 'number') return v
  if (typeof v === 'boolean') return Number(v)
  return new ExpressionError('#VALUE!', 'not a number')
}

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v))

function compare(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime()
  const sa = text(a).toLowerCase()
  const sb = text(b).toLowerCase()
  return sa < sb ? -1 : sa > sb ? 1 : 0
}

/**
 * Evaluates a compiled expression. `resolve` gives the value of a column ref. An error value from
 * `resolve` or from an operator is the result; it never throws.
 */
export function evaluateExpression(e: Expression, resolve: (ref: string) => unknown): unknown {
  if (e.kind !== 'binary') return evaluateOperand(e, resolve)

  // `a + b + c` is a tree that is deep on the left. A loop keeps a long sum off the call stack.
  const chain: BinaryExpression[] = []
  let first: Expression = e
  while (first.kind === 'binary') {
    chain.push(first)
    first = first.left
  }
  let value = evaluateOperand(first, resolve)
  for (let i = chain.length - 1; i >= 0; i--) {
    value = applyBinary(chain[i]!.op, value, evaluateExpression(chain[i]!.right, resolve))
  }
  return value
}

function evaluateOperand(
  e: Exclude<Expression, BinaryExpression>,
  resolve: (ref: string) => unknown,
): unknown {
  switch (e.kind) {
    case 'literal':
      return e.value
    case 'ref':
      return resolve(e.name)
    case 'neg': {
      const v = toNumber(evaluateExpression(e.arg, resolve))
      return v instanceof ExpressionError ? v : -v
    }
    case 'call':
      return call(e.fn, e.args, n => evaluateExpression(n, resolve))
  }
}

function applyBinary(op: BinaryOp, left: unknown, right: unknown): unknown {
  if (left instanceof ExpressionError) return left
  if (right instanceof ExpressionError) return right
  switch (op) {
    case '=':
      return compare(left, right) === 0
    case '<>':
      return compare(left, right) !== 0
    case '<':
      return compare(left, right) < 0
    case '>':
      return compare(left, right) > 0
    case '<=':
      return compare(left, right) <= 0
    case '>=':
      return compare(left, right) >= 0
    default:
      return calculate(op, toNumber(left), toNumber(right))
  }
}

function calculate(
  op: '+' | '-' | '*' | '/',
  a: number | ExpressionError,
  b: number | ExpressionError,
): number | ExpressionError {
  if (a instanceof ExpressionError) return a
  if (b instanceof ExpressionError) return b
  if (op === '+') return a + b
  if (op === '-') return a - b
  if (op === '*') return a * b
  return b === 0 ? new ExpressionError('#DIV/0!') : a / b
}

function call(fn: FunctionName, args: Expression[], ev: (n: Expression) => unknown): unknown {
  if (fn === 'IF') {
    const cond = ev(args[0]!)
    if (cond instanceof ExpressionError) return cond
    return ev(cond && cond !== '' ? args[1]! : args[2]!)
  }
  const values = args.map(ev)
  const error = values.find(v => v instanceof ExpressionError)
  if (error) return error
  if (fn === 'CONCAT') return values.map(text).join('')
  const nums = values.map(toNumber)
  const bad = nums.find(v => v instanceof ExpressionError)
  if (bad) return bad
  return callNumeric(fn, nums as number[])
}

function callNumeric(fn: Exclude<FunctionName, 'IF' | 'CONCAT'>, n: number[]): number {
  if (fn === 'ABS') return Math.abs(n[0]!)
  if (fn === 'MIN') return Math.min(...n)
  if (fn === 'MAX') return Math.max(...n)
  return round(n[0]!, n[1] ?? 0)
}

/** Rounds half away from zero, as a spreadsheet does. */
function round(n: number, digits: number): number {
  const factor = 10 ** Math.trunc(digits)
  if (factor === 0) return 0
  const scaled = Math.abs(n) * factor
  if (scaled === Infinity) return n
  // EPSILON corrects 2.345 * 100 = 234.49999. A large whole number must not get it.
  const whole = Number.isInteger(scaled) ? scaled : Math.round(scaled * (1 + Number.EPSILON))
  return (Math.sign(n) * whole) / factor
}
