/**
 * Where a submitted scoring configuration becomes its stored form.
 *
 * What a browser drafts and what a revision stores differ in one thing: a
 * draft names its recognitions by handles of its own, because a new one has
 * no identity until this module mints it, and a stored configuration is
 * keyed by those identities and nothing else. Everything downstream of a
 * save - change detection, the reason gate, compilation, impact, the
 * appended revision - consumes the stored form, so a client re-spelling its
 * handles is not a change and a stored configuration re-submitted verbatim
 * is a no-op.
 *
 * Identity is strict: an id must be one this question's current stored
 * configuration already declares - inventing one, borrowing a deleted one,
 * or sharing one between two recognitions is refused, and a recognition
 * removed and re-added is a NEW identity, never a revival.
 */

import { Effect, Schema } from 'effect'
import { PROFILE_LIMITS, validateAtomicProfile, type AtomicSchema } from '@qualy/value-schema'
import { patternIssues, patternWeightIssues } from '@qualy/value-schema/regex'
import {
  SCORING_CONFIGURATION_VERSION,
  decodeConfiguration,
  decodeStrict,
  driverShape,
  versionOf,
  type ScoringConfiguration,
} from './configuration.ts'

export interface AuthoringIssue {
  readonly path: string
  readonly reason: string
}

/** a draft: its recognitions are a list, so a handle or an id used twice is
 *  detectable and every refusal can point at an index */
export interface ScoringConfigurationDraft {
  readonly version: typeof SCORING_CONFIGURATION_VERSION
  readonly calculator: { readonly ref: string; readonly config: unknown }
  readonly aggregator: { readonly ref: string; readonly config: unknown }
  readonly recognitions: readonly {
    readonly handle: string
    readonly id?: string
    readonly label: string
    readonly refinement: AtomicSchema | null
    readonly defaultFromFieldId: string | null
  }[]
  readonly bindings: Readonly<
    Record<
      string,
      | { readonly kind: 'constant'; readonly value: unknown }
      | { readonly kind: 'recognition'; readonly handle: string }
    >
  >
}

const UUIDV7_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

const draftShape = Schema.Struct({
  version: Schema.Literal(SCORING_CONFIGURATION_VERSION),
  calculator: driverShape,
  aggregator: driverShape,
  recognitions: Schema.Array(
    Schema.Struct({
      handle: Schema.String,
      id: Schema.optional(Schema.String),
      label: Schema.String,
      refinement: Schema.NullOr(Schema.Unknown),
      defaultFromFieldId: Schema.NullOr(Schema.String),
    }),
  ),
  bindings: Schema.Record(
    Schema.String,
    Schema.Union([
      Schema.Struct({ kind: Schema.Literal('constant'), value: Schema.Unknown }),
      Schema.Struct({ kind: Schema.Literal('recognition'), handle: Schema.String }),
    ]),
  ),
})

