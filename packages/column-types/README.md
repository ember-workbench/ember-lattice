# @ember-lattice/column-types

Built-in column types for Lattice: text, number, money, decimal, percent, date, datetime,
boolean, enum, url, email and json. Money, decimal, percent, boolean, url and email use Millwork
codecs. Enum uses a real-enums class.

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## Use

Give a type to `@type` of a column. The type sets the sort, the filter, the aggregation and the
text of the cells:

```gts
import { enumType, moneyType } from '@ember-lattice/column-types'

const money = moneyType({ currency: 'USD' })
const state = enumType(OrderState)

<template>
  <LatticeGrid @data={{orders}} @label='Orders' as |g|>
    <g.Column @id='total' @label='Total' @type={{money}} @sortable={{true}} />
    <g.Column @id='state' @label='State' @type={{state}} />
  </LatticeGrid>
</template>
```

In the engine form, `columnType(type, def)` sets `sortFn`, `filterFn`, `aggregationFn` and
`meta.columnType` of a column def. The values in `def` win:

```ts
import { columnType, enumType, moneyType } from '@ember-lattice/column-types'

const columns = [
  columnType(moneyType({ currency: 'USD' }), { accessorKey: 'total' }),
  columnType(enumType(OrderState), { accessorKey: 'state' }),
]
```

A type has:

- `compare(a, b)`: the sort order. An enum sorts in declaration order.
- `format(value, locale)`: the text of a value, through `Intl`.
- `parse(text, locale)`: a value from text. Bad text gives `undefined`.
- `filterOps`: the default filter ops. A filter value is `{ op, value }`, for example
  `{ op: 'gt', value: '$10.00' }`. Text values are parsed first.
- `aggregate` and `sum`: the default aggregation. The money sum is exact, and has no value for
  mixed currencies.

Millwork core has no date type. A date value is a `Date`, an epoch number or ISO text.
