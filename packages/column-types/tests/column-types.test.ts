import { afterEach, describe, expect, it, vi } from 'vitest'
import { Decimal, Money, Percent } from '@millwork-ts/core'
import { Enum } from '@real-enums/core'
import {
  bigintType,
  booleanType,
  columnType,
  dateType,
  datetimeType,
  decimalType,
  emailType,
  enumType,
  jsonType,
  matchesFilter,
  moneyType,
  numberType,
  percentType,
  textType,
  urlType,
} from '../src/index.ts'
import {
  constructTable,
  columnFilteringFeature,
  createFilteredRowModel,
  createSortedRowModel,
  rowAggregationFeature,
  rowSortingFeature,
} from '../../core/src/index.ts'
import { testFeatures } from '../../core/tests/fixtures/features.ts'

class Status extends Enum {
  static Open = Status.of('open')
  static Held = Status.of('on_hold')
  static Closed = Status.of('closed')
}

const usd = (text: string) => Money.fromDecimal(text, 'USD')

describe('format and parse are locale-aware', () => {
  it('number', () => {
    expect(numberType.format(1234.5, 'en-US')).toBe('1,234.5')
    expect(numberType.format(1234.5, 'de-DE')).toBe('1.234,5')
    expect(numberType.parse('1.234,5', 'de-DE')).toBe(1234.5)
    expect(numberType.parse('1,234.5', 'en-US')).toBe(1234.5)
    expect(numberType.parse('abc')).toBeUndefined()
  })

  it('money keeps every digit and the currency', () => {
    const money = moneyType({ currency: 'USD' })
    const big = usd('12345678901234567.25')
    expect(money.format(big, 'en-US')).toBe('$12,345,678,901,234,567.25')
    expect(money.format(usd('-0.50'), 'en-US')).toBe('-$0.50')
    expect(money.parse('$1,234.50', 'en-US')?.equals(usd('1234.50'))).toBe(true)
    expect(money.parse('12,5 EUR', 'de-DE')?.equals(Money.fromDecimal('12.5', 'EUR'))).toBe(true)
    expect(money.parse('x')).toBeUndefined()
  })

  it('decimal and percent', () => {
    expect(decimalType.format(Decimal.from('1234.500'), 'en-US')).toBe('1,234.500')
    expect(decimalType.parse('1.234,5', 'de-DE')?.equals(Decimal.from('1234.5'))).toBe(true)
    const p = percentType.parse('7.5%')!
    expect(p.equals(Percent.fromFraction(Decimal.from('0.075')))).toBe(true)
    expect(percentType.format(p, 'en-US')).toBe('7.5%')
  })

  it('date and datetime', () => {
    const d = dateType.parse('2024-03-01')!
    expect(dateType.format(d, 'en-US')).toBe('Mar 1, 2024')
    expect(dateType.format(d, 'de-DE')).toBe('01.03.2024')
    expect(dateType.parse('nope')).toBeUndefined()
    const dt = datetimeType.parse('2024-03-01T13:05:00Z')!
    expect(dt.getTime()).toBe(Date.UTC(2024, 2, 1, 13, 5))
  })

  it('boolean, enum, url, email, json, text', () => {
    expect(booleanType.parse('yes')).toBe(true)
    expect(booleanType.parse('0')).toBe(false)
    expect(booleanType.format(true)).toBe('Yes')
    const status = enumType(Status)
    expect(status.format(Status.Held)).toBe('On_hold')
    expect(status.parse('on_hold')).toBe(Status.Held)
    expect(status.parse('Closed')).toBe(Status.Closed)
    expect(urlType.parse('javascript:alert(1)')).toBeUndefined()
    expect(urlType.parse('https://example.com/a')?.href).toBe('https://example.com/a')
    expect(emailType.parse('Ann@EXAMPLE.com')).toBe('Ann@example.com')
    expect(emailType.parse('not an email')).toBeUndefined()
    expect(jsonType.parse('{"a":1}')).toEqual({ a: 1 })
    expect(jsonType.parse('{')).toBeUndefined()
    expect(jsonType.format({ a: 1 })).toBe('{"a":1}')
    expect(textType.format(null)).toBe('')
  })
})

