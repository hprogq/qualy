import { isDeepStrictEqual } from 'node:util'
import {
  DECIMAL_MAXIMUM,
  DECIMAL_MINIMUM,
  assignmentPlan,
  canonicalDecimal,
  kindOf,
  normalizeAtomicSchema,
  semanticBodyOfAtomic,
  validateAtomicProfile,
  type AtomicSchema,
  type DecimalSchema,
  type IntegerSchema,
} from '@qualy/value-schema'

// How far a number may go on one question: what the arithmetic takes, and
// the narrower limits a rule sets inside that, such as "1 to 3 points" for
// an amount somebody settles.

export interface Limits {
  readonly least: string | null
  readonly most: string | null
}

const spelled = (bound: string | undefined): string | null =>
  bound === undefined ? null : (canonicalDecimal(bound) ?? bound)

export const limitsOf = (schema: AtomicSchema): Limits => {
  const kind = kindOf(schema)
  if (kind === 'integer') {
    const { minimum, maximum } = schema as IntegerSchema
    return {
      least: minimum > Number.MIN_SAFE_INTEGER ? String(minimum) : null,
      most: maximum < Number.MAX_SAFE_INTEGER ? String(maximum) : null,
    }
  }
  if (kind !== 'decimal') return { least: null, most: null }
  const bounds = schema as DecimalSchema
  return { least: spelled(bounds[DECIMAL_MINIMUM]), most: spelled(bounds[DECIMAL_MAXIMUM]) }
}

/** the limits of a narrowing that are not those of what it narrows */
export const ownLimits = (narrowing: AtomicSchema | null, input: AtomicSchema): Limits => {
  if (narrowing === null) return { least: null, most: null }
  const [has, takes] = [limitsOf(narrowing), limitsOf(input)]
  return {
    least: has.least === takes.least ? null : has.least,
    most: has.most === takes.most ? null : has.most,
  }
}

/**
 * An input kept within these limits, over what was narrowed about it before.
 * Null is all that it takes; undefined is what cannot be had: a limit on
 * something that is no number, or one past what the arithmetic takes.
 */
export const keptWithin = (
  input: AtomicSchema,
  before: AtomicSchema | null,
  { least, most }: { readonly least?: number | undefined; readonly most?: number | undefined },
): AtomicSchema | null | undefined => {
  if (least === undefined && most === undefined) return before
  const kind = kindOf(input)
  if (kind !== 'integer' && kind !== 'decimal') return undefined
  const [low, high] =
    kind === 'integer' ? ['minimum', 'maximum'] : [DECIMAL_MINIMUM, DECIMAL_MAXIMUM]
  const as = (limit: number) => (kind === 'integer' ? limit : canonicalDecimal(String(limit)))
  const body = semanticBodyOfAtomic(input)
  const kept = {
    ...(before ?? body),
    ...(least === undefined ? {} : { [low]: as(least) }),
    ...(most === undefined ? {} : { [high]: as(most) }),
  } as AtomicSchema
  if (validateAtomicProfile(kept).length) return undefined
  const [narrow, whole] = [normalizeAtomicSchema(kept), normalizeAtomicSchema(input)]
  if (assignmentPlan(narrow, whole).kind !== 'direct') return undefined
  return isDeepStrictEqual(kept, body) ? null : kept
}
