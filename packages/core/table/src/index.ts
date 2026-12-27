// The columns of a table, and how one is narrowed.
//
// Whatever is listed - people, claims, what was done - is listed the same way.
// A column says what kind of thing it holds, and that alone decides how it can
// be narrowed and how it is summed up: by what was said for words, by how much
// for anything with a scale.
//
// Pure, and read by both sides of the wire.

export const COLUMN_KINDS = [
  'person',
  'unit',
  'reviewer',
  'question',
  'claim',
  'state',
  'text',
  'choice',
  'number',
  'date',
  'yes-no',
  'files',
  'moment',
  'span',
] as const
export type ColumnKind = (typeof COLUMN_KINDS)[number]

/** the kinds with a scale: narrowed from here to there, and summed up by how they lie on it */
const SCALED: ReadonlySet<ColumnKind> = new Set(['number', 'date', 'moment', 'span'])
export const isScaled = (kind: ColumnKind): boolean => SCALED.has(kind)

/** the rows whose value here is something else than it was first */
export const movedColumn = (key: string): string => `moved:${key}`
/** what such a row says in that column; the others say nothing */
export const MOVED = 'yes'

/** as many fields as are read at a glance; the others wait to be asked for */
const AT_FIRST = 10

/**
 * The fields a table shows until somebody chooses: the first of what is
 * filed, and not the files, which a table can only count - unless files are
 * all there is - then whatever only a reviewer fills in.
 */
export const usualFields = <Field extends { readonly kind: ColumnKind; readonly staff?: boolean }>(
  fields: readonly Field[],
): readonly Field[] => {
  const filed = fields.filter((field) => field.staff !== true)
  const words = filed.filter((field) => field.kind !== 'files')
  return [
    ...(words.length === 0 ? filed : words).slice(0, AT_FIRST),
    ...fields.filter((field) => field.staff === true),
  ]
}

/** one column narrowed: to some of what it holds, or to a stretch of its scale */
export type Narrowing =
  | { readonly column: string; readonly values: readonly string[] }
  | { readonly column: string; readonly from: number | null; readonly to: number | null }

/** the most columns narrowed at once, and the most values one is narrowed to */
const MOST_NARROWED = 20
const MOST_VALUES = 200
/** and as long as what a table is narrowed to may be on its way */
export const LONGEST_FILTER = 4000

const numberOr = (value: unknown): number | null | undefined =>
  value === undefined || value === null
    ? null
    : typeof value === 'number' && Number.isFinite(value)
      ? value
      : undefined

/**
 * The narrowings an address carries, as a json object of its columns:
 * `{"field:level":["省级"],"waited":{"from":86400}}`. Null where it is no such
 * thing. A column the table does not have (any more) narrows nothing.
 */
export const narrowingsOf = (
  text: string | undefined,
  known: ReadonlySet<string>,
): readonly Narrowing[] | null => {
  if (text === undefined || text === '') return []
  let said: unknown
  try {
    said = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof said !== 'object' || said === null || Array.isArray(said)) return null
  const narrowings: Narrowing[] = []
  for (const [column, how] of Object.entries(said)) {
    if (Array.isArray(how)) {
      if (how.length > MOST_VALUES || !how.every((one) => typeof one === 'string')) return null
      if (known.has(column) && how.length > 0) narrowings.push({ column, values: how })
      continue
    }
    if (typeof how !== 'object' || how === null) return null
    const from = numberOr((how as { from?: unknown }).from)
    const to = numberOr((how as { to?: unknown }).to)
    if (from === undefined || to === undefined) return null
    if (known.has(column) && (from !== null || to !== null)) narrowings.push({ column, from, to })
  }
  return narrowings.length > MOST_NARROWED ? null : narrowings
}

/** the order an address asks for: a column, the largest or latest first where it begins with a minus */
export interface TableOrder {
  readonly column: string
  readonly down: boolean
}

export const orderOf = (
  text: string | undefined,
  known: ReadonlySet<string>,
  usual: TableOrder,
): TableOrder => {
  if (text === undefined || text === '') return usual
  const down = text.startsWith('-')
  const column = down ? text.slice(1) : text
  return known.has(column) ? { column, down } : usual
}

/** how the values of a column with a scale lie on it */
export interface ColumnScale {
  readonly least: number
  readonly quarter: number
  readonly middle: number
  readonly threeQuarters: number
  readonly most: number
  readonly mean: number
  /** how far they lie from the mean, as one of many says it; null for a single one */
  readonly deviation: number | null
  /** how many lie in each of `BINS` equal stretches from the least to the most */
  readonly bins: readonly number[]
  /** the different values themselves, where they are few enough to be told one by one */
  readonly few: readonly { readonly at: number; readonly many: number }[] | null
}

/** how the words said in a column run */
export interface ColumnLengths {
  readonly mean: number
  readonly most: number
}

/** what a column holds, over the rows every other column lets through */
export interface ColumnFacts {
  readonly column: string
  /** the rows that say something here, and those that do not */
  readonly filled: number
  readonly blank: number
  /** how many different things are said; nought for a scale, which is not told by its values */
  readonly kinds: number
  /** what is said and how often, the most frequent first; the first `MOST_SAID` of them */
  readonly values: readonly { readonly key: string; readonly many: number }[]
  /** how many of them more than one row says */
  readonly repeated: number
  /** for words somebody wrote; null for everything chosen or measured */
  readonly lengths: ColumnLengths | null
  readonly scale: ColumnScale | null
}

export const BINS = 48
/** as many different values on a scale as are still told one by one */
export const FEW_VALUES = 6
export const MOST_SAID = 80
