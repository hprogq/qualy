import { type ColumnFacts, type ColumnKind, usualFields } from '../../claims-table/columns.ts'

// A column of a table of claims as the browser draws it: what it is called,
// how wide it stands, and how what it holds is put into words.

export interface Column {
  readonly key: string
  readonly name: string
  readonly kind: ColumnKind
  /** the heading it stands under where the columns are listed to choose from */
  readonly part?: string
  /** it begins at the left although it holds numbers: a count with something drawn beside it */
  readonly left?: boolean
  /** points, which are written with two places whatever they come to */
  readonly points?: boolean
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
  /** a field nobody files: only whoever reviews says it */
  readonly staff?: boolean
  /** a field that may be determined as something else than was filed */
  readonly judged?: boolean
  /** a column of the table's own that may be left out as well, and whether it is until somebody chooses */
  readonly optional?: 'shown' | 'hidden'
  /** a few words beside its name where it is told in full: the most it can come to */
  readonly note?: string
  /** what putting the rows in its order is called, upwards and downwards, where that is not plain */
  readonly orders?: readonly [string, string]
  /** what it comes to in a few words, where the table has more to say than its kind does */
  readonly sum?: (facts: Facts) => string
}

/** whether a reader may leave the column out */
export const isChoosable = (column: Column): boolean =>
  column.field === true || column.optional !== undefined

export type Facts = Pick<ColumnFacts, 'column' | 'filled' | 'blank' | 'kinds' | 'repeated'> & {
  readonly values: readonly { readonly key: string; readonly many: number }[]
  readonly lengths: { readonly mean: number; readonly most: number } | null
  readonly scale: {
    readonly least: number
    readonly quarter: number
    readonly middle: number
    readonly threeQuarters: number
    readonly most: number
    readonly mean: number
    readonly deviation: number | null
    readonly bins: readonly number[]
    readonly few: readonly { readonly at: number; readonly many: number }[] | null
  } | null
}

const EMPTY: Omit<Facts, 'column'> = {
  filled: 0,
  blank: 0,
  kinds: 0,
  repeated: 0,
  values: [],
  lengths: null,
  scale: null,
}

/** what a column holds; a column nothing was said of holds nothing */
export const factsOf = (facts: readonly Facts[], column: string): Facts =>
  facts.find((one) => one.column === column) ?? { ...EMPTY, column }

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
      judged: field.judged && !field.staff,
    }
  })
}

/** the columns shown until somebody chooses, of those that may be left out (claims-table/columns.ts) */
export const usualColumns = (columns: readonly Column[]): readonly string[] => {
  const usual = new Set(
    usualFields(columns.filter((column) => column.field === true)).map(({ key }) => key),
  )
  return columns
    .filter((column) =>
      column.field === true ? usual.has(column.key) : column.optional === 'shown',
    )
    .map(({ key }) => key)
}

/** which of the columns that may be left out are shown: the ones somebody chose, or the usual ones */
export const shownOf = (
  columns: readonly Column[],
  chosen: readonly string[] | null,
): readonly string[] => {
  const known = columns.filter(isChoosable).map(({ key }) => key)
  const shown = known.filter((key) => chosen?.includes(key) === true)
  return shown.length === 0 ? usualColumns(columns) : shown
}

/** the columns as the table draws them, those left out left out */
export const drawnOf = (columns: readonly Column[], shown: readonly string[]): readonly Column[] =>
  columns.filter((column) => !isChoosable(column) || shown.includes(column.key))
