---
'@ember-lattice/column-types': patch
---

- A number, a `bigint` or a money text with the minus sign U+2212 keeps its sign: `numberType.parse('−5', 'sv-SE')` gives `-5`, not `5`.
- `numberType.parse('1e3')` gives `undefined`, not `13`.
- `dateType` reads text such as `Mar 1, 2024` as that UTC day in each time zone. Before, it was the day before in a zone east of UTC.
- `dateType` reads text with an offset, such as `2024-03-01 23:30:00+00`, as the UTC day, and text with the name of a zone, such as `Fri Mar 01 2024 00:00:00 GMT+0100 (CET)`, as the day in the text. The day is the same in each time zone.
- `datetimeType` reads text with a zone name, such as `Fri, 01 Mar 2024 13:05:00 GMT`. Before, it gave no value. It uses the offset in the text of a JavaScript `Date`, such as `GMT+0100 (Central European Standard Time)`. Before, it read the local time as UTC.
- An epoch number outside the range of a `Date` is not a date value. Before, a text filter on it threw a `RangeError`.
- The aggregation of `columnType` skips the values that are not of the type. Before, `[1, '', 2]` gave the text `12`.
- The sum of a money or a decimal column takes more than 100,000 rows. Before, it threw a `RangeError`.
