import { allowanceOf, countsFrom, daysOf, roomAgain, type Held } from '@qualy/allowance-contract'
import type { Metered } from '@qualy/allowance-contract/plugin'
import { Cause, Clock, Duration, Effect, Exit, Option } from 'effect'
import { AiError } from 'effect/ai'
import {
  transaction,
  withDatabase,
  type Orm,
  type QueryFailed,
} from '@qualy/plugin-database/server'
import { LlmRefused, type LlmFailureKind, type LlmRefusedReason } from '../errors.ts'
import type { DataClass, ModelProfile } from '../profiles.ts'
import { LlmConfig, type LlmSettings } from './config.ts'
import { costMicros, creditMicrosOf, type TokenUsage } from './cost.ts'
import {
  chargedFor,
  insertReservation,
  lockTenantSpending,
  runSpent,
  settleCall,
  lastReserved,
  resetOf,
  spentFrom,
  spentSince,
  type Spender,
  type SettledStatus,
} from './db.ts'

// What every call to a model has in common, whoever it is made for: it is
// written down before it leaves with what it may cost, and again afterwards
// with what became of it.

/** a run reference: a kind, the id of the work the caller minted, and of a part of it */
export const RUN_REF =
  /^[a-z][a-z0-9-]{0,30}(?::[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}){1,2}$/

/** a caller's mistake, not a refusal: it says so loudly instead of being handled */
export const misuse = (message: string) => Effect.die(new Error(`Llm: ${message}`))

/** how a failed call is filed: what it is charged, and what the caller is told */
export interface Classified {
  readonly kind: LlmFailureKind
  /**
   * Whether the provider provably produced nothing. Only then is a call
   * without usage free; anything that cannot show it generated nothing is
   * filed as unknown and charged at its reservation.
   */
  readonly nothingGenerated: boolean
  readonly code: string
  readonly retryAfterSeconds?: number
}

export const classify = (error: AiError.AiError): Classified => {
  const reason = error.reason
  switch (reason._tag) {
    case 'RateLimitError':
      return {
        kind: 'rate-limited',
        nothingGenerated: true,
        code: 'rate_limited',
        ...(reason.retryAfter && { retryAfterSeconds: Duration.toSeconds(reason.retryAfter) }),
      }
    case 'AuthenticationError':
    case 'QuotaExhaustedError':
    case 'InvalidRequestError':
    case 'UnsupportedSchemaError':
      return { kind: 'rejected', nothingGenerated: true, code: reason._tag }
    case 'NetworkError':
      // a request that could not be encoded or addressed never left
      return reason.reason === 'TransportError'
        ? { kind: 'unreachable', nothingGenerated: false, code: 'transport' }
        : { kind: 'rejected', nothingGenerated: true, code: reason.reason }
    case 'InternalProviderError':
      // a 5xx says the provider failed, not when: a gateway timeout in front
      // of a model that finished is a 504 too
      return { kind: 'provider-error', nothingGenerated: false, code: 'provider_error' }
    default:
      // a policy refusal that may have come after generating, an answer that
      // came back and could not be read, or something the module could not
      // name: the provider may have done the work
      return { kind: 'unreachable', nothingGenerated: false, code: reason._tag }
  }
}

/** what the schema decoder said, without the answer it was saying it about */
export const issueOf = (error: AiError.AiError): string => {
  const reason = error.reason
  const description =
    reason._tag === 'StructuredOutputError' || reason._tag === 'InvalidOutputError'
      ? reason.description
      : reason._tag
  return description.length > 2000 ? `${description.slice(0, 2000)}…` : description
}

export const outputInvalid = (error: AiError.AiError) =>
  error.reason._tag === 'StructuredOutputError' || error.reason._tag === 'InvalidOutputError'

