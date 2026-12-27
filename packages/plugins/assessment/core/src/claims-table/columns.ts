// The columns of a table of claims, and how one is narrowed.
//
// Whatever lists claims - what waits for a reviewer, everything filed in a
// round - lists them the same way: who, what was filed under the question's
// own fields, how it stands. A column says what kind of thing it holds, and
// that alone decides how it can be narrowed and how it is summed up: by what
// was said for words, by how much for anything with a scale.
//
// Pure, and read by both sides of the wire. What any table has in common is in
// `@qualy/table`.

import { type ColumnKind, movedColumn, usualFields } from '@qualy/table'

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
