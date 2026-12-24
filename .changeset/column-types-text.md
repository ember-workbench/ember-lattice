---
'@ember-lattice/column-types': patch
---

- A number, a `bigint` or a money text with the minus sign U+2212 keeps its sign: `numberType.parse('−5', 'sv-SE')` gives `-5`, not `5`.
- `numberType.parse('1e3')` gives `undefined`, not `13`.
- `dateType` reads text such as `Mar 1, 2024` as that UTC day in each time zone. Before, it was the day before in a zone east of UTC.
- `datetimeType` reads text with a zone name, such as `Fri, 01 Mar 2024 13:05:00 GMT`. Before, it gave no value.
- An epoch number outside the range of a `Date` is not a date value. Before, a text filter on it threw a `RangeError`.
- The aggregation of `columnType` skips the values that are not of the type. Before, `[1, '', 2]` gave the text `12`.
- The sum of a money or a decimal column takes more than 100,000 rows. Before, it threw a `RangeError`.