// The decoder reports both malformed JSON and a rejected field with the
// same tag. Retain only the category, never the text or a parser message.
export const outputCode = (error: AiError.AiError) => {
  const reason = error.reason
  if (reason._tag !== 'StructuredOutputError') return reason._tag
  if (!reason.responseText.trim()) return 'output-empty'
  try {
    JSON.parse(reason.responseText)
    return 'output-schema-mismatch'
  } catch {
    return 'output-malformed-json'
  }
}

/** the failure a call that was sent ended in, or what broke here instead */
export const failureOf = <A, E>(
  exit: Exit.Failure<A, E>,
):
  | { readonly provider: AiError.AiError }
  | { readonly provider: undefined; readonly defect: unknown } => {
  const failure = Option.getOrUndefined(Exit.findErrorOption(exit))
  return failure !== undefined && AiError.isAiError(failure)
    ? { provider: failure }
    : { provider: undefined, defect: Cause.squash(exit.cause) }
}

/** what an institution may use of models, in millionths of a credit */
export const AI_CREDITS = 'ai.credits'

/** what the deployment lets an institution use, and each person of it */
const configuredOf = ({ budgets }: LlmSettings, held: Held) => ({
  amount: held === 'tenant' ? budgets.tenantMicros : budgets.personMicros,
  period: { kind: 'rolling', days: budgets.tenantWindowDays } as const,
})

/** the same as somebody who looks after the institutions sees it, with what was used */
export const meteredFor = (held: Held) =>
  Effect.gen(function* () {
    const settings = yield* LlmConfig
    const withDb = yield* withDatabase
    const metered: Metered = {
      configured: configuredOf(settings, held),
      ...(held === 'tenant' && {
        used: (tenantId: string, since: Date | null) =>
          withDb(spentSince({ tenantId, since: since ?? new Date(0) })).pipe(Effect.orDie),
      }),
    }
    return metered
  })

/** how much an institution, or one person of it, may spend here now, and from when on it counts */
export const spendingOf = Effect.fnUntraced(function* (
  settings: LlmSettings,
  { tenantId, userId }: Spender,
  now: number,
) {
  const configured = configuredOf(settings, userId === undefined ? 'tenant' : 'person')
  const { amount, period } = yield* allowanceOf(
    AI_CREDITS,
    { tenantId, ...(userId === undefined ? {} : { userId }) },
    configured,
  )
  const over = period ?? configured.period
  const since = countsFrom(over, now)
  // what somebody spent before an administrator let it begin anew is over
  const reset = userId === undefined ? null : yield* resetOf({ tenantId, userId })
  return { amount, period: over, since: new Date(Math.max(since, reset?.getTime() ?? 0)) }
})

/** how far what may be spent is gone, as a share, and when there is some again */
export const shareOf = Effect.fnUntraced(function* (
  settings: LlmSettings,
  who: Spender,
  now: number,
) {
  const { amount, period, since } = yield* spendingOf(settings, who, now)
  const spent = yield* spentSince({ ...who, since })
  // the next call is turned away once what it asks for does not fit any more
  const next = yield* lastReserved(who)
  const full = amount === 0n || spent + next > amount
  const from = full ? yield* spentFrom({ ...who, since, micros: amount - next }) : undefined
  return {
    days: daysOf(period),
    used: full ? 100 : Number((spent * 100n) / amount),
    spent: full,
    backOn: from ? new Date(roomAgain(period, new Date(from).getTime())).toISOString() : null,
  }
})

