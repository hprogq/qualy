import { Clock, Context, Effect, Layer } from 'effect'
import { Audit } from '@qualy/audit-contract/effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import {
  adviceChanged,
  AssessmentConfigurationAccess,
  AssessmentRoundHistory,
} from '@qualy/plugin-assessment/plugin'
import type { BatchNotFound } from '@qualy/plugin-assessment/errors'
import { transaction, withDatabase, type Orm } from '@qualy/plugin-database/server'
import { answersOf, covers } from '@qualy/plugin-agreements/server'
import { LlmFeatures } from '@qualy/plugin-llm/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { CHECK } from '../ability.ts'
import { CheckPolicyChanged } from '../actions.ts'
import { CheckTooLate } from '../errors.ts'
import { looksIn, policyOf, setAside, writePolicy } from './db.ts'
import { filingFrom, mayBegin, openFor } from './standing.ts'

// Whether a round has it, which is for whoever runs the round to say.
// Whether somebody's claims are read is theirs to say, for all of their
// rounds at once (../agreement.ts), and nobody else's to see: here it is a
// number.

export interface PolicyView {
  readonly enabled: boolean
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
      enabled: boolean,
      locale: SupportedLocale,
    ) => Effect.Effect<PolicyView, BatchNotFound | AccessDenied | CheckTooLate>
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
    const terms = features.conditionKeys(CHECK)
    const said = [
      ...(yield* answersOf(tenantId, CHECK, yield* history.people(tenantId, batchId))).values(),
    ].filter(({ conditions }) => covers(conditions, terms))
    const agreed = said.filter(({ answer }) => answer === 'agreed').length
    const looks = yield* looksIn(tenantId, batchId)
    return {
      enabled: policy?.enabled ?? false,
      open,
      mayEnable: open && (yield* mayBegin(tenantId, batchId, stages)),
      filingFrom: from === null ? null : new Date(from),
      filing: from !== null && from <= (yield* Clock.currentTimeMillis),
      agreed,
      declined: said.length - agreed,
      checked: looks.get('ready') ?? 0,
      failed: looks.get('failed') ?? 0,
      terms: features.explained(CHECK, locale),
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

    decide: Effect.fn('CheckDecisions.decide')((as, batchId, enabled, locale) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { tenantId } = as
            yield* access.holdManaged(tenantId, batchId, as)
            const before = yield* policyView(tenantId, batchId, locale)
            if (before.enabled === enabled) return before
            if (enabled && !before.mayEnable) return yield* new CheckTooLate()
            const changedAt = new Date(yield* Clock.currentTimeMillis)
            yield* writePolicy({ tenantId, batchId, enabled, changedAt, changedBy: as.userId })
            // what was found is shown no more
            if (!enabled && (yield* setAside({ tenantId, batchId }, changedAt)).length > 0) {
              yield* adviceChanged(tenantId, batchId)
            }
            yield* audit.record(CheckPolicyChanged, {
              tenantId,
              actor: { kind: 'user', userId: as.userId },
              target: { id: batchId, label: (yield* history.round(tenantId, batchId)).name },
              details: { enabled },
            })
            return yield* policyView(tenantId, batchId, locale)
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
