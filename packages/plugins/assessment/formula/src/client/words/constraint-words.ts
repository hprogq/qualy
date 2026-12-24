import {
  DATE_MAXIMUM,
  DATE_MINIMUM,
  DECIMAL_MAXIMUM,
  DECIMAL_MINIMUM,
  IN_MATERIAL_RANGE,
  MAX_SCALE,
  choiceLabel,
  kindOf,
  type AtomicSchema,
  type ChoiceSchema,
  type DateSchema,
  type DecimalSchema,
  type IntegerSchema,
  type TextSchema,
} from '@qualy/value-schema'

import { kindWords } from './kind-words.ts'
import * as m from '#messages'

// What a parameter will accept, in words.
//
// The same sentences serve the table of parameters and the note beside a field
// in the try-run form, so an author reads one wording of the same fact wherever
// they meet it.

/** the wide space these statements stand apart by, as zh typography sets them */
const GAP = '　'

const bounds = (min: string | undefined, max: string | undefined) => {
  if (min !== undefined && max !== undefined) return [m.constraint_range({ min, max })]
  if (min !== undefined) return [m.constraint_atLeast({ min })]
  if (max !== undefined) return [m.constraint_atMost({ max })]
  return []
}

/** an integer always has bounds; the outermost there are say nothing */
const stated = (bound: number): string | undefined =>
  Math.abs(bound) === Number.MAX_SAFE_INTEGER ? undefined : String(bound)

/** what a schema allows, as short separate statements */
export const constraintRules = (
  schema: AtomicSchema,
  locale: string,
  /**
   * Name a pattern instead of printing it.
   *
   * A pattern is the one rule that cannot be read at a glance:
   * `^[A-Z]{2}-[0-9]{4}$` beside a field is forty characters of punctuation
   * that answers "what goes in here" with another question. Beside the box
   * it is named; in the table of parameters it is printed in full.
   */
  brief = false,
): readonly string[] => {
  switch (kindOf(schema)) {
    case 'integer': {
      const { minimum, maximum } = schema as IntegerSchema
      return bounds(stated(minimum), stated(maximum))
    }
    case 'decimal': {
      const decimal = schema as DecimalSchema
      return [
        ...bounds(decimal[DECIMAL_MINIMUM], decimal[DECIMAL_MAXIMUM]),
        m.constraint_scale({ scale: decimal[MAX_SCALE] }),
      ]
    }
    case 'choice': {
      const choice = schema as ChoiceSchema
      return choice.enum.map((value) => choiceLabel(choice, value, locale))
    }
    case 'boolean':
      // its kind says it all
      return []
    case 'text': {
      const text = schema as TextSchema
      const length =
        text.minLength !== undefined && text.maxLength !== undefined
          ? [
              // one length is said as one, not as a range from it to itself
              text.minLength === text.maxLength
                ? m.constraint_lengthExact({ count: text.maxLength })
                : m.constraint_length({ min: text.minLength, max: text.maxLength }),
            ]
          : text.maxLength !== undefined
            ? [m.constraint_maxLength({ max: text.maxLength })]
            : []
      return [
        ...length,
        ...(text.pattern === undefined
          ? []
          : [brief ? m.constraint_patterned() : m.constraint_pattern({ pattern: text.pattern })]),
      ]
    }
    case 'date': {
      const date = schema as DateSchema
      const [min, max] = [date[DATE_MINIMUM], date[DATE_MAXIMUM]]
      return [
        ...(min !== undefined && max !== undefined
          ? [m.constraint_range({ min, max })]
          : min !== undefined
            ? [m.constraint_from({ min })]
            : max !== undefined
              ? [m.constraint_until({ max })]
              : []),
        ...(date[IN_MATERIAL_RANGE] === true ? [m.constraint_inMaterialRange()] : []),
      ]
    }
  }
}

/**
 * A field's kind and its rules as one line, for the note beside it. An answer
 * that is picked needs none: all there is to pick is in its control.
 */
export const constraintNote = (schema: AtomicSchema, locale: string): string | undefined => {
  const kind = kindOf(schema)
  return kind === 'choice' || kind === 'boolean'
    ? undefined
    : [kindWords(kind), ...constraintRules(schema, locale, true)].join(GAP)
}