export const makeCalls = (settings: LlmSettings) => {
  /**
   * Checks what is open and the budgets and puts the call on record, in one
   * short transaction under the tenant's spending lock.
   */
  const reserve = (input: {
    tenantId: string
    /** who asked, where somebody did */
    userId: string | null
    /** whether they are held by no limit of their own; asked only once they have come to it */
    unlimited?: Effect.Effect<boolean, QueryFailed, Orm>
    /** why the call may not be made now, asked under the lock; null when it may */
    refusal: Effect.Effect<LlmRefusedReason | null, QueryFailed, Orm>
    /** the service or the ability the call is made for, and which of its steps */
    code: string
    step?: string | undefined
    dataClass: DataClass
    profile: ModelProfile
    runRef: string | null
    /** in millionths of a credit, like every limit here */
    runBudget: bigint | undefined
    reservedCostMicros: bigint
  }) =>
    transaction(
      Effect.gen(function* () {
        const asked = creditMicrosOf(input.profile, input.reservedCostMicros)
        yield* lockTenantSpending(input.tenantId)
        const refusal = yield* input.refusal
        if (refusal !== null) return yield* Effect.fail(new LlmRefused({ reason: refusal }))
        const now = yield* Clock.currentTimeMillis
        const { amount, since } = yield* spendingOf(settings, { tenantId: input.tenantId }, now)
        const spent = yield* spentSince({ tenantId: input.tenantId, since })
        if (spent + asked > amount) {
          return yield* Effect.fail(new LlmRefused({ reason: 'tenant-budget' }))
        }
        // what runs with nobody waiting for it is the institution's alone
        if (input.userId !== null) {
          const { tenantId, userId } = input
          const own = yield* spendingOf(settings, { tenantId, userId }, now)
          const theirs = yield* spentSince({ tenantId, userId, since: own.since })
          if (theirs + asked > own.amount && !(input.unlimited && (yield* input.unlimited)))
            return yield* Effect.fail(new LlmRefused({ reason: 'person-budget' }))
        }
        if (input.runRef !== null && input.runBudget !== undefined) {
          const used = yield* runSpent({ tenantId: input.tenantId, runRef: input.runRef })
          if (used + asked > input.runBudget) {
            return yield* Effect.fail(new LlmRefused({ reason: 'run-budget' }))
          }
        }
        return yield* insertReservation({
          tenantId: input.tenantId,
          userId: input.userId,
          purpose: input.code,
          step: input.step ?? null,
          dataClass: input.dataClass,
          profile: input.profile.code,
          runRef: input.runRef,
          reservedCostMicros: input.reservedCostMicros,
          reservedCreditMicros: asked,
          createdAt: new Date(now),
        })
      }),
    )

  const settle = (
    callId: string,
    status: SettledStatus,
    fields: {
      profile: ModelProfile
      usage: TokenUsage | undefined
      reserved: bigint
      /** what a call without the provider's count is charged: nothing, or the reservation */
      withoutUsage: 'nothing' | 'reservation'
      errorCode: string | null
      startedAt: number
    },
  ) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const cost =
        fields.usage !== undefined
          ? costMicros(fields.profile, fields.usage)
          : fields.withoutUsage === 'nothing'
            ? 0n
            : fields.reserved
      const recorded = yield* settleCall(callId, {
        status,
        costMicros: cost,
        creditMicros: creditMicrosOf(fields.profile, cost),
        usage: fields.usage,
        errorCode: fields.errorCode,
        latencyMs: Math.max(0, now - fields.startedAt),
        settledAt: new Date(now),
      })
      if (recorded === undefined) {
        // settled by somebody else already: what the ledger says stands,
        // and is what the caller is told it cost
        const row = yield* chargedFor(callId)
        yield* Effect.logWarning('model call was already settled', {
          callId,
          status: row?.status,
        })
        if (row === undefined) return yield* Effect.die(new Error(`model call ${callId} vanished`))
        return row.costMicros
      }
      if (recorded > fields.reserved) {
        // the admission figure was an estimate for part of this request;
        // the call is charged what it cost and somebody gets to see it
        yield* Effect.logWarning('model call cost more than it reserved', {
          callId,
          profile: fields.profile.code,
          reservedMicros: String(fields.reserved),
          costMicros: String(recorded),
        })
      }
      return recorded
    })

  return { reserve, settle }
}

export type Calls = ReturnType<typeof makeCalls>
