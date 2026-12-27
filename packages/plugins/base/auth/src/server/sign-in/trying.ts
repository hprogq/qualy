import { Effect, Redacted } from 'effect'
import { HttpServerRequest } from 'effect/http'
import {
  AuthFlowRejected,
  type LoginSessionsShape,
  type SignInFailureReason,
  type TrialFact,
} from '@qualy/auth-contract/login'
import { SignInFlowRejected, SignInMethodUnavailable } from '@qualy/auth-contract/sign-in-failure'
import { LOGIN_METHODS_PATH } from '../../constants.ts'
import { sameOriginPath } from '../same-origin.ts'
import type { SignInBasics } from './basics.ts'
import type { SignInDeps } from './deps.ts'
import { doorAdmits, type Named, personNamed, providerById } from './doors.ts'
import { setOutHere } from './redirects.ts'

// Trying a way in before anybody else has to: whoever administers it goes the
// whole way out and back with an account of their own, in service or not, and
// reads where it got to. The departure, the other side's answer and the
// person it names are the same as a sign-in's; what is left out is what a
// sign-in leaves behind - a session, and a line on the record.

const TRIAL_PREPARATION = 'qualy:trial-preparation:v1'

/** as much of what the other side said as is worth reading, and no more */
const FACTS = 40
const NAME_LENGTH = 100
const VALUE_LENGTH = 200

/** what one trial found, as it is kept */
export interface KeptTrial {
  /** where it ended; at the person when the other side vouched for somebody */
  readonly at: 'departure' | 'return' | 'proof' | 'person'
  /** why a sign-in would have ended there; null when it would have gone through */
  readonly reason: SignInFailureReason | null
  /** the other side's own word for it */
  readonly detail: string | null
  /** how long checking what they brought took; null when nothing was checked */
  readonly tookMs: number | null
  readonly told: readonly TrialFact[]
  /** what this entrance finds people by, and what the answer had for it */
  readonly finds: Named['by']
  readonly by: string | null
  readonly person: {
    readonly id: string
    readonly displayName: string
    readonly businessNo: string | null
  } | null
}

type Trying = Pick<LoginSessionsShape, 'prepareTrial' | 'takePreparedTrial' | 'concludeTrial'>

export const makeTrying = (
  { drivers, flowCookie, flows, publicOrigin, readiness }: SignInDeps,
  { bound, defaultTenant, resolved }: SignInBasics,
  sessions: Pick<LoginSessionsShape, 'resolveProvider' | 'startFlow' | 'consumeFlow'>,
): Trying => {
  /** who that is here, and what would keep them out */
  const whoIs = bound(
    Effect.fn('Auth.signIn.trial.whoIs')(function* (
      provider: { tenantId: string; providerId: string },
      named: Named,
    ) {
      const person = yield* personNamed(provider.tenantId, provider.providerId, named)
      if (person === undefined) {
        const reason: SignInFailureReason =
          named.by === 'subject' ? 'binding-not-found' : 'user-not-found'
        return { person: null, reason }
      }
      const reason: SignInFailureReason | null = !person.enabled
        ? 'user-disabled'
        : !person.typeEnabled
          ? 'user-type-disabled'
          : (yield* doorAdmits(provider.tenantId, provider.providerId, person.id))
            ? null
            : 'audience-excluded'
      const { id, displayName, businessNo } = person
      return { person: { id, displayName, businessNo }, reason }
    }, Effect.orDie),
  )
  return {
    prepareTrial: bound(
      Effect.fn('Auth.signIn.prepareTrial')(function* (input: {
        tenantId: string
        userId: string
        sessionId: string
        providerId: string
      }) {
        const tenant = yield* defaultTenant()
        const row = yield* providerById(input.tenantId, input.providerId).pipe(Effect.orDie)
        const declared =
          row === undefined ? undefined : (yield* drivers.forType(row.type))?.driver.trial
        if (
          tenant === undefined ||
          tenant.id !== input.tenantId ||
          row === undefined ||
          declared === undefined ||
          !(yield* readiness(row)).ready
        ) {
          return yield* new SignInMethodUnavailable()
        }
        const path = sameOriginPath(declared({ code: row.code }))
        if (path === undefined) {
          return yield* Effect.die(
            new Error(`login driver ${row.type} returned a non-relative trial path`),
          )
        }
        yield* sessions
          .startFlow({
            provider: resolved(tenant, row),
            purpose: 'trial',
            binding: { userId: input.userId, sessionId: input.sessionId },
            payload: Redacted.make(TRIAL_PREPARATION),
          })
          .pipe(
            Effect.catchTags({
              AuthFlowRejected: () => Effect.fail(new SignInFlowRejected()),
              // asked of a bind alone
              AUTH_REAUTHENTICATION_REQUIRED: (error) => Effect.die(error),
            }),
          )
        return path
      }),
    ),

    takePreparedTrial: (input) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const state = request.cookies[flowCookie]
        if (!state) return yield* new AuthFlowRejected({ reason: 'browser-mismatch' })
        const provider = yield* sessions.resolveProvider({ ...input, returning: state })
        if (provider === undefined) return yield* new AuthFlowRejected({ reason: 'unknown' })
        const origin = yield* publicOrigin
          .resolve({ id: provider.tenantId, slug: provider.tenantSlug })
          .pipe(Effect.option)
        if (origin._tag === 'None' || !setOutHere(request, origin.value.origin)) {
          return yield* new AuthFlowRejected({ reason: 'browser-mismatch' })
        }
        const flow = yield* sessions.consumeFlow({ provider, state })
        if (
          flow.purpose !== 'trial' ||
          flow.payload === undefined ||
          Redacted.value(flow.payload) !== TRIAL_PREPARATION
        ) {
          return yield* new AuthFlowRejected({ reason: 'browser-mismatch' })
        }
        return { provider, flow }
      }),

    concludeTrial: Effect.fn('Auth.signIn.concludeTrial')(function* ({
      provider,
      flow,
      found,
      told = [],
    }) {
      if (flow.purpose !== 'trial') {
        return yield* Effect.die(new Error('only a trial is concluded in what it found'))
      }
      const resolution = (yield* drivers.forType(provider.type))?.driver.resolution
      const finds: Named['by'] = resolution?.mode === 'user-field' ? resolution.field : 'subject'
      const by = found.kind === 'vouched' ? found.by?.trim() || null : null
      const met =
        found.kind === 'stopped'
          ? { person: null, reason: found.reason }
          : by === null
            ? { person: null, reason: 'user-not-found' as const }
            : yield* whoIs(provider, { by: finds, value: by })
      const checked = found.kind === 'vouched' || found.at === 'proof'
      yield* flows.keepFinding(
        {
          tenantId: provider.tenantId,
          providerId: provider.providerId,
          flowId: flow.flowId,
        },
        (tookMs) =>
          JSON.stringify({
            at: found.kind === 'vouched' ? 'person' : found.at,
            reason: met.reason,
            detail:
              found.kind === 'stopped' ? (found.detail?.slice(0, VALUE_LENGTH) ?? null) : null,
            tookMs: checked ? tookMs : null,
            told: told.slice(0, FACTS).map(({ name, value }) => ({
              name: name.slice(0, NAME_LENGTH),
              value: value.slice(0, VALUE_LENGTH),
            })),
            finds,
            by: by?.slice(0, VALUE_LENGTH) ?? null,
            person: met.person,
          } satisfies KeptTrial),
      )
      return `${LOGIN_METHODS_PATH}?${new URLSearchParams({
        provider: provider.providerId,
        trial: flow.flowId,
      }).toString()}`
    }),
  }
}
