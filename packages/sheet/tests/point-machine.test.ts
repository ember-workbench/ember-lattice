import { describe, expect, it } from 'vitest'
import { PointMachine, PointState } from '../src/surface/point-machine.ts'

const field = (text: string, start = text.length, end = start) => ({ text, start, end })

describe('PointMachine', () => {
  it('adds a ref, changes it in a drag, and replaces it with the next press', () => {
    const m = new PointMachine(field('=SUM('))
    expect(m.state).toBe(PointState.Typing)
    m.press('B4')
    expect(m.state).toBe(PointState.Dragging)
    expect(m.field).toEqual(field('=SUM(B4'))
    m.move('B2:B4')
    expect(m.field).toEqual(field('=SUM(B2:B4'))
    expect(m.span).toEqual({ start: 5, end: 10 })
    m.release()
    expect(m.state).toBe(PointState.Pointed)
    m.press('C1')
    expect(m.field.text).toBe('=SUM(C1')
  })

  it('puts the ref between the text before and after the caret, over a selection', () => {
    const m = new PointMachine(field('=SUM(A1)*2', 5, 7))
    m.press('D9')
    expect(m.field).toEqual(field('=SUM(D9)*2', 7))
  })

  it('keeps the ref when the user types, and then adds another one', () => {
    const m = new PointMachine(field('=SUM('))
    m.press('B2')
    m.release()
    m.type(field('=SUM(B2,'))
    expect(m.state).toBe(PointState.Typing)
    expect(m.span).toBeNull()
    m.press('C3')
    expect(m.field.text).toBe('=SUM(B2,C3')
  })

  it('refuses a press where no value can go', () => {
    const m = new PointMachine(field('=A1'))
    expect(m.can.press).toBe(false)
    expect(() => m.press('B2')).toThrow()
    expect(m.field.text).toBe('=A1')
  })

  it('a typed ref is complete: a move of the caret ends the pending ref', () => {
    const m = new PointMachine(field('=SUM('))
    m.press('B2')
    m.release()
    m.type(field('=SUM(B2'))
    expect(m.can.press).toBe(false)
  })

  it('refuses a drag or a release with no press', () => {
    const m = new PointMachine(field('=SUM('))
    expect(m.can.move).toBe(false)
    expect(m.can.release).toBe(false)
    expect(() => m.move('A1')).toThrow()
  })

  it('a typed key ends a drag', () => {
    const m = new PointMachine(field('=SUM('))
    m.press('B2')
    m.type(field('=SUM(B2+'))
    expect(m.can.move).toBe(false)
  })
})
