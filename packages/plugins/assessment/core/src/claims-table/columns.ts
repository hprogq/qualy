// The columns of a table of claims, and how one is narrowed.
//
// Whatever lists claims - what waits for a reviewer, everything filed in a
// round - lists them the same way: who, what was filed under the question's
// own fields, how it stands. A column says what kind of thing it holds, and
// that alone decides how it can be narrowed and how it is summed up: by what
// was said for words, by how much for anything with a scale.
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

/** a field of the question's form as a column of its table */
export interface FieldColumn {
  readonly key: string
  readonly name: string
  readonly kind: ColumnKind
  /** a number that is counted rather than measured */
  readonly whole: boolean
  /** what may be chosen, in the form's order; the words are the form's own */
  readonly options: readonly { readonly value: string; readonly label: string }[]
  /** where each version of the form keeps its answer: the versions without it say nothing */
  readonly held: readonly { readonly revisionId: string; readonly at: string }[]
  /** where each version of the question keeps what a claim was determined as here */
  readonly judged: readonly { readonly revisionId: string; readonly at: string }[]
  /** filled in by whoever reviews, and asked of nobody who files */
  readonly staff: boolean
}

interface FormField {
  readonly id?: string
  readonly key?: string
  readonly type?: string
  readonly label?: string
  readonly options?: readonly { readonly value?: string; readonly label?: string }[]
}

const KIND_OF: Readonly<Record<string, ColumnKind>> = {
  text: 'text',
  choice: 'choice',
  integer: 'number',
  decimal: 'number',
  date: 'date',
  boolean: 'yes-no',
  attachment: 'files',
}

const fieldsOf = (formConfig: unknown): readonly FormField[] => {
  const fields = (formConfig as { fields?: unknown } | null | undefined)?.fields
  return Array.isArray(fields) ? (fields as readonly FormField[]) : []
}

/** a field is the same one across versions of the form by its id, or its key where it has none */
const identityOf = (field: FormField): string | null => field.id ?? field.key ?? null

/** the key a field's column goes by, on the wire and in an address */
export const fieldColumnKey = (identity: string): string => `field:${identity}`

/**
 * A question's fields as columns, in the order its form has today. A claim
 * keeps the version of the form it was filed under, so each column knows
 * where every version keeps its answer. A field whose type changed is
 * another field from then on, and what was said before is not read as it.
 */
export const fieldColumnsOf = (
  current: { readonly formConfig: unknown } | null,
  versions: readonly { readonly id: string; readonly formConfig: unknown }[],
): readonly FieldColumn[] =>
  fieldsOf(current?.formConfig).flatMap((field): readonly FieldColumn[] => {
    const identity = identityOf(field)
    const kind = KIND_OF[field.type ?? '']
    if (identity === null || kind === undefined) return []
    return [
      {
        key: fieldColumnKey(identity),
        name: field.label ?? field.key ?? identity,
        kind,
        whole: field.type === 'integer',
        options: (field.options ?? []).flatMap((option) =>
          option.value === undefined
            ? []
            : [{ value: option.value, label: option.label ?? option.value }],
        ),
        held: versions.flatMap((version) => {
          const then = fieldsOf(version.formConfig).find((one) => identityOf(one) === identity)
          return then?.key === undefined || KIND_OF[then.type ?? ''] !== kind
            ? []
            : [{ revisionId: version.id, at: then.key }]
        }),
        judged: [],
        staff: false,
      },
    ]
  })

/** the claims whose determination here is something else than what was filed */
export const movedColumn = (key: string): string => `moved:${key}`
/** what such a claim says in that column; the others say nothing */
export const MOVED = 'yes'

/** as many of a question's fields as are read at a glance; the others wait to be asked for */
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

/** every field there is, where one names them by their keys */
export const EVERY_FIELD = '*'

/**
 * The fields a table is read with: the ones named, or the usual ones, and
 * whichever others it is narrowed or put in order by. A question may have
 * dozens, and working out what each holds takes the longer the more there are.
 */
export const fieldsRead = (
  fields: readonly FieldColumn[],
  named: string | undefined,
  used: readonly string[],
): readonly FieldColumn[] => {
  if (named === EVERY_FIELD) return fields
  const keys = new Set(named === undefined || named === '' ? [] : named.split(','))
  const shown = fields.filter((field) => keys.has(field.key))
  const read = new Set([
    ...(shown.length === 0 ? usualFields(fields) : shown).map(({ key }) => key),
    ...used,
  ])
  return fields.filter((field) => read.has(field.key) || read.has(movedColumn(field.key)))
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

/** what a column holds, over the claims every other column lets through */
export interface ColumnFacts {
  readonly column: string
  /** the claims that say something here, and those that do not */
  readonly filled: number
  readonly blank: number
  /** how many different things are said; nought for a scale, which is not told by its values */
  readonly kinds: number
  /** what is said and how often, the most frequent first; the first `MOST_SAID` of them */
  readonly values: readonly { readonly key: string; readonly many: number }[]
  /** how many of them more than one claim says */
  readonly repeated: number
  /** for words somebody wrote; null for everything chosen or measured */
  readonly lengths: ColumnLengths | null
  readonly scale: ColumnScale | null
}

export const BINS = 48
/** as many different values on a scale as are still told one by one */
export const FEW_VALUES = 6
export const MOST_SAID = 80
