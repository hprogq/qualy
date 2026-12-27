import type { ColumnKind } from '@qualy/table'
import type { Column } from '@qualy/web-table/column'
import * as m from '#messages'

interface FieldDto {
  readonly key: string
  readonly name: string
  readonly kind: ColumnKind
  readonly whole: boolean
  readonly options: readonly { readonly value: string; readonly label: string }[]
  readonly staff: boolean
  readonly judged: boolean
}

/** the room a kind of answer needs, whatever its field is called */
const ROOM: Partial<Record<ColumnKind, number>> = {
  text: 140,
  choice: 122,
  number: 92,
  date: 120,
  'yes-no': 92,
  files: 100,
}
const LEADING = 176
const LONGEST_OPTION = 212

/** a word in the head is told whole up to here, and shortened past it */
const headRoom = (name: string) => Math.min(168, [...name].length * 13 + 44)

/** the question's fields as columns: the first of them, which names the claim, has the most room */
export const fieldColumns = (fields: readonly FieldDto[]): readonly Column[] => {
  const leading = fields.find((field) => field.kind === 'text' || field.kind === 'choice')
  return fields.map((field) => {
    const longest = Math.max(0, ...field.options.map((option) => [...option.label].length))
    const room = Math.max(
      ROOM[field.kind] ?? 140,
      field.kind === 'choice' ? Math.min(LONGEST_OPTION, longest * 14 + 26) : 0,
      headRoom(field.name),
    )
    return {
      key: field.key,
      name: field.name,
      kind: field.kind,
      whole: field.whole,
      options: field.options,
      width: field === leading ? Math.max(LEADING, room) : room,
      field: true,
      staff: field.staff,
      judged:
        field.judged && !field.staff
          ? { name: m.table_moved(), brief: m.claims_adjusted() }
          : undefined,
    }
  })
}

/** the columns of a table of claims as they are listed to choose from: what was filed, what only a reviewer says, and what became of it */
export const inParts = (columns: readonly Column[]): readonly Column[] =>
  columns.map((column) =>
    column.part !== undefined
      ? column
      : {
          ...column,
          part:
            column.field !== true
              ? m.table_ofReview()
              : column.staff === true
                ? m.claims_byReviewer()
                : m.claims_filed(),
        },
  )