describe('text that the types show reads back', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('a negative number keeps its sign in a locale with the minus sign U+2212', () => {
    expect(numberType.format(-1234.5, 'sv-SE')).toContain('\u2212')
    expect(numberType.parse(numberType.format(-1234.5, 'sv-SE'), 'sv-SE')).toBe(-1234.5)
    expect(bigintType.parse(bigintType.format(-42n, 'sv-SE'), 'sv-SE')).toBe(-42n)
    const money = moneyType()
    expect(money.parse(money.format(usd('-0.50'), 'sv-SE'), 'sv-SE')?.equals(usd('-0.50'))).toBe(
      true,
    )
  })

  it('a date stays on its day in each time zone', () => {
    for (const zone of ['Europe/Berlin', 'America/New_York', 'UTC']) {
      vi.stubEnv('TZ', zone)
      expect(new Date('Mar 1, 2024').toISOString().slice(0, 10)).toBe(
        zone === 'Europe/Berlin' ? '2024-02-29' : '2024-03-01',
      )
      for (const text of ['Mar 1, 2024', '3/1/2024', '2024-03-01', '2024-03-01T00:00:00Z']) {
        expect(dateType.parse(text)?.toISOString()).toBe('2024-03-01T00:00:00.000Z')
      }
      expect(dateType.parse('Fri, 01 Mar 2024 23:00:00 GMT')?.toISOString()).toBe(
        '2024-03-01T23:00:00.000Z',
      )
      expect(dateType.format('Mar 1, 2024', 'en-US')).toBe('Mar 1, 2024')
      expect(matchesFilter(dateType, '2024-03-01', { op: 'eq', value: 'Mar 1, 2024' })).toBe(true)
    }
  })

  // Text with an offset gives the UTC day, as ISO text does.
  it.each([
    ['PostgreSQL timestamptz', '2024-03-01 23:30:00+00', '2024-03-01T23:30:00.000Z'],
    ['PostgreSQL, half an hour', '2024-03-01 23:30:00+05:30', '2024-03-01T18:00:00.000Z'],
    ['Python str(datetime)', '2024-03-01 23:30:00.123456+00:00', '2024-03-01T23:30:00.123Z'],
    ['Python, near midnight', '2024-03-01 00:30:00.123456+00:00', '2024-03-01T00:30:00.123Z'],
    ['Ruby Time#to_s', '2024-03-01 23:30:00 -0500', '2024-03-02T04:30:00.000Z'],
    ['Ruby Time#to_s in UTC', '2024-03-01 23:30:00 UTC', '2024-03-01T23:30:00.000Z'],
    ['Go Time.String', '2024-03-01 23:30:00.123456 +0000 UTC', '2024-03-01T23:30:00.123Z'],
    ['Go, a zone with no name', '2024-03-01 23:30:00 +0000 +0000', '2024-03-01T23:30:00.000Z'],
    ['SQL Server datetimeoffset', '2024-03-01 23:30:00.0000000 +00:00', '2024-03-01T23:30:00.000Z'],
    ['.NET DateTimeOffset', '3/1/2024 11:30:00 PM +00:00', '2024-03-01T23:30:00.000Z'],
    ['HTTP', 'Fri, 01 Mar 2024 23:30:00 GMT', '2024-03-01T23:30:00.000Z'],
    ['the date command', 'Fri Mar  1 23:30:00 UTC 2024', '2024-03-01T23:30:00.000Z'],
    ['an offset before the year', 'Fri Mar 01 23:30:00 +0000 2024', '2024-03-01T23:30:00.000Z'],
    ['a short offset', '2024-03-01 23:30:00 UTC+1', '2024-03-01T22:30:00.000Z'],
    ['a zone name and no time', 'Mar 1, 2024 UTC', '2024-03-01T00:00:00.000Z'],
    [
      'a zone name with parentheses in it',
      '2024-03-01 10:00:00-05:00 (Eastern (US) Time)',
      '2024-03-01T15:00:00.000Z',
    ],
    ['UTC in parentheses', '2024-03-01 23:30 (UTC)', '2024-03-01T23:30:00.000Z'],
  ])('a date from text with an offset is the same in each time zone: %s', (_name, text, time) => {
    for (const zone of ['Europe/Berlin', 'America/New_York', 'Pacific/Auckland', 'UTC']) {
      vi.stubEnv('TZ', zone)
      expect(dateType.parse(text)?.toISOString(), zone).toBe(time)
      expect(dateType.plain?.(text), zone).toBe(time.slice(0, 10))
    }
  })

  // The writer used its local time: `String(new Date(2024, 2, 1))` is March 1.
  it.each([
    'Fri Mar 01 2024 23:30:00 GMT+0000 (Coordinated Universal Time)',
    'Fri Mar 01 2024 00:00:00 GMT+0100 (Central European Standard Time)',
    'Fri Mar 01 2024 23:30:00 GMT-0500 (Eastern Standard Time)',
    'Fri Mar 01 2024 00:00:00 GMT+0300 (GMT+03:00)',
    'Fri, 01 Mar 2024 00:30:00 +0100 (CET)',
    'Fri, 01 Mar 2024 00:30:00 +0800 (CST)',
    'Fri Mar 01 23:30:00 EST 2024',
    '2024-03-01 23:30:00 PST',
  ])('a date from text with the name of a zone is the day in the text: %s', text => {
    for (const zone of ['Europe/Berlin', 'America/New_York', 'Pacific/Auckland', 'UTC']) {
      vi.stubEnv('TZ', zone)
      expect(dateType.plain?.(text), zone).toBe('2024-03-01')
      expect(dateType.format(text, 'en-US'), zone).toBe('Mar 1, 2024')
      expect(matchesFilter(dateType, text, { op: 'lt', value: '2024-03-02' }), zone).toBe(true)
      expect(matchesFilter(dateType, text, { op: 'gte', value: '2024-03-01' }), zone).toBe(true)
    }
  })

  it('a date-time from text with a zone is the same time in each time zone', () => {
    for (const zone of ['Europe/Berlin', 'America/New_York', 'Pacific/Auckland', 'UTC']) {
      vi.stubEnv('TZ', zone)
      const time = (text: string) => datetimeType.parse(text)?.toISOString()
      expect(time('2024-03-01 23:30 (UTC)'), zone).toBe('2024-03-01T23:30:00.000Z')
      expect(time('Fri, 01 Mar 2024 23:30:00 +0800 (CST)'), zone).toBe('2024-03-01T15:30:00.000Z')
      expect(time('2024-03-01 23:30:00 -0500 (EST)'), zone).toBe('2024-03-02T04:30:00.000Z')
      expect(time('Fri Mar 01 2024 23:30:00 GMT+0100 (Central European Standard Time)'), zone).toBe(
        '2024-03-01T22:30:00.000Z',
      )
    }
  })

  it.each([
    '2024-03-01 23:30:00',
    '2024-03-01 23:30:00.123456',
    '3/1/2024 11:30:00 PM',
    '23:30 3-1-2024',
    'Fri Mar  1 23:30:00 2024',
    '01-Mar-2024 23:30',
    '23:30 01-Mar-2024',
    '2024-03-01 (note)',
    '2024-03-01 23:30 (EST)',
    'Mar  1 2024 11:30 PM',
    'Mar 1, 2024 (a note, not UTC)',
    'Friday, March 1, 2024',
  ])('a date from text with no zone is the day in the text: %s', text => {
    for (const zone of ['Europe/Berlin', 'America/New_York', 'Pacific/Auckland', 'UTC']) {
      vi.stubEnv('TZ', zone)
      expect(dateType.parse(text)?.toISOString(), zone).toBe('2024-03-01T00:00:00.000Z')
    }
  })

  it('reads text with a zone name, and a T that is not in ISO text', () => {
    vi.stubEnv('TZ', 'America/New_York')
    expect(datetimeType.parse('Fri, 01 Mar 2024 13:05:00 GMT')?.getTime()).toBe(
      Date.UTC(2024, 2, 1, 13, 5),
    )
    expect(datetimeType.parse('Tue Mar 5 2024 08:00')?.getTime()).toBe(Date.UTC(2024, 2, 5, 13))
    expect(datetimeType.parse('2024-03-01T13:05')?.getTime()).toBe(Date.UTC(2024, 2, 1, 13, 5))
  })

  it('refuses a number with an exponent', () => {
    expect(numberType.parse('1e3')).toBeUndefined()
    expect(numberType.parse('1.5E-7')).toBeUndefined()
    expect(numberType.parse('5EUR', 'en-US')).toBe(5)
  })
})

