import type { SupportedLocale } from '@qualy/i18n-contract'
import { choiceLabel, displayTitle, kindOf, type NormalizedAtomicSchema } from '@qualy/value-schema'
import { own, type ScoringPlan } from '../scoring/plan.ts'
import { recognitionFormFields } from '../scoring/recognition.ts'
import { type ColumnKind } from '@qualy/table'
import { type FieldColumn, fieldColumnKey } from './columns.ts'

// The columns of a question whose claims have been decided: each field with
// what a claim was determined as in it, and after them what nobody files and
// only a reviewer says.
//
// Which determination belongs to which field is the question's to say: one
// that starts out as somebody's answer stands in that answer's column. A
// claim keeps the version of the question it was determined under, so every
// version is asked where it kept each of them.

/** a version of the question with the plan its determinations were made under, where that can be read */
export interface JudgedVersion {
  readonly id: string
  readonly plan: ScoringPlan | null
}

const KIND_OF: Readonly<Record<ReturnType<typeof kindOf>, ColumnKind>> = {
  text: 'text',
  choice: 'choice',
  integer: 'number',
  decimal: 'number',
  date: 'date',
  boolean: 'yes-no',
}

/** the key of a column no field of the form fills in */
export const staffColumnKey = (recognitionId: string): string => `staff:${recognitionId}`

/** the determinations of a plan that start out from a field, in the order a reviewer meets them */
const startingFrom = (plan: ScoringPlan, key: string): readonly string[] =>
  (recognitionFormFields(plan) ?? []).flatMap(({ id }) => {
    const from = own(plan.defaultBindings, id)?.fieldId
    return from !== undefined && fieldColumnKey(from) === key ? [id] : []
  })

const staffColumn = (
  id: string,
  schema: NormalizedAtomicSchema,
  versions: readonly JudgedVersion[],
  locale: SupportedLocale,
): FieldColumn => ({
  key: staffColumnKey(id),
  name: displayTitle(schema, id, locale),
  kind: KIND_OF[kindOf(schema)],
  whole: kindOf(schema) === 'integer',
  options:
    'enum' in schema
      ? schema.enum.map((value) => ({ value, label: choiceLabel(schema, value, locale) }))
      : [],
  held: [],
  judged: versions.flatMap((version) => {
    const then = version.plan === null ? undefined : own(version.plan.recognitionSchemas, id)
    return then === undefined || KIND_OF[kindOf(then)] !== KIND_OF[kindOf(schema)]
      ? []
      : [{ revisionId: version.id, at: id }]
  }),
  staff: true,
})

export const judgedColumnsOf = (
  fields: readonly FieldColumn[],
  /** the version the question stands at, which says what is determined today */
  currentId: string | null,
  versions: readonly JudgedVersion[],
  locale: SupportedLocale,
): readonly FieldColumn[] => {
  const current = versions.find((version) => version.id === currentId)?.plan ?? null
  // two determinations may start out from one answer: the first stands in its
  // column, and the others are columns of their own
  const beside = new Map(
    fields.flatMap(({ key }): [string, string][] => {
      const [first] = current === null ? [] : startingFrom(current, key)
      return first === undefined ? [] : [[key, first]]
    }),
  )
  const taken = new Set(beside.values())
  return [
    ...fields.map((field) => ({
      ...field,
      judged: versions.flatMap(({ id, plan }) => {
        if (plan === null) return []
        const here = startingFrom(plan, field.key)
        const same = here.find((one) => one === beside.get(field.key)) ?? here[0]
        return same === undefined ? [] : [{ revisionId: id, at: same }]
      }),
    })),
    ...(current === null ? [] : (recognitionFormFields(current) ?? [])).flatMap(({ id, schema }) =>
      taken.has(id) ? [] : [staffColumn(id, schema, versions, locale)],
    ),
  ]
}
