import type { Column } from '@qualy/web-table/column'
import type { OrgShape } from '../shape.ts'
import * as m from '#messages'

/**
 * What is told of every unit in the list of them; before the units are here
 * the columns stand under the same names, as wide as they are going to be.
 */
export const unitColumns = (
  shape?: OrgShape,
  labels?: ReadonlyMap<string, string>,
): readonly Column[] => [
  {
    key: 'name',
    name: m.unit(),
    kind: 'person',
    width: 240,
    stays: 'start',
    sum: ({ filled }) => m.types_units({ count: filled }),
  },
  {
    key: 'type',
    name: m.typeColumn(),
    kind: 'choice',
    width: 128,
    options: (shape?.types ?? []).map(({ id, name }) => ({ value: id, label: name })),
  },
  {
    key: 'parent',
    name: m.parentUnit(),
    kind: 'unit',
    width: 210,
    nameOf: (id) => labels?.get(id) ?? '',
  },
  { key: 'under', name: m.unitsBelowMany(), kind: 'number', whole: true, width: 128 },
  ...(shape?.people === null
    ? []
    : [
        {
          key: 'people',
          name: m.people(),
          kind: 'number' as const,
          whole: true,
          width: 128,
        },
      ]),
]