describe('values that are not values of the type', () => {
  it('an epoch number outside the range of a date is not a date', () => {
    expect(datetimeType.isValue(1.7e18)).toBe(false)
    expect(matchesFilter(datetimeType, 1.7e18, { op: 'contains', value: '2' })).toBe(false)
    expect(datetimeType.isValue(1.7e12)).toBe(true)
  })

  it('a sum skips them, as a sort and a filter do', () => {
    const total = (type: Parameters<typeof columnType>[0], values: unknown[]) =>
      columnType(type, { accessorKey: 'v' }).aggregationFn.aggregate({
        rows: values.map(v => ({ getValue: () => v })),
        getValue: row => row.getValue('v'),
      })
    expect(total(numberType as never, [1, '', 'n/a', NaN, null, 2])).toBe(3)
    expect(String(total(decimalType as never, [Decimal.from('1.5'), '']))).toBe('1.5')
    expect(total(textType as never, ['a', '', null, 'b'])).toBe(2)
  })

  it('an exact sum takes 200,000 values', () => {
    const cent = usd('0.01')
    const sum = moneyType().sum!(Array.from({ length: 200_000 }, () => cent))
    expect(sum!.equals(usd('2000.00'))).toBe(true)
  })
})

describe('each filter op', () => {
  const test = (value: unknown, op: string, operand?: unknown) =>
    matchesFilter(numberType, value, { op, value: operand } as Parameters<typeof matchesFilter>[2])

  it('compares a value with an operand, and with text that does not parse', () => {
    const table: [string, unknown, boolean, boolean, boolean][] = [
      // op, operand, then the result for 1, 2 and 3
      ['eq', 2, false, true, false],
      ['ne', 2, true, false, true],
      ['lt', 2, true, false, false],
      ['lte', '2', true, true, false],
      ['gt', 2, false, false, true],
      ['gte', '2', false, true, true],
      ['eq', 'x', false, false, false],
      ['ne', 'x', true, true, true],
      ['lt', 'x', false, false, false],
      ['lte', 'x', false, false, false],
      ['gt', 'x', false, false, false],
      ['gte', undefined, false, false, false],
      ['in', [1, '2', 'x'], true, true, false],
      ['notIn', [1, '2', 'x'], false, false, true],
      ['in', 1, false, false, false],
      ['notIn', 1, true, true, true],
      ['between', [2, 3], false, true, true],
      ['between', ['', 2], true, true, false],
      ['between', [2, null], false, true, true],
      ['between', 5, true, true, true],
      ['contains', 2, false, true, false],
      ['startsWith', '3', false, false, true],
      ['endsWith', '1', true, false, false],
      ['contains', null, true, true, true],
    ]
    for (const [op, operand, ...expected] of table) {
      expect([op, operand, ...[1, 2, 3].map(v => test(v, op, operand))]).toEqual([
        op,
        operand,
        ...expected,
      ])
    }
  })

  it('a blank value and a value of a different type fail each op but `blank`', () => {
    for (const value of [null, undefined, '']) {
      expect(test(value, 'blank')).toBe(true)
      expect(test(value, 'notBlank')).toBe(false)
      expect(test(value, 'ne', 2)).toBe(false)
      expect(test(value, 'notIn', [2])).toBe(false)
    }
    expect(test('text', 'blank')).toBe(false)
    expect(test('text', 'notBlank')).toBe(true)
    expect(test('text', 'ne', 2)).toBe(false)
  })

  it('startsWith and endsWith read the text in the locale and the plain text', () => {
    expect(matchesFilter(numberType, 1234.5, { op: 'startsWith', value: '1234' })).toBe(true)
    expect(matchesFilter(textType, 'Hello', { op: 'startsWith', value: 'HE' })).toBe(true)
    expect(matchesFilter(textType, 'Hello', { op: 'endsWith', value: 'LO' })).toBe(true)
  })
})

