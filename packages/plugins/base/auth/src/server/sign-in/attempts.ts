import { Effect, Option } from 'effect'
import { currentRequestContext } from '@qualy/api-kit/request'
import type {
  AdmissionAnswer,
  LoginSessionsShape,
  ResolvedProvider,
  SignInFailureReason,
} from '@qualy/auth-contract/login'
import { TooManyAttempts } from '@qualy/auth-contract/session'
import { captchaPurpose } from '@qualy/plugin-captcha/contract'
import { HARD_LIMITS, RISK_RULES } from '../limiter.ts'
import { networkKeyOf } from '../network.ts'
import type { SignInBasics } from './basics.ts'
import type { SignInDeps } from './deps.ts'
import { CREDENTIAL_FAILURES, unknownAddressCount } from './events.ts'

// Attempts with a credential: how many there may be, when a proof of being a
// person is asked for, and what a wrong one leaves behind.

/** sign-in attempts by outcome and door type; unknown types clamp to 'other' */
/** what a sign-in challenge protects; a proof for it is worth nothing anywhere else */
export const LOGIN_CAPTCHA = captchaPurpose('auth/login')

export const makeAttempts = (
  { captcha, limiter }: SignInDeps,
  { bound, record }: SignInBasics,
): Pick<LoginSessionsShape, 'admitAttempt' | 'clearIdentifierRisk' | 'failAttempt'> => {
  // said once per process: after that the metric counts it
  let unknownAddressWarned = false

  return {
    admitAttempt: bound(
      Effect.fn('Auth.signIn.admitAttempt')(function* (input: {
        provider: ResolvedProvider
        identifier?: string
        captcha?: { readonly provider: string; readonly response: string }
      }) {
        const context = Option.getOrUndefined(yield* currentRequestContext)
        const tenantId = input.provider.tenantId
        const provider = input.provider.providerId
        let challengeRequired = false
        if (context?.clientIp === undefined) {
          // Nowhere to count this against but the entrance as a whole: the
          // fuse is shared, so it is wide, and everything behind it is
          // treated as raised risk from the first attempt.
          yield* unknownAddressCount({})
          if (!unknownAddressWarned) {
            unknownAddressWarned = true
            yield* Effect.logWarning(
              'a password attempt arrived from an address this deployment cannot read; check QUALY_TRUSTED_PROXIES and the forwarding chain',
            )
          }
          const fuse = yield* limiter.consumeHard(
            tenantId,
            HARD_LIMITS.signInUnknownAddressGlobalHard,
            provider,
          )
          if (!fuse.allowed) {
            return yield* new TooManyAttempts({ retryAfterSeconds: fuse.retryAfterSeconds })
          }
          challengeRequired = true
        } else {
          // one exit's share: an IPv6 address is counted as its /64, which a
          // single machine can otherwise walk through a fresh address at a time
          const here = `${provider}\0${networkKeyOf(context.clientIp)}`
          const fuse = yield* limiter.consumeHard(tenantId, HARD_LIMITS.signInByAddressHard, here)
          if (!fuse.allowed) {
            return yield* new TooManyAttempts({ retryAfterSeconds: fuse.retryAfterSeconds })
          }
          const address = yield* limiter.observeRisk(tenantId, RISK_RULES.signInByAddressRisk, here)
          challengeRequired = address.challengeRequired
        }
        if (input.identifier !== undefined) {
          // counted now, whether or not anybody answers to it, and whatever
          // the password will turn out to be
          const identifier = yield* limiter.observeRisk(
            tenantId,
            RISK_RULES.signInByIdentifierRisk,
            `${provider}\0${input.identifier}`,
          )
          challengeRequired = challengeRequired || identifier.challengeRequired
        }
        // the entrance as a whole, when wrong credentials pour in from
        // everywhere at once; only asked here - failures are what count it
        if (
          !challengeRequired &&
          (yield* limiter.riskRequired(tenantId, RISK_RULES.signInFailuresByEntranceRisk, provider))
        ) {
          challengeRequired = true
        }
        // a proof carried while nothing is raised is not looked at: nothing
        // asked for it, and asking a provider costs
        if (!challengeRequired) return { kind: 'admitted' } satisfies AdmissionAnswer
        const guarded = yield* captcha.guard({
          tenantId,
          purpose: LOGIN_CAPTCHA,
          // bound to the entrance and the address typed: a proof earned for
          // one address cannot be spent on another
          bindingKey:
            input.identifier === undefined ? provider : `${provider}\0${input.identifier}`,
          ...(input.captcha === undefined ? {} : { proof: input.captcha }),
        })
        return (
          guarded.kind === 'required'
            ? { kind: 'challenge', prompt: guarded.prompt }
            : { kind: 'admitted' }
        ) satisfies AdmissionAnswer
      }),
    ),

    clearIdentifierRisk: bound(
      Effect.fn('Auth.signIn.clearIdentifierRisk')(function* (input: {
        provider: ResolvedProvider
        identifier: string
      }) {
        yield* limiter.clearRisk(
          input.provider.tenantId,
          RISK_RULES.signInByIdentifierRisk,
          `${input.provider.providerId}\0${input.identifier}`,
        )
      }),
    ),

    failAttempt: bound(
      Effect.fn('Auth.signIn.failAttempt')(function* (
        provider: ResolvedProvider,
        input: { reason: SignInFailureReason; userId?: string; bindingId?: string },
      ) {
        yield* record(provider, { outcome: 'failure', ...input })
        // a wrong credential, whoever it was typed for, weighs on the
        // entrance; a refusal the account or the other side gave does not
        if (CREDENTIAL_FAILURES.has(input.reason)) {
          yield* limiter.observeRisk(
            provider.tenantId,
            RISK_RULES.signInFailuresByEntranceRisk,
            provider.providerId,
          )
        }
      }),
    ),
  }
}
