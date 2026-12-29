import { Clock, Context, Effect, Layer } from 'effect'
import { Audit } from '@qualy/audit-contract/effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import {
  adviceChanged,
  AssessmentConfigurationAccess,
  AssessmentRoundHistory,
  type RoundBeside,
  type RoundNamed,
} from '@qualy/plugin-assessment/plugin'
import type { BatchNotFound } from '@qualy/plugin-assessment/errors'
import { transaction, withDatabase, type Orm } from '@qualy/plugin-database/server'
import { answersOf, covers } from '@qualy/plugin-agreements/server'
import { LlmFeatures } from '@qualy/plugin-llm/server'
import { enqueue } from '@qualy/plugin-tasks/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { CHECK } from '../ability.ts'
import { CheckPolicyChanged } from '../actions.ts'
import { CheckTooLate } from '../errors.ts'
import { looksIn, policyOf, setAside, writePolicy } from './db.ts'
import { REFRESH } from './refreshing.ts'
import { filingFrom, mayBegin, openFor } from './standing.ts'

// Whether a round has it, and which other rounds have to do with it, which
// is for whoever runs the round to say: one may take the same material as
// another did and count it by itself, and then neither knows of the other.
// Whether somebody's claims are read is theirs to say, for all of their
// rounds at once (../agreement.ts), and nobody else's to see: here it is a
// number.

/** what whoever runs a round says of it */
export interface PolicyWanted {
  readonly enabled: boolean
  /** the other rounds a claim is held against besides its own; null for none of that at all */
  readonly repeats: { readonly batchIds: readonly string[] } | null
}

export interface PolicyView {
  readonly enabled: boolean
  readonly repeats: { readonly rounds: readonly RoundNamed[]; readonly open: boolean } | null
  readonly open: boolean
  readonly mayEnable: boolean
  readonly filingFrom: Date | null
  /** claims are being handed in, or have been */
  readonly filing: boolean
  /** how many people of the round agreed to it as it is now, and how many did not */
  readonly agreed: number
  readonly declined: number
  /** claims held against their material, and those that could not be */
  readonly checked: number
  readonly failed: number
  /** what people are told before they say anything to it */
  readonly terms: readonly { readonly key: string; readonly label: string }[]
}

export class CheckDecisions extends Context.Service<
  CheckDecisions,
  {
    readonly policy: (
      as: Principal,
      batchId: string,
      locale: SupportedLocale,
    ) => Effect.Effect<PolicyView, BatchNotFound | AccessDenied>
    readonly decide: (
      as: Principal,
      batchId: string,
      wanted: PolicyWanted,
      locale: SupportedLocale,
    ) => Effect.Effect<PolicyView, BatchNotFound | AccessDenied | CheckTooLate>
    /** the other rounds people of this one are in, for saying which have to do with it */
    readonly rounds: (
      as: Principal,
      batchId: string,
      filter: { readonly search: string; readonly page: number; readonly limit: number },
    ) => Effect.Effect<
      { readonly items: readonly RoundBeside[]; readonly total: number },
      BatchNotFound | AccessDenied
    >
  }
>()('@qualy/plugin-assessment-check/Decisions') {}