describe('compare, filter and aggregate', () => {
  it('compares each type in its own order', () => {
    const status = enumType(Status)
    expect(status.compare(Status.Closed, Status.Open)).toBeGreaterThan(0)
    expect(moneyType().compare(usd('2.5'), usd('10'))).toBeLessThan(0)
    expect(textType.compare('item2', 'item10')).toBeLessThan(0)
    expect(booleanType.compare(false, true)).toBeLessThan(0)
  })

  it('gives each type a default filter op set', () => {
    expect(textType.filterOps).toContain('contains')
    expect(numberType.filterOps).toContain('between')
    expect(enumType(Status).filterOps).toEqual(['in', 'notIn', 'blank', 'notBlank'])
    expect(numberType.aggregate).toBe('sum')
    expect(textType.aggregate).toBe('count')
  })

  it('matches contains against the locale text and a locale-independent form', () => {
    const contains = (type: Parameters<typeof matchesFilter>[0], value: unknown, text: string) =>
      matchesFilter(type, value, { op: 'contains', value: text })
    expect(contains(numberType, 1234.5, '1234')).toBe(true)
    expect(contains(numberType, 1234.5, '1,234')).toBe(true)
    expect(contains(numberType, 1234.5, '999')).toBe(false)
    expect(contains(moneyType(), usd('1234.50'), '1234.5')).toBe(true)
    expect(contains(decimalType, Decimal.from('98765.4321'), '765.43')).toBe(true)
    expect(contains(dateType, '2024-03-01', '2024-03')).toBe(true)
    expect(contains(textType, 'Hello', 'ell')).toBe(true)
  })

  it('sums money exactly and refuses mixed currencies', () => {
    const money = moneyType()
    expect(money.sum!([usd('0.10'), usd('0.20'), undefined])!.equals(usd('0.30'))).toBe(true)
    expect(money.sum!([usd('1'), Money.fromDecimal('1', 'EUR')])).toBeUndefined()
    expect(decimalType.sum!([Decimal.from('0.1'), Decimal.from('0.25')])!.toString()).toBe('0.35')
  })
})

