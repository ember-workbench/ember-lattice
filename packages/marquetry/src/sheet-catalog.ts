import { defineCatalog } from '@ember-marquetry/core'
import type { ComponentDefinition } from '@ember-marquetry/core'
import { z } from 'zod'

/** An A1 cell ref, such as `B12`. */
export const A1_CELL = /^[A-Za-z]{1,3}[1-9]\d{0,6}$/

const cellSchema = () =>
  z.strictObject({
    ref: z.string().regex(A1_CELL).describe('The A1 ref of the cell, such as B2.'),
    value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
    formula: z
      .string()
      .startsWith('=')
      .optional()
      .describe('A formula in A1 form, such as "=A2*2".'),
    format: z.string().optional().describe('An Excel number format, such as "#,##0.00".'),
  })

/** The catalog definition of the Lattice sheet: `@ember-lattice/marquetry/sheet`. */
export function latticeSheetDefinitions() {
  return {
    LatticeSheet: {
      description:
        'A spreadsheet with formulas, number formats and sheet tabs. The user edits the cells. Give each cell an A1 ref, and a value or a formula such as "=SUM(B2:B9)".',
      props: z.strictObject({
        label: z.string().min(1).describe('The accessible name of the sheet grid.'),
        sheets: z
          .array(
            z.strictObject({
              name: z.string().min(1),
              rows: z.number().int().min(1).max(10_000).describe('The number of rows.'),
              cols: z.number().int().min(1).max(200).describe('The number of columns.'),
              cells: z.array(cellSchema()),
            }),
          )
          .min(1),
        height: z
          .number()
          .int()
          .min(120)
          .max(2000)
          .optional()
          .describe('The height in px. Default: 400.'),
      }),
    },
  } satisfies Record<string, ComponentDefinition>
}

export type LatticeSheetDefinitions = ReturnType<typeof latticeSheetDefinitions>

/** The Lattice sheet catalog. Merge it into your catalog. */
export const latticeSheetCatalog = defineCatalog({ components: latticeSheetDefinitions() })
