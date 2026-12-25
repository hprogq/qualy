import { Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import { MAX_RESPONSE_DAYS } from '../review/terms.ts'

// Shapes more than one part of the contract speaks in.

// The assessment endpoints, as definitions only: batches, the phase plan and
// its advancement, the derived timeline, and the tenant's phase templates.
// Paths are frozen (tools/tests/support/frozen-routes.ts) and follow the api
// discipline: product-domain first segment, nouns, no action segments, state
// as an idempotent subresource PUT.

/** an instant on the wire; the service parses it and refuses the unreadable */
export const isoInstant = Schema.String.check(Schema.isMaxLength(64))
/**
 * A calendar date, as the half-open material range states its bounds.
 *
 * The shape is not enough: `2026-02-31` matches it and is not a day. Left to
 * the pattern alone it travelled all the way to postgres, which refused it as
 * a database fault - a 500 for what is plainly a bad request. Checked by
 * round trip, because that is what "this date exists" means - in PostgreSQL's
 * calendar too, which has no year 0: `0000-01-01` survives the round trip in
 * JavaScript and fails the `::date` cast.
 */
const isRealDate = (value: string) => {
  const at = new Date(`${value}T00:00:00Z`)
  return (
    !Number.isNaN(at.getTime()) &&
    at.toISOString().slice(0, 10) === value &&
    at.getUTCFullYear() >= 1
  )
}

export const isoDate = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/),
  Schema.makeFilter((value: string) => isRealDate(value) || 'must be a real calendar date'),
)

export const materialRange = Schema.Struct({ start: isoDate, end: isoDate })

/**
 * The labels a reviewer picks a reason from, one list per act. Configured on
 * the batch; the chosen label is copied onto the review event, so these
 * lists are offer, not history.
 */
export const actionAvailability = Schema.Struct({
  state: Schema.Literals(['available', 'blocked', 'hidden']),
  reason: Schema.NullOr(Schema.String),
})

/** what a review step is called: the administrator's name for it, or who holds it where */
export const stepName = Schema.Struct({
  label: Schema.NullOr(Schema.String),
  nodeName: Schema.NullOr(Schema.String),
  roleNames: Schema.Array(Schema.String),
})

/**
 * What a claim is called in a list (§32.74): the answers that tell it from
 * its neighbours, words first, each figure with the name of its field.
 * Empty where the claim says nothing by which to name it yet.
 */
export const claimName = Schema.Array(
  Schema.Struct({ label: Schema.NullOr(Schema.String), value: Schema.String }),
)

/**
 * A list of ids, with the most one request may name.
 *
 * Every list built this way is walked rather than only stored: a position
 * read, an authorization question or a row written per element, most of it
 * inside one transaction. The request body's own ceiling is 2 MiB, which is
 * some fifty thousand ids - so without a bound the largest question anybody
 * may ask is decided by how long a uuid is. What a caller may send has to be
 * something the server can finish.
 */
export const idsUpTo = (most: number) => Schema.Array(uuidInput).check(Schema.isMaxLength(most))

/** the people somebody chose: whole units, less a few, and people one by one */
export const chosenPeople = Schema.Struct({
  units: Schema.optional(
    Schema.Array(Schema.Struct({ unitId: uuidInput, whole: Schema.Boolean })).check(
      Schema.isMaxLength(2000),
    ),
  ),
  except: Schema.optional(idsUpTo(5000)),
  people: Schema.optional(idsUpTo(5000)),
})

/** a number of whole days somebody may be given */
const responseDays = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 1, maximum: MAX_RESPONSE_DAYS }),
)

/** how long a round lets somebody be given, and what a form starts on (§32.120) */
export const responseTerms = Schema.Struct({
  min: responseDays,
  max: responseDays,
  preset: responseDays,
})

/** how long whoever asks gives: whole days, or as long as the round goes on reviewing */
export const responseWithin = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('days'), days: responseDays }),
  Schema.Struct({ kind: Schema.Literal('review-end') }),
])

/**
 * A repeated query parameter, which is a list only when it repeats.
 *
 * `?a=1&a=2` arrives as an array and `?a=1` as a string - that is what
 * UrlParams.toRecord builds (repos/effect/packages/effect/src/http/
 * UrlParams.ts). A schema asking for an array therefore refused every request
 * that named exactly one thing, which is most of them.
 */
export const idList = Schema.Union([Schema.Array(uuidInput), uuidInput])

/** a repeated query parameter, with the most one request may name */
export const idListUpTo = (most: number) => Schema.Union([idsUpTo(most), uuidInput])

export const lineageStep = Schema.Struct({ nodeId: Schema.String, nodeTypeId: Schema.String })

/**
 * A signed amount as text; scoring never sees a JSON float.
 *
 * The integer part is bounded to what the numeric(12,4) column holds, so an
 * absurd magnitude is a 400 here rather than a database fault downstream.
 */
export const decimalAmount = Schema.String.check(Schema.isPattern(/^-?\d{1,8}(?:\.\d{1,4})?$/))

/** validated jsonb, carried opaquely: the driver is the schema's owner */
export const configJson = Schema.Unknown

export const personRef = Schema.Struct({ id: Schema.String, name: Schema.String })

/** the query one import runs: units to look under, and which kinds of people */
export const importSelection = Schema.Struct({
  // each unit is asked about on its own before anything is read
  orgNodeIds: idsUpTo(200),
  userTypeIds: idsUpTo(50),
})

/** one of them or several: a repeated query parameter is a list either way */
export const listed = (value: string | readonly string[] | undefined): string[] =>
  value === undefined ? [] : typeof value === 'string' ? [value] : [...value]
