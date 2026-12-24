import { defineCatalog } from '@ember-marquetry/core'
import type { ComponentDefinition } from '@ember-marquetry/core'
import { z } from 'zod'

const cell = z.union([z.string(), z.number(), z.boolean(), z.null()])

const height = z
  .number()
  .int()
  .min(120)
  .max(2000)
  .optional()
  .describe('The height in px. Default: 400.')

const gridDefinition = () =>
  ({
    description:
      'A virtualized data grid for many rows. The user moves through the cells with the keyboard and sorts a sortable column with a click on its header. Put the rows in the state and read them with $state.',
    props: z.strictObject({
      label: z.string().min(1).describe('The accessible name of the grid.'),
      columns: z
        .array(
          z.strictObject({
            key: z.string().describe('The key of the row value that the column shows.'),
            label: z.string(),
            sortable: z.boolean().optional().describe('Default: false.'),
            align: z.enum(['start', 'center', 'end']).optional(),
            width: z.number().int().min(40).max(800).optional().describe('In px. Default: 150.'),
          }),
        )
        .min(1),
      rows: z.array(z.record(z.string(), cell)).describe('One object for each row.'),
      rowKey: z
        .string()
        .optional()
        .describe('The key of the row value that identifies the row. Default: the row index.'),
      density: z.enum(['compact', 'normal', 'comfortable']).optional(),
      height,
    }),
  }) satisfies ComponentDefinition

const listDefinition = () =>
  ({
    description:
      'A virtualized list of many items. The user selects items with a click or the keyboard. Bind `selection` to read the IDs of the selected items.',
    props: z.strictObject({
      label: z.string().min(1).describe('The accessible name of the list.'),
      items: z
        .array(
          z.strictObject({
            id: z.string(),
            title: z.string(),
            description: z.string().optional(),
          }),
        )
        .describe('One object for each item.'),
      selection: z.array(z.string()).optional().describe('The IDs of the selected items. Bind it.'),
      multiselect: z.boolean().optional().describe('Default: false.'),
      height,
    }),
    events: ['selectionChange'],
  }) satisfies ComponentDefinition

const boardDefinition = () =>
  ({
    description:
      'A board of cards in lanes, such as a task board. The user moves a card to a different lane or position with a drag or the keyboard. Bind `cards` to read the new lanes.',
    props: z.strictObject({
      label: z.string().min(1).describe('The accessible name of the board.'),
      lanes: z
        .array(z.strictObject({ key: z.string(), label: z.string() }))
        .min(1)
        .describe('The lanes, in order.'),
      cards: z
        .array(
          z.strictObject({
            id: z.string(),
            title: z.string(),
            lane: z.string().describe('The key of the lane of the card.'),
            description: z.string().optional(),
          }),
        )
        .describe('The cards, in order in each lane. Bind it.'),
    }),
    events: ['move'],
  }) satisfies ComponentDefinition

/** The catalog definitions of the Lattice grid, list and board. Merge them into an app catalog. */
export function latticeDefinitions() {
  return {
    LatticeGrid: gridDefinition(),
    LatticeList: listDefinition(),
    LatticeBoard: boardDefinition(),
  } satisfies Record<string, ComponentDefinition>
}

export type LatticeDefinitions = ReturnType<typeof latticeDefinitions>

/** The Lattice catalog. Merge it into your catalog: `mergeCatalogs(catalog, latticeCatalog)`. */
export const latticeCatalog = defineCatalog({ components: latticeDefinitions() })
