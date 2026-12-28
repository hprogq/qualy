import { createHash } from 'node:crypto'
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
import { LlmFeatures } from '@qualy/plugin-llm/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { CHECK } from '../ability.ts'
import { CheckPolicyChanged } from '../actions.ts'
import { CheckTermsChanged, CheckTooLate, CheckUnavailable } from '../errors.ts'
import {
  type Choice,
  choiceOf,
  choicesIn,
  looksIn,
  policyOf,
  setAside,
  writeChoice,
  writePolicy,
} from './db.ts'
import { covers, filingFrom, mayBegin, openFor } from './standing.ts'

// Who decides what of it: whoever runs a round, whether it is there; and
// each person in it, whether their own claims are read. Nobody decides the
// second for somebody else, and what somebody said is nobody else's to see.

export interface ChoiceView {
  readonly choice: Choice | null
  readonly madeAt: Date | null
  readonly holds: boolean
  readonly terms: readonly { readonly key: string; readonly label: string }[]
  readonly digest: string
}

export interface PolicyView {
  readonly enabled: boolean
  readonly open: boolean
  readonly mayEnable: boolean
  readonly filingFrom: Date | null
  /** claims are being handed in, or have been */
  readonly filing: boolean
  /** how many people of the round agreed to it by now, and how many did not */
  readonly agreed: number
  readonly declined: number
  /** claims held against their material, and those that could not be */
  readonly checked: number
  readonly failed: number
  /** what people are told before they say anything to it */
  readonly terms: ChoiceView['terms']
}

export class CheckDecisions extends Context.Service<
  CheckDecisions,
  {
    /** null where the round has no such thing for them */
    readonly choice: (
      as: Principal,
      batchId: string,
      locale: SupportedLocale,
    ) => Effect.Effect<ChoiceView | null>
    readonly choose: (
      as: Principal,
      batchId: string,
      what: { readonly choice: Choice; readonly digest?: string },
      locale: SupportedLocale,
    ) => Effect.Effect<ChoiceView, CheckUnavailable | CheckTermsChanged>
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

  const termsIn = (locale: SupportedLocale) => {
    const terms = features.explained(CHECK, locale)
    return {
      terms,
      digest: createHash('sha256').update(JSON.stringify(terms)).digest('hex'),
    }
  }

  /** somebody in a round that has it, in an institution that has it open */
  const requireSubject = Effect.fnUntraced(function* (as: Principal, batchId: string) {
    const participant = yield* history
      .participantOf(as.tenantId, batchId, as.userId)
      .pipe(Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', () => Effect.succeed(null)))
    if (participant === null) return yield* new CheckUnavailable()
    const policy = yield* policyOf(as.tenantId, batchId)
    if (!policy?.enabled || !(yield* openFor(as.tenantId))) return yield* new CheckUnavailable()
  })

  const choiceView = Effect.fnUntraced(function* (
    as: Principal,
    batchId: string,
    locale: SupportedLocale,
  ) {
    const last = yield* choiceOf(as.tenantId, batchId, as.userId)
    return {
      choice: last?.choice ?? null,
      madeAt: last?.madeAt ?? null,
      holds: last?.choice === 'agreed' && covers(last.terms, features.conditionKeys(CHECK)),
      ...termsIn(locale),
    } satisfies ChoiceView
  })

  const policyView = Effect.fnUntraced(function* (
    tenantId: string,
    batchId: string,
    locale: SupportedLocale,
  ) {
    const policy = yield* policyOf(tenantId, batchId)
    const { stages } = yield* history.round(tenantId, batchId)
    const open = yield* openFor(tenantId)
    const from = filingFrom(stages)
    const said = yield* choicesIn(tenantId, batchId)
    const looks = yield* looksIn(tenantId, batchId)
    return {
      enabled: policy?.enabled ?? false,
      open,
      mayEnable: open && (yield* mayBegin(tenantId, batchId, stages)),
      filingFrom: from === null ? null : new Date(from),
      filing: from !== null && from <= (yield* Clock.currentTimeMillis),
      agreed: said.get('agreed') ?? 0,
      declined: (said.get('declined') ?? 0) + (said.get('withdrawn') ?? 0),
      checked: looks.get('ready') ?? 0,
      failed: looks.get('failed') ?? 0,
      terms: termsIn(locale).terms,
    } satisfies PolicyView
  })

  /** what was found is shown no more: of one person's claims in a round, or of everybody's */
  const hide = Effect.fnUntraced(function* (
    of: { readonly tenantId: string; readonly batchId: string; readonly userId?: string },
    at: Date,
  ) {
    if ((yield* setAside(of, at)).length > 0) yield* adviceChanged(of.tenantId, of.batchId)
  })

  return CheckDecisions.of({
    choice: Effect.fn('CheckDecisions.choice')((as, batchId, locale) =>
      withDb(
        requireSubject(as, batchId).pipe(
          Effect.andThen(choiceView(as, batchId, locale)),
          Effect.catchTag('ASSESSMENT_CHECK_UNAVAILABLE', () => Effect.succeed(null)),
        ),
      ),
    ),

    choose: Effect.fn('CheckDecisions.choose')((as, batchId, { choice, digest }, locale) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            // taking it back is possible wherever it was given, whatever
            // became of the round or of the ability since
            if (choice !== 'withdrawn') yield* requireSubject(as, batchId)
            const last = yield* choiceOf(as.tenantId, batchId, as.userId)
            if (choice === 'withdrawn' && last?.choice !== 'agreed') {
              return yield* new CheckUnavailable()
            }
            if (choice === 'agreed' && digest !== termsIn(locale).digest) {
              return yield* new CheckTermsChanged()
            }
            const madeAt = new Date(yield* Clock.currentTimeMillis)
            yield* writeChoice({
              tenantId: as.tenantId,
              batchId,
              userId: as.userId,
              choice,
              terms: choice === 'agreed' ? features.conditionKeys(CHECK) : [],
              madeAt,
            })
            if (choice !== 'agreed') {
              yield* hide({ tenantId: as.tenantId, batchId, userId: as.userId }, madeAt)
            }
            return yield* choiceView(as, batchId, locale)
          }),
        ),
      ),
    ),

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
            if (!enabled) yield* hide({ tenantId, batchId }, changedAt)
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