describe('columnType on an engine column', () => {
  const data = [
    { id: 1, status: Status.Closed, total: usd('20') },
    { id: 2, status: Status.Open, total: usd('5.25') },
    { id: 3, status: null, total: usd('100') },
    { id: 4, status: Status.Held, total: null },
  ]
  const features = testFeatures({
    columnFilteringFeature,
    rowSortingFeature,
    rowAggregationFeature,
    filteredRowModel: createFilteredRowModel(),
    sortedRowModel: createSortedRowModel(),
  })
  const table = () =>
    constructTable({
      features,
      data,
      columns: [
        columnType(enumType(Status), { accessorKey: 'status' }),
        columnType(moneyType({ currency: 'USD' }), { accessorKey: 'total' }),
      ],
    })
  const ids = (rows: { original: { id: number } }[]) => rows.map(r => r.original.id)

  it('sorts by the type order, nulls last', () => {
    const t = table()
    t.setSorting([{ id: 'status', desc: false }])
    expect(ids(t.getSortedRowModel().rows)).toEqual([2, 4, 1, 3])
    // A null sorts as the largest value, so a descending sort puts it first.
    t.setSorting([{ id: 'total', desc: true }])
    expect(ids(t.getSortedRowModel().rows)).toEqual([4, 3, 1, 2])
  })

  it('ignores a filter value that is not a typed filter', () => {
    const t = table()
    t.setColumnFilters([{ id: 'status', value: 'open' }])
    expect(ids(t.getFilteredRowModel().rows)).toEqual([1, 2, 3, 4])
    t.setColumnFilters([{ id: 'status', value: { op: 'nope', value: 1 } }])
    expect(ids(t.getFilteredRowModel().rows)).toEqual([1, 2, 3, 4])
  })

  it('filters with an op and a value, and parses a text value', () => {
    const t = table()
    t.setColumnFilters([{ id: 'status', value: { op: 'in', value: [Status.Open, Status.Held] } }])
    expect(ids(t.getFilteredRowModel().rows)).toEqual([2, 4])
    t.setColumnFilters([{ id: 'total', value: { op: 'gt', value: '$10.00' } }])
    expect(ids(t.getFilteredRowModel().rows)).toEqual([1, 3])
  })

  it('counts the values that are not blank for a type with no sum, with no registry', () => {
    expect(table().getColumn('status')!.getAggregationValue()).toBe(3)
  })

  it('aggregates with the type sum and keeps the type in meta', () => {
    const t = table()
    const total = t.getColumn('total')!
    expect((total.getAggregationValue() as Money).equals(usd('125.25'))).toBe(true)
    expect((total.columnDef.meta as { columnType: { name: string } }).columnType.name).toBe('money')
  })
})

