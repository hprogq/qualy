import type { ColumnFacts, ColumnKind } from '../../claims-table/columns.ts'

// A column of a table of claims as the browser draws it: what it is called,
// how wide it stands, and how what it holds is put into words.

export interface Column {
  readonly key: string
  readonly name: string
  readonly kind: ColumnKind
  /** a number that is counted rather than measured */
  readonly whole?: boolean
  /** what may be chosen, in the form's order */
  readonly options?: readonly { readonly value: string; readonly label: string }[]
  /** the name behind a value that is an id: a unit, a question, a kind of round */
  readonly nameOf?: (value: string) => string
  readonly width: number
  /** the edge it stays at while the others go by */
  readonly stays?: 'start' | 'end'
  /** one of the question's own fields, which may be left out of the table */
  readonly field?: boolean
}

export type Facts = Pick<ColumnFacts, 'column' | 'filled' | 'blank' | 'kinds'> & {
  readonly values: readonly { readonly key: string; readonly many: number }[]
  readonly scale: {
    readonly least: number
    readonly quarter: number
    readonly middle: number
    readonly threeQuarters: number
    readonly most: number
    readonly bins: readonly number[]
  } | null
}

const EMPTY: Omit<Facts, 'column'> = { filled: 0, blank: 0, kinds: 0, values: [], scale: null }

/** what a column holds; a column nothing was said of holds nothing */
export const factsOf = (facts: readonly Facts[], column: string): Facts =>
  facts.find((one) => one.column === column) ?? { ...EMPTY, column }

interface FieldDto {
  readonly key: string
  readonly name: string
  readonly kind: ColumnKind
  readonly whole: boolean
  readonly options: readonly { readonly value: string; readonly label: string }[]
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
    }
  })
}

/** as many of a question's fields as are read at a glance; the others wait in the list of fields */
const AT_FIRST = 8

/**
 * The fields shown until somebody chooses: the first of them, and not the
 * files, which a table can only count - unless files are all there is.
 */
export const usualFields = (columns: readonly Column[]): readonly string[] => {
  const fields = columns.filter((column) => column.field === true)
  const words = fields.filter((column) => column.kind !== 'files')
  return (words.length === 0 ? fields : words).slice(0, AT_FIRST).map(({ key }) => key)
}
