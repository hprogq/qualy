/**
 * The language a question's scoring is configured in, as a revision keeps it.
 *
 * Which arithmetic, which aggregation, what an administrator called each
 * recognized fact and how far it was narrowed, and what feeds each of the
 * arithmetic's parameters. A fixed amount is the same language with nothing
 * in it to recognize or to bind.
 *
 * The envelope is strict: an unknown key refuses instead of being stripped,
 * so a setting a newer build added stops an older one rather than being lost
 * by it. The calculator's and the aggregator's own configurations, and the
 * bodies of refinements, stay `unknown` here: those are their owners'
 * languages, proven where the plan is compiled.
 */

import { Effect, Schema } from 'effect'
import type { AtomicSchema } from '@qualy/value-schema'
import { FIXED_REF } from './refs.ts'

/** the configuration language this build writes and reads */
export const SCORING_CONFIGURATION_VERSION = 1

/** keyed by the identities the server minted for the recognized facts */
export interface ScoringConfiguration {
  readonly version: typeof SCORING_CONFIGURATION_VERSION
  readonly calculator: { readonly ref: string; readonly config: unknown }
  readonly aggregator: { readonly ref: string; readonly config: unknown }
  readonly recognitions: Readonly<
    Record<
      string,
      {
        readonly label: string
        /** what may be recognized, where it is less than the parameter admits */
        readonly refinement: AtomicSchema | null
        readonly defaultFromFieldId: string | null
      }
    >
  >
  readonly bindings: Readonly<
    Record<
      string,
      | { readonly kind: 'constant'; readonly value: unknown }
      | { readonly kind: 'recognition'; readonly recognitionId: string }
    >
  >
}

/** the arithmetic that gives every record the same amount */
export { FIXED_REF }

/** the folds the engine brings, whose settings are figures at most */
export type PlainAggregator = {
  readonly ref: string
  readonly config: Readonly<Record<string, string | number>>
}

/** a question every record of is worth the same: nothing to recognize, nothing to bind */
export const fixedScoring = (
  value: string,
  aggregator: PlainAggregator = { ref: 'sum@1', config: {} },
) =>
  ({
    version: SCORING_CONFIGURATION_VERSION,
    calculator: { ref: FIXED_REF, config: { value } },
    aggregator,
    recognitions: {},
    bindings: {},
  }) satisfies ScoringConfiguration

export const driverShape = Schema.Struct({ ref: Schema.String, config: Schema.Unknown })

const configurationShape = Schema.Struct({
  version: Schema.Literal(SCORING_CONFIGURATION_VERSION),
  calculator: driverShape,
  aggregator: driverShape,
  recognitions: Schema.Record(
    Schema.String,
    Schema.Struct({
      label: Schema.String,
      refinement: Schema.NullOr(Schema.Unknown),
      defaultFromFieldId: Schema.NullOr(Schema.String),
    }),
  ),
  bindings: Schema.Record(
    Schema.String,
    Schema.Union([
      Schema.Struct({ kind: Schema.Literal('constant'), value: Schema.Unknown }),
      Schema.Struct({ kind: Schema.Literal('recognition'), recognitionId: Schema.String }),
    ]),
  ),
})

/** refuses an unknown key instead of stripping it, which is not the library's default */
export const decodeStrict = <A>(schema: Schema.Codec<A>, value: unknown) =>
  Effect.option(Schema.decodeUnknownEffect(schema)(value, { onExcessProperty: 'error' }))

/** the version something stored or submitted says it is written in */
export const versionOf = (value: unknown): unknown =>
  value !== null && typeof value === 'object' && Object.hasOwn(value, 'version')
    ? (value as { version?: unknown }).version
    : undefined

/** a configuration in its stored form, or nothing */
export const decodeConfiguration = (value: unknown) =>
  decodeStrict(configurationShape as unknown as Schema.Codec<ScoringConfiguration>, value)