const make = Effect.gen(function* () {
  const provided = yield* withDatabase
  const features = yield* LlmFeatures
  const access = yield* AssessmentConfigurationAccess
  const history = yield* AssessmentRoundHistory
  const audit = yield* Audit
  const withDb = <A, E>(effect: Effect.Effect<A, E, Orm | LlmFeatures>) =>
    provided(Effect.provideService(effect, LlmFeatures, features)).pipe(
      Effect.catchIf(
        (error): error is E & { _tag: 'QueryFailed' } =>
          (error as { _tag?: string } | null)?._tag === 'QueryFailed',
        (error) => Effect.die(error),
      ),
    ) as Effect.Effect<A, Exclude<E, { _tag: 'QueryFailed' }>>

  const policyView = Effect.fnUntraced(function* (
    tenantId: string,
    batchId: string,
    locale: SupportedLocale,
  ) {
    const policy = yield* policyOf(tenantId, batchId)
    const { stages } = yield* history.round(tenantId, batchId)
    const open = yield* openFor(tenantId)
    const from = filingFrom(stages)
    const terms = yield* features.confirmedIn(tenantId, CHECK)
    const needed = features.needed(CHECK)
    const people = [
      ...(yield* answersOf(tenantId, CHECK, yield* history.people(tenantId, batchId))).values(),
    ]
    const agreed = people.filter((one) => covers(one.agreed, needed)).length
    // whoever was not shown what it is now has not said no to it
    const declined = people.filter(
      (one) => !covers(one.agreed, needed) && covers(one.shown, terms),
    ).length
    const looks = yield* looksIn(tenantId, batchId)
    return {
      enabled: policy?.enabled ?? false,
      repeats: policy?.repeats
        ? {
            rounds: yield* access.roundNames(tenantId, policy.repeats),
            open: yield* openFor(tenantId, 'repeats'),
          }
        : null,
      open,
      mayEnable: open && (yield* mayBegin(tenantId, batchId, stages)),
      filingFrom: from === null ? null : new Date(from),
      filing: from !== null && from <= (yield* Clock.currentTimeMillis),
      agreed,
      declined,
      checked: looks.get('ready') ?? 0,
      failed: looks.get('failed') ?? 0,
      // what people are told of is what the institution confirmed, once it has
      terms: features
        .explained(CHECK, locale)
        .filter(({ key }) => terms.length === 0 || terms.includes(key)),
    } satisfies PolicyView
  })

  return CheckDecisions.of({
    policy: Effect.fn('CheckDecisions.policy')((as, batchId, locale) =>
      withDb(
        Effect.gen(function* () {
          yield* access.requireManage(as.tenantId, batchId, as)
          return yield* policyView(as.tenantId, batchId, locale)
        }),
      ),
    ),

    rounds: Effect.fn('CheckDecisions.rounds')((as, batchId, filter) =>
      withDb(
        Effect.gen(function* () {
          yield* access.requireManage(as.tenantId, batchId, as)
          return yield* access.roundsBeside(as.tenantId, batchId, as, filter)
        }),
      ),
    ),

    decide: Effect.fn('CheckDecisions.decide')((as, batchId, wanted, locale) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { tenantId } = as
            yield* access.holdManaged(tenantId, batchId, as)
            const before = yield* policyView(tenantId, batchId, locale)
            const { enabled } = wanted
            if (enabled && !before.enabled && !before.mayEnable) return yield* new CheckTooLate()
            // a round they may not see is none they can name, unless it stood there before
            const stood = before.repeats?.rounds.map(({ id }) => id) ?? []
            const named = new Set(wanted.repeats?.batchIds)
            named.delete(batchId)
            const seen = yield* access.roundsSeen(tenantId, [...named], as)
            const repeats =
              wanted.repeats === null
                ? null
                : [...named].filter((id) => seen.includes(id) || stood.includes(id))
            const asBefore =
              (repeats === null) === (before.repeats === null) &&
              (repeats ?? []).toSorted().join() === stood.toSorted().join()
            if (before.enabled === enabled && asBefore) return before
            const changedAt = new Date(yield* Clock.currentTimeMillis)
            yield* writePolicy({
              tenantId,
              batchId,
              enabled,
              repeats,
              changedAt,
              changedBy: as.userId,
            })
            if (!enabled) {
              // what was found is shown no more
              if ((yield* setAside({ tenantId, batchId }, changedAt)).length > 0) {
                yield* adviceChanged(tenantId, batchId)
              }
            } else if (!asBefore) {
              // the claims still waiting are held against what they are to be held against now
              yield* enqueue({ tenantId, kind: REFRESH, subject: batchId, priority: 'spare' })
            }
            const after = yield* policyView(tenantId, batchId, locale)
            yield* audit.record(CheckPolicyChanged, {
              tenantId,
              actor: { kind: 'user', userId: as.userId },
              target: { id: batchId, label: (yield* history.round(tenantId, batchId)).name },
              details: { enabled, repeats: after.repeats?.rounds.map(({ name }) => name) ?? null },
            })
            return after
          }),
        ),
      ),
    ),
  })
})

export const decisionsLayer: Layer.Layer<
  CheckDecisions,
  never,
  Orm | LlmFeatures | AssessmentConfigurationAccess | AssessmentRoundHistory | Audit
> = Layer.effect(CheckDecisions, make)