describe('bigint', () => {
  const big = 2n ** 64n

  it('reads integer text exactly in a locale, and refuses other text with no throw', () => {
    expect(bigintType.parse('18,446,744,073,709,551,616', 'en-US')).toBe(big)
    expect(bigintType.parse('18.446.744.073.709.551.616', 'de-DE')).toBe(big)
    expect(bigintType.parse('-0042')).toBe(-42n)
    expect(bigintType.parse('1.5', 'en-US')).toBeUndefined()
    expect(bigintType.parse('1e3')).toBeUndefined()
    expect(bigintType.parse('abc')).toBeUndefined()
    expect(bigintType.parse('')).toBeUndefined()
    expect(bigintType.format(big, 'en-US')).toBe('18,446,744,073,709,551,616')
    expect(bigintType.plain!(big)).toBe('18446744073709551616')
  })

  it('compares, filters and sums exactly past the safe integers', () => {
    expect(bigintType.compare(big + 1n, big)).toBeGreaterThan(0)
    expect(matchesFilter(bigintType, big + 1n, { op: 'gt', value: '18446744073709551616' })).toBe(
      true,
    )
    expect(matchesFilter(bigintType, big, { op: 'between', value: [big, `${big + 2n}`] })).toBe(
      true,
    )
    expect(matchesFilter(bigintType, big, { op: 'eq', value: 'x' })).toBe(false)
    expect(bigintType.sum!([big, null, big])).toBe(big * 2n)
    expect(bigintType.filterOps).toContain('between')
  })
})

describe('the values of a closed type', () => {
  it('an enum type lists its values in declaration order', () => {
    expect(enumType(Status).values!()).toEqual(Status.values)
    expect(numberType.values).toBeUndefined()
  })
})

