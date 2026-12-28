import { type Asked, isCode, PROMPT_LOCALE } from '@qualy/plugin-assessment/plugin'
import {
  canonicalDecimal,
  choiceLabel,
  IN_MATERIAL_RANGE,
  isDateString,
  kindOf,
  MAX_SCALE,
  normalizeAtomicSchema,
  type AtomicSchema,
} from '@qualy/value-schema'
import { validateValue } from '@qualy/value-schema/validate'
import type { FieldFound, Note, ValueFound } from '../finding.ts'
import type { FieldAnswer } from './answers.ts'
import { type NamedRule, shown } from './claim-words.ts'
import { bare, standsIn } from './letters.ts'
import { allWords, type Sheet } from './sheets.ts'
import { spotsOf } from './spots.ts'

// What the material says of a field, beside what was filed in it.
//
// The understanding is the model's: which record of the material a claim is
// about, what a date in another calendar is in this one, whether two ways of
// saying something are one thing. Everything that can be worked out is worked
// out here, by the type of the field and nothing else: whether what it says
// it read is there at all, sums, dates as far as they are written, numbers.
//
// Said is only what is certain. What cannot be told says so, and a difference
// on material nobody can read is none.

export interface Held {
  readonly sheets: readonly Sheet[]
  /** the first day the material may be of, and the first it may not be of any more */
  readonly range: { readonly start: string; readonly end: string }
  readonly rules: readonly NamedRule[]
}

/** whether any of it can be read from end to end */
export const readable = (sheets: readonly Sheet[]): boolean =>
  sheets.some(({ clear }) => clear === 'all')

const numberOf = (value: unknown): number | null => {
  const [found] =
    String(value ?? '')
      .replace(/[,，\s]/gu, '')
      .match(/-?\d+(\.\d+)?/) ?? []
  return found === undefined ? null : Number(found)
}

const placesOf = (value: unknown): number => /\.(\d+)$/.exec(String(value))?.[1]?.length ?? 0

/** the same number, as exactly as the one that was filed is written */
export const sameNumber = (found: number, filed: unknown): boolean => {
  const other = numberOf(filed)
  if (other === null) return false
  const places = placesOf(filed)
  return Math.abs(found - other) <= (places === 0 ? 1e-9 : 0.5 / 10 ** places)
}

/**
 * A date as far as it is written - a year, a month of it or a day - or two of
 * them with a stroke between, as the first and the last of what it may be.
 */
export const datesOf = (said: string): readonly [string, string] | null => {
  const [from = '', until = from] = said.split('/').map((part) => {
    const bits = part
      .trim()
      .split(/[-.年月日]+/u)
      .filter(Boolean)
    return bits.map((bit, n) => (n === 0 ? bit : bit.padStart(2, '0'))).join('-')
  })
  return [from, until].every((one) => /^\d{4}(-\d{2}){0,2}$/.test(one)) ? [from, until] : null
}

/** whether a day is one a date may mean; null for what is no date */
export const sameDay = (said: string, filed: string): boolean | null => {
  const dates = datesOf(said)
  if (dates === null) return null
  const [from, until] = dates
  return filed.slice(0, from.length) >= from && filed.slice(0, until.length) <= until
}

/** all of what is written lies outside of a time */
const outside = (said: string, { start, end }: Held['range']): boolean => {
  const dates = datesOf(said)
  if (dates === null) return false
  const [from, until] = dates
  return until < start.slice(0, until.length) || from >= end.slice(0, from.length).padEnd(10, '~')
}

const isNumber = (schema: AtomicSchema) => ['integer', 'decimal'].includes(kindOf(schema))

/** a sum the model was not asked to make, or the number it gives */
const amountOf = (
  answer: FieldAnswer | undefined,
): { total: number; parts: readonly number[] } | null => {
  const { value, add } = answer ?? { value: null, add: null }
  const parts = (add ?? []).map(numberOf)
  if (parts.length > 1 && parts.every((part) => part !== null)) {
    // what was written with two places adds up to two places
    const scale = 10 ** Math.max(...parts.map(placesOf))
    return { total: Math.round(parts.reduce((sum, part) => sum + part, 0) * scale) / scale, parts }
  }
  const one = numberOf(value) ?? parts[0] ?? null
  return one === null ? null : { total: one, parts: [] }
}

/** as many letters as nobody would write twice for two different things */
const TELLING = 6
/** whether what was filed stands in the material word for word */
const isThere = (words: string, filed: unknown) => {
  const own = bare(filed)
  return [...own].length >= TELLING && bare(words).includes(own)
}

const YES = new Set(['yes', 'true', '是'])
const NO = new Set(['no', 'false', '否'])
const truthOf = (value: unknown): boolean | null => {
  const said = String(value).trim().toLowerCase()
  return YES.has(said) ? true : NO.has(said) ? false : null
}

/** what is stored for an option, by what it is called */
const optionOf = (schema: AtomicSchema, value: unknown): string | null =>
  'enum' in schema
    ? (schema.enum.find(
        (one) => bare(choiceLabel(schema, one, PROMPT_LOCALE)) === bare(value) || one === value,
      ) ?? null)
    : null

type Verdict = FieldFound['says']

