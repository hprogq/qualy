import {
  type AtomicSchema,
  type ChoiceSchema,
  DATE_MAXIMUM,
  DATE_MINIMUM,
  DECIMAL_MAXIMUM,
  DECIMAL_MINIMUM,
  kindOf,
} from '@qualy/value-schema'
import { draftFromValue } from '@qualy/web-value-form/model'
import type { EvidenceFieldSpec, EvidencePayload } from '../../entry/evidence-spec.ts'
import { offeredOptions } from '../../entry/model.ts'
import type { Determination, TrialRecord } from './trial.ts'

// Something plausible for every field of a question, made up from what each of
// them takes: whoever set it up sees it filled in and scored at a press, and
// goes on from there. A field that wants a shape of its own is left to them.

type Range = { readonly start: string; readonly end: string }

/** the least a number may be, or one where that is nothing or less */
const numberIn = (low: number | undefined, high: number | undefined): number => {
  const least = low ?? Number.NEGATIVE_INFINITY
  const most = high ?? Number.POSITIVE_INFINITY
  return least > 1 ? least : most < 1 ? most : 1
}

const read = (bound: unknown): number | undefined => {
  const number = bound === undefined || bound === '' ? Number.NaN : Number(bound)
  return Number.isFinite(number) ? number : undefined
}

const textOf = (label: string, least: number, most: number): string => {
  const words = label.trim() === '' ? '-' : label.trim()
  const long = words.length >= least ? words : words.padEnd(least, words)
  return long.slice(0, most)
}

/** a day the round takes, the last of it where the field sets no other */
const dayOf = (min: unknown, max: unknown, { start, end }: Range): string => {
  const latest = typeof max === 'string' && max !== '' && max < end ? max : end
  const from = typeof min === 'string' && min !== '' ? min : start
  return latest < from ? from : latest
}

const filedAs = (field: EvidenceFieldSpec, range: Range): EvidencePayload[string] | undefined => {
  switch (field.type) {
    case 'text':
      return field.pattern === undefined
        ? textOf(field.label, field.minLength ?? 0, field.maxLength ?? 60)
        : undefined
    case 'integer':
      return numberIn(read(field.min), read(field.max))
    case 'decimal':
      return String(numberIn(read(field.min), read(field.max)))
    case 'date':
      return dayOf(field.min, field.max, range)
    case 'choice':
      return offeredOptions(field)[0]?.value
    case 'boolean':
      return true
    case 'attachment':
      return undefined
  }
}

const settledAs = (schema: AtomicSchema, range: Range): unknown => {
  const held = schema as unknown as Readonly<Record<string, unknown>>
  switch (kindOf(schema)) {
    case 'text':
      return held['pattern'] === undefined
        ? textOf(
            schema.title ?? '',
            Number(held['minLength'] ?? 0),
            Number(held['maxLength'] ?? 60),
          )
        : undefined
    case 'integer':
      return numberIn(read(held['minimum']), read(held['maximum']))
    case 'decimal':
      return String(numberIn(read(held[DECIMAL_MINIMUM]), read(held[DECIMAL_MAXIMUM])))
    case 'date':
      return dayOf(held[DATE_MINIMUM], held[DATE_MAXIMUM], range)
    case 'choice':
      return (schema as ChoiceSchema).enum[0]
    case 'boolean':
      return true
  }
}

/** a record with all of it: what is filed, and whatever is settled that starts from no field */
export const exampleOf = (
  key: number,
  fields: readonly EvidenceFieldSpec[],
  determinations: readonly Determination[],
  range: Range,
): TrialRecord => ({
  key,
  payload: Object.fromEntries(
    fields.flatMap((field) => {
      const value = filedAs(field, range)
      return value === undefined ? [] : [[field.key, value]]
    }),
  ),
  determined: Object.fromEntries(
    determinations.flatMap(({ parameter, schema, from }) => {
      const value = from === null ? settledAs(schema, range) : undefined
      const draft = value === undefined ? undefined : draftFromValue(schema, value)
      return draft === undefined ? [] : [[parameter, draft]]
    }),
  ),
})