describe('the leaves that the UI filters write', () => {
  // The filters panel writes protocol leaves `{ column, op, value }`: the typed filter reads them.
  const row = (value: unknown) => ({ getValue: () => value })

  it('a number leaf, a BigInt text leaf and an enum label list', () => {
    const qty = columnType(numberType, { accessorKey: 'qty' }).filterFn
    expect(qty(row(3000), 'qty', { column: 'qty', op: 'gt', value: 2500 })).toBe(true)
    expect(qty(row(2000), 'qty', { column: 'qty', op: 'gt', value: 2500 })).toBe(false)
    const serial = columnType(bigintType, { accessorKey: 'serial' }).filterFn
    const big = { column: 'serial', op: 'gt', value: '9223372036854775811' }
    expect(serial(row(2n ** 63n + 4n), 'serial', big)).toBe(true)
    expect(serial(row(2n ** 63n + 3n), 'serial', big)).toBe(false)
    const status = columnType(enumType(Status), { accessorKey: 'status' }).filterFn
    const labels = { column: 'status', op: 'in', value: [Status.Open.label] }
    expect(status(row(Status.Open), 'status', labels)).toBe(true)
    expect(status(row(Status.Held), 'status', labels)).toBe(false)
  })
})

describe('a typed filter with a tree of leaves', () => {
  const row = (value: unknown) => ({ getValue: () => value })
  const def = columnType(enumType(Status), { accessorKey: 'status' })

  it('reads the `or` node of a set filter with "(Blanks)", and `and` and `not` nodes', () => {
    const openOrBlank = {
      op: 'or',
      nodes: [
        { column: 'status', op: 'in', value: ['Open'] },
        { column: 'status', op: 'blank' },
      ],
    }
    expect(def.filterFn(row(Status.Open), 'status', openOrBlank)).toBe(true)
    expect(def.filterFn(row(null), 'status', openOrBlank)).toBe(true)
    expect(def.filterFn(row(Status.Held), 'status', openOrBlank)).toBe(false)
    const notOpen = { op: 'not', node: { column: 'status', op: 'in', value: ['Open'] } }
    expect(def.filterFn(row(Status.Open), 'status', notOpen)).toBe(false)
    expect(def.filterFn(row(Status.Held), 'status', notOpen)).toBe(true)
    const both = { op: 'and', nodes: [notOpen, { column: 'status', op: 'notBlank' }] }
    expect(def.filterFn(row(null), 'status', both)).toBe(false)
    expect(def.filterFn(row(Status.Closed), 'status', both)).toBe(true)
  })

  it('sorts the values that are not of the type after the others', () => {
    const { sortFn } = columnType(numberType, { accessorKey: 'v' })
    const values = ['x', 2, null, 1]
    const sorted = [...values].sort((a, b) => sortFn(row(a), row(b), 'v'))
    expect(sorted).toEqual([1, 2, 'x', null])
    expect(sortFn(row(''), row('x'), 'v')).toBe(0)
  })

  it('autoRemove keeps a blank op, and removes what is not a filter', () => {
    const { autoRemove } = def.filterFn
    expect(autoRemove({ op: 'blank' })).toBe(false)
    expect(autoRemove({ op: 'notBlank' })).toBe(false)
    expect(autoRemove({ op: 'not', node: { op: 'eq', value: '' } })).toBe(false)
    expect(autoRemove({ op: 'eq', value: 0 })).toBe(false)
    expect(autoRemove({ op: 'eq' })).toBe(true)
    expect(autoRemove('open')).toBe(true)
  })

  it('keeps a tree as a filter: autoRemove removes only an empty leaf', () => {
    const tree = { op: 'or', nodes: [{ column: 'status', op: 'blank' }] }
    expect(def.filterFn.autoRemove(tree)).toBe(false)
    expect(def.filterFn.autoRemove({ op: 'eq', value: '' })).toBe(true)
  })
})
