import { describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { applyGridState, gridState, migrate, SCHEMA_VERSION } from '../src/index.ts'
import { gridStateArb } from './arbitraries.ts'
import { makeTable } from './fixtures.ts'

describe('migrate', () => {
  it('upgrades one version at a time, in order', () => {
    const calls: number[] = []
    const migrations = {
      1: (s: Record<string, unknown>) => (calls.push(1), { ...s, sort: s['sortBy'] }),
      2: (s: Record<string, unknown>) => {
        calls.push(2)
        const { sort, sortBy: _sortBy, ...rest } = s
        return { ...rest, sorting: sort }
      },
    }
    const out = migrate(
      { v: 1, sortBy: [{ id: 'a', desc: false }] },
      { migrations, version: 3, warn: () => {} },
    )
    expect(calls).toEqual([1, 2])
    expect(out).toEqual({ v: 3, sorting: [{ id: 'a', desc: false }] })
  })

  it('drops an unknown key, and only that key, with a warning', () => {
    const warn = vi.fn()
    const out = migrate({ v: SCHEMA_VERSION, sorting: [], pivot: { on: 'x' } }, { warn })
    expect(out).toEqual({ v: SCHEMA_VERSION, sorting: [] })
    expect(warn).toHaveBeenCalledOnce()
    expect(warn.mock.calls[0]![0]).toContain('pivot')
  })

  it('drops a key with a value of the wrong shape, and keeps the others', () => {
    const warn = vi.fn()
    const out = migrate(
      {
        v: SCHEMA_VERSION,
        sorting: [{ id: 'a', desc: 'yes' }],
        pagination: { pageIndex: -1, pageSize: 10 },
        columnOrder: ['a', 'b'],
        expanded: true,
        activeCell: null,
        scroll: { top: 10, left: 0 },
      },
      { warn },
    )
    expect(out).toEqual({
      v: SCHEMA_VERSION,
      columnOrder: ['a', 'b'],
      expanded: true,
      activeCell: null,
      scroll: { top: 10, left: 0 },
    })
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it('gives undefined for a value that is not a state, and never throws', () => {
    for (const bad of [null, 3, 'x', [], {}, { v: 'one' }, { v: 0 }]) {
      expect(migrate(bad, { warn: () => {} })).toBeUndefined()
    }
  })

  it('drops the names of Object.prototype as unknown keys, and does not throw', () => {
    const warn = vi.fn()
    const text = '{"v":1,"__proto__":{"a":1},"constructor":{"b":1},"toString":"x","grouping":["a"]}'
    const out = migrate(JSON.parse(text), { warn })!
    expect(Object.keys(out)).toEqual(['v', 'grouping'])
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype)
    expect(warn).toHaveBeenCalledTimes(3)
  })

  it('gives undefined when a migration does not give a state', () => {
    const warn = vi.fn()
    const migrations = { 1: () => undefined as never }
    expect(migrate({ v: 1 }, { migrations, version: 2, warn })).toBeUndefined()
    const throwing = {
      1: () => {
        throw new Error('no')
      },
    }
    expect(migrate({ v: 1 }, { migrations: throwing, version: 2, warn })).toBeUndefined()
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it('warns for each version with no migration, and checks the keys as they are', () => {
    const warn = vi.fn()
    expect(migrate({ v: 1, grouping: ['a'] }, { migrations: {}, version: 3, warn })).toEqual({
      v: 3,
      grouping: ['a'],
    })
    expect(warn).toHaveBeenCalledTimes(2)
    expect(migrate({ v: 9, grouping: ['a'] }, { warn })).toEqual({ v: 1, grouping: ['a'] })
  })

  it('does not change a valid state (property)', () => {
    fc.assert(
      fc.property(gridStateArb, state => {
        expect(migrate(state, { warn: () => {} })).toEqual(state)
      }),
    )
  })

  it('apply(read(state)) is stable (property)', () => {
    fc.assert(
      fc.property(gridStateArb, state => {
        const a = makeTable()
        applyGridState(a, state)
        const once = gridState(a)
        const b = makeTable()
        applyGridState(b, migrate(JSON.parse(JSON.stringify(once)), { warn: () => {} })!)
        expect(gridState(b)).toEqual(once)
      }),
      { numRuns: 50 },
    )
  })
})