const own = <T>(record: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined

/** the only identities a submission may carry forward: what the question's
 *  current stored configuration recognizes; nothing for a question that has
 *  none, or one stored in a language this build does not speak */
const currentIds = (current: unknown): ReadonlySet<string> => {
  if (versionOf(current) !== SCORING_CONFIGURATION_VERSION) return new Set()
  const { recognitions } = current as { recognitions?: unknown }
  return new Set(
    typeof recognitions === 'object' && recognitions !== null ? Object.keys(recognitions) : [],
  )
}

/** early, index-addressed structural issues for one refinement; the
 *  compiler re-proves the merged schema later and stays the single source */
const refinementIssues = (path: string, refinement: unknown): readonly AuthoringIssue[] => {
  if (refinement === null) return []
  if (validateAtomicProfile(refinement).length > 0) {
    return [{ path, reason: 'refinement-not-in-profile' }]
  }
  if (patternIssues(refinement).length > 0) {
    return [{ path, reason: 'refinement-pattern-outside-dialect' }]
  }
  return []
}

/**
 * The refinements of one configuration, together, held to what a contract's
 * patterns may weigh: every one of them is compiled wherever a determination
 * is judged.
 */
const refinementWeightIssues = (
  refinements: readonly { readonly path: string; readonly refinement: unknown }[],
): readonly AuthoringIssue[] => {
  const heavy = patternWeightIssues({
    properties: Object.fromEntries(
      refinements.map((one, index) => [String(index), one.refinement ?? {}]),
    ),
  })[0]
  const at = heavy === undefined ? null : /^properties\.(\d+)\./.exec(heavy.path)
  return at === null
    ? []
    : [{ path: refinements[Number(at[1])]!.path, reason: 'refinement-pattern-too-complex' }]
}

const sortedRecord = <T>(entries: readonly (readonly [string, T])[]): Record<string, T> =>
  Object.fromEntries([...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))

/**
 * Normalize one submitted scoring configuration against the question's
 * current stored one. A draft becomes the stored form, minting identities
 * for its new recognitions in the order they are listed; the stored form
 * submitted verbatim normalizes to itself.
 */
export const normalizeScoringAuthoring = <E, R>(input: {
  readonly current: unknown
  readonly submitted: unknown
  readonly mint: (count: number) => Effect.Effect<readonly string[], E, R>
}): Effect.Effect<
  { readonly config: ScoringConfiguration } | { readonly issues: readonly AuthoringIssue[] },
  E,
  R
> =>
  Effect.gen(function* () {
    const { submitted } = input
    if (submitted === null || typeof submitted !== 'object' || Array.isArray(submitted)) {
      return { issues: [{ path: 'scoringConfig', reason: 'scoring-config-shape' }] }
    }
    if (versionOf(submitted) !== SCORING_CONFIGURATION_VERSION) {
      return {
        issues: [{ path: 'scoringConfig.version', reason: 'authoring-version-unsupported' }],
      }
    }
    return Array.isArray((submitted as { recognitions?: unknown }).recognitions)
      ? yield* normalizeDraft(submitted, input.current, input.mint)
      : yield* normalizeStored(submitted, input.current)
  })

const normalizeDraft = <E, R>(
  submitted: object,
  current: unknown,
  mint: (count: number) => Effect.Effect<readonly string[], E, R>,
) =>
  Effect.gen(function* () {
    const decoded = yield* decodeStrict(
      draftShape as unknown as Schema.Codec<ScoringConfigurationDraft>,
      submitted,
    )
    if (decoded._tag === 'None') {
      return { issues: [{ path: 'scoringConfig', reason: 'scoring-config-shape' }] as const }
    }
    const draft = decoded.value
    const issues: AuthoringIssue[] = []
    // the ceiling comes BEFORE any minting: a hostile draft must not buy
    // thousands of identities on its way to being refused
    if (draft.recognitions.length > PROFILE_LIMITS.inputParameters) {
      issues.push({ path: 'scoringConfig.recognitions', reason: 'too-many-recognitions' })
      return { issues }
    }
    const known = currentIds(current)
    const handles = new Set<string>()
    const carried = new Set<string>()
    draft.recognitions.forEach((one, index) => {
      const at = `scoringConfig.recognitions[${index}]`
      if (handles.has(one.handle)) {
        issues.push({ path: `${at}.handle`, reason: 'recognition-handle-reused' })
      }
      handles.add(one.handle)
      if (one.id !== undefined) {
        if (!UUIDV7_SHAPE.test(one.id)) {
          issues.push({ path: `${at}.id`, reason: 'recognition-id-invalid' })
        } else if (!known.has(one.id)) {
          // inventing an identity, or reviving a deleted one: both refused -
          // a re-added recognition is a new fact and gets a new identity
          issues.push({ path: `${at}.id`, reason: 'recognition-id-unknown' })
        } else if (carried.has(one.id)) {
          issues.push({ path: `${at}.id`, reason: 'recognition-id-reused' })
        }
        carried.add(one.id)
      }
      issues.push(...refinementIssues(`${at}.refinement`, one.refinement))
    })
    if (issues.length === 0) {
      issues.push(
        ...refinementWeightIssues(
          draft.recognitions.map((one, index) => ({
            path: `scoringConfig.recognitions[${index}].refinement`,
            refinement: one.refinement,
          })),
        ),
      )
    }
    for (const [parameter, binding] of Object.entries(draft.bindings)) {
      if (binding.kind === 'recognition' && !handles.has(binding.handle)) {
        issues.push({ path: `scoringConfig.bindings.${parameter}`, reason: 'recognition-unknown' })
      }
    }
    if (issues.length > 0) return { issues }

    const unminted = draft.recognitions.filter((one) => one.id === undefined)
    const minted = unminted.length === 0 ? [] : yield* mint(unminted.length)
    let next = 0
    const idByHandle = new Map<string, string>()
    for (const one of draft.recognitions) {
      idByHandle.set(one.handle, one.id ?? minted[next++]!)
    }
    const config: ScoringConfiguration = {
      version: SCORING_CONFIGURATION_VERSION,
      calculator: { ref: draft.calculator.ref, config: draft.calculator.config },
      aggregator: { ref: draft.aggregator.ref, config: draft.aggregator.config },
      recognitions: sortedRecord(
        draft.recognitions.map(
          (one) =>
            [
              idByHandle.get(one.handle)!,
              {
                label: one.label,
                refinement: one.refinement,
                defaultFromFieldId: one.defaultFromFieldId,
              },
            ] as const,
        ),
      ),
      bindings: sortedRecord(
        Object.entries(draft.bindings).map(
          ([parameter, binding]) =>
            [
              parameter,
              binding.kind === 'constant'
                ? binding
                : { kind: 'recognition' as const, recognitionId: idByHandle.get(binding.handle)! },
            ] as const,
        ),
      ),
    }
    return { config }
  })

const normalizeStored = (submitted: object, current: unknown) =>
  Effect.gen(function* () {
    const decoded = yield* decodeConfiguration(submitted)
    if (decoded._tag === 'None') {
      return { issues: [{ path: 'scoringConfig', reason: 'scoring-config-shape' }] as const }
    }
    const stored = decoded.value
    const issues: AuthoringIssue[] = []
    const ids = Object.keys(stored.recognitions)
    if (ids.length > PROFILE_LIMITS.inputParameters) {
      issues.push({ path: 'scoringConfig.recognitions', reason: 'too-many-recognitions' })
      return { issues }
    }
    const known = currentIds(current)
    for (const id of ids) {
      const at = `scoringConfig.recognitions.${id}`
      if (!UUIDV7_SHAPE.test(id)) {
        issues.push({ path: at, reason: 'recognition-id-invalid' })
      } else if (!known.has(id)) {
        issues.push({ path: at, reason: 'recognition-id-unknown' })
      }
      issues.push(...refinementIssues(`${at}.refinement`, own(stored.recognitions, id)!.refinement))
    }
    if (issues.length === 0) {
      issues.push(
        ...refinementWeightIssues(
          ids.map((id) => ({
            path: `scoringConfig.recognitions.${id}.refinement`,
            refinement: own(stored.recognitions, id)!.refinement,
          })),
        ),
      )
    }
    for (const [parameter, binding] of Object.entries(stored.bindings)) {
      if (
        binding.kind === 'recognition' &&
        !Object.hasOwn(stored.recognitions, binding.recognitionId)
      ) {
        issues.push({ path: `scoringConfig.bindings.${parameter}`, reason: 'recognition-unknown' })
      }
    }
    if (issues.length > 0) return { issues }
    const config: ScoringConfiguration = {
      version: SCORING_CONFIGURATION_VERSION,
      calculator: { ref: stored.calculator.ref, config: stored.calculator.config },
      aggregator: { ref: stored.aggregator.ref, config: stored.aggregator.config },
      recognitions: sortedRecord(Object.entries(stored.recognitions)),
      bindings: sortedRecord(Object.entries(stored.bindings)),
    }
    return { config }
  })
