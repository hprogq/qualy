import {
  choiceLabel,
  displayDescription,
  displayTitle,
  inputOrder,
  isDateString,
  kindOf,
  type AtomicSchema,
  type ChoiceSchema,
  type NormalizedInputSchema,
} from '@qualy/value-schema'
import { SCORE_AMOUNT_SCHEMA } from '@qualy/value-schema/score'
import { draftFromValue, materializeField, type FieldDraft } from '@qualy/web-value-form/model'
import * as m from '#messages'

// The columns examples are written in: what each is called, a column to every
// parameter, and what it should come to. What stands in a cell is what the
// example holds, in the words of the page; what is typed into one is read by
// the kind of its column, and kept as it was typed where it is no such value.

export const NAME = 'name:'
export const EXPECTED = 'expected:'

export interface InputColumn {
  /** the parameter, which no other column can be called like */
  readonly key: string
  readonly title: string
  readonly note: string | undefined
  readonly schema: AtomicSchema
  readonly numeric: boolean
}

export const isNumeric = (schema: AtomicSchema): boolean =>
  ['integer', 'decimal'].includes(kindOf(schema) ?? '')

export const columnsOf = (
  parameters: NormalizedInputSchema,
  locale: string,
): readonly InputColumn[] =>
  inputOrder(parameters).map((key) => {
    const schema = parameters.properties[key]!
    return {
      key,
      schema,
      title: displayTitle(schema, key, locale),
      note: displayDescription(schema, locale),
      numeric: isNumeric(schema),
    }
  })

/** what can be picked in a cell of this kind; null where it is typed */
export const picksOf = (
  schema: AtomicSchema,
  locale: string,
): readonly { readonly value: string; readonly label: string }[] | null => {
  const kind = kindOf(schema)
  if (kind === 'boolean') {
    return [
      { value: 'true', label: m.value_yes() },
      { value: 'false', label: m.value_no() },
    ]
  }
  if (kind !== 'choice') return null
  const choice = schema as ChoiceSchema
  return choice.enum.map((value) => ({ value, label: choiceLabel(choice, value, locale) }))
}

/** a value as its cell says it */
export const cellWords = (schema: AtomicSchema, value: unknown, locale: string): string => {
  if (value === undefined) return ''
  const picked = picksOf(schema, locale)?.find((one) => one.value === String(value))
  return picked?.label ?? (typeof value === 'string' ? value : JSON.stringify(value))
}

/** a value as it is begun with when its cell is written in */
export const cellDraft = (schema: AtomicSchema, value: unknown): string =>
  String(draftFromValue(schema, value) ?? '')

/** 2026/9/1 and 20260901 are days as well as 2026-09-01 */
const dayIn = (text: string): string => {
  const [, year, month, day] =
    /^(\d{4})[-/.年]?(\d{1,2})[-/.月]?(\d{1,2})日?$/.exec(text.trim()) ?? []
  if (year === undefined) return text
  const said = `${year}-${month!.padStart(2, '0')}-${day!.padStart(2, '0')}`
  return isDateString(said) ? said : text
}

/**
 * What a cell holds once this is typed or pasted into it; undefined where that
 * is nothing. An empty text is a text to whoever took the last letter out of
 * it, and nothing where a pasted table has nothing.
 */
export const cellValue = (
  schema: AtomicSchema,
  text: string,
  locale: string,
  byHand: boolean,
): unknown => {
  const picks = picksOf(schema, locale)
  const typed = text.trim()
  if (picks !== null) {
    if (typed === '') return undefined
    const like = (words: string) => words.toLowerCase() === typed.toLowerCase()
    const picked = picks.find(({ value, label }) => like(value) || like(label))?.value
    if (picked === undefined) return typed
    return kindOf(schema) === 'boolean' ? picked === 'true' : picked
  }
  const kind = kindOf(schema)
  if (typed === '' && !(kind === 'text' && byHand)) return undefined
  const draft: FieldDraft = kind === 'date' ? dayIn(text) : text
  const read = materializeField(schema, draft)
  return read.kind === 'value' ? read.value : read.kind === 'empty' ? undefined : draft
}

/** an amount as it is typed where one is expected */
export const amountIn = (text: string): string => {
  const read = materializeField(SCORE_AMOUNT_SCHEMA, text)
  return read.kind === 'value' ? String(read.value) : text.trim()
}