const verdictOf = (schema: AtomicSchema, filed: unknown, answer: FieldAnswer): Verdict => {
  const { value } = answer
  const sure = (same: boolean | null): Verdict =>
    same === null ? 'unsaid' : same ? 'same' : 'differs'
  switch (kindOf(schema)) {
    case 'text': {
      const [one, other] = [bare(value), bare(filed)]
      if (one !== '' && one === other) return 'same'
      // one figure off is another number, whatever it is said to amount to
      if (isCode(filed)) return one === '' ? 'unsaid' : 'differs'
      return answer.agrees === 'yes' ? 'same' : answer.agrees === 'no' ? 'differs' : 'unsaid'
    }
    case 'integer':
    case 'decimal': {
      const amount = amountOf(answer)
      return sure(amount && sameNumber(amount.total, filed))
    }
    case 'date':
      return sure(sameDay(String(value), String(filed)))
    case 'boolean': {
      const truth = truthOf(value)
      return sure(truth === null ? null : truth === filed)
    }
    case 'choice': {
      const option = optionOf(schema, value)
      return sure(option === null ? null : option === filed)
    }
  }
}

/** a value as the reviewer's own form takes it; null for one it would not take */
const proposed = (schema: AtomicSchema, answer: FieldAnswer): string | number | boolean | null => {
  const made = ((): string | number | boolean | null => {
    switch (kindOf(schema)) {
      case 'text':
        return String(answer.value).trim()
      case 'integer':
        return amountOf(answer)?.total ?? null
      case 'decimal': {
        const amount = amountOf(answer)
        const scale = MAX_SCALE in schema ? schema[MAX_SCALE] : 0
        return amount && canonicalDecimal(String(Number(amount.total.toFixed(scale))))
      }
      case 'date':
        return isDateString(String(answer.value)) ? String(answer.value) : null
      case 'boolean':
        return truthOf(answer.value)
      case 'choice':
        return optionOf(schema, answer.value)
    }
  })()
  return made !== null && validateValue(normalizeAtomicSchema(schema), made).length === 0
    ? made
    : null
}

const nothing = (value: unknown) =>
  value === null || value === undefined || String(value).trim() === ''

/** as much of what was read as fits beside a field */
const FOUND_MOST = 120

/** the words a value stands in, or the value where they were not copied */
const foundIn = ({ read, value }: FieldAnswer, schema: AtomicSchema): string => {
  const words = kindOf(schema) === 'choice' || nothing(read) ? value : read
  return String(words ?? '')
    .trim()
    .slice(0, FOUND_MOST)
}

export const comparedTo = (
  { schema, field, determination }: Asked,
  answer: FieldAnswer | undefined,
  { sheets, range, rules }: Held,
): { readonly field: FieldFound | null; readonly value: ValueFound | null } => {
  const mark = (rest: Partial<FieldFound> = {}): FieldFound | null =>
    field === null || nothing(field.value)
      ? null
      : { field: field.key, says: 'unsaid', found: null, note: null, at: [], ...rest }
  const amount = amountOf(answer)
  if (!answer || (nothing(answer.value) && !(isNumber(schema) && amount))) {
    return { field: mark(), value: null }
  }

  const words = allWords(sheets)
  const read = answer.read ?? ''
  const there = standsIn(words, read)
  const at = there
    ? spotsOf(sheets, answer.lines ?? [], read, [String(answer.value ?? ''), read])
    : []
  const found = foundIn(answer, schema)
  // a value may follow from a rule, and then the rule is what was read
  if (!there && !rules.some(({ text }) => text !== '' && standsIn(text, read))) {
    return { field: mark({ found, note: { _tag: 'unverified' }, at }), value: null }
  }
  const sum: Note | null =
    isNumber(schema) && amount && amount.parts.length > 1
      ? { _tag: 'sum', parts: amount.parts.map(String), total: String(amount.total) }
      : null

  const says = field === null ? 'unsaid' : verdictOf(schema, field.value, answer)
  const doubt: Note | null =
    says !== 'differs' || field === null
      ? null
      : !readable(sheets)
        ? { _tag: 'hardToRead' }
        : kindOf(schema) === 'text' && isThere(words, field.value)
          ? { _tag: 'alsoThere' }
          : null
  const late =
    IN_MATERIAL_RANGE in schema &&
    schema[IN_MATERIAL_RANGE] === true &&
    outside(String(answer.value), range)
  const value = determination && proposed(determination.schema, answer)
  return {
    field: mark({
      says: doubt ? 'unsaid' : says,
      // what reads the same needs no second telling
      found: says === 'same' && bare(found) === bare(shown(schema, field?.value)) ? null : found,
      note: doubt ?? (late ? { _tag: 'outOfRange', start: range.start, end: range.end } : sum),
      at,
    }),
    value:
      determination === null || value === null
        ? null
        : {
            determinationId: determination.id,
            value,
            note: sum,
            by: workedOutBy(rules, answer.rules ?? []),
            at,
          },
  }
}

/** the things a question is judged by, by the names an answer gives them */
const workedOutBy = (rules: readonly NamedRule[], names: readonly string[]): ValueFound['by'] =>
  names.flatMap((name): ValueFound['by'] => {
    const rule = rules.find((one) => one.name === name.trim())
    if (rule === undefined) return []
    return [
      rule.basis === null
        ? { id: 'rule', kind: 'rule' }
        : { id: rule.basis.id, kind: rule.basis.kind },
    ]
  })
