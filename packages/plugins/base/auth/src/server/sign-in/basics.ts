import { Duration, Effect, Option, type Redacted } from 'effect'
import { currentRequestContext } from '@qualy/api-kit/request'
import {
  ProviderSecretMissing,
  type ResolvedProvider,
  type SignInFailureReason,
} from '@qualy/auth-contract/login'
import { TooManyAttempts } from '@qualy/auth-contract/session'
import type { Orm } from '@qualy/plugin-database/server'
import type { HardLimitRule } from '../limiter.ts'
import { networkKeyOf } from '../network.ts'
import { configOf, entranceSecrets } from '../readiness.ts'
import { setSessionCookie } from '../session-cookie.ts'
import type { SignInDeps } from './deps.ts'
import { providerSnapshot } from './doors.ts'
import { insertSignInEvent, signInCount } from './events.ts'
import { lineageOf, signedInUser, toSignedInUser } from './sessions.ts'

// What the parts of signing in do alike.

export const signInBasics = (deps: SignInDeps) => {
  const { config, limiter, secrets, tenants, withDb } = deps

  /** the same effect, with this layer's database supplied */
  const bound =
    <Args extends unknown[], A, E, R>(fn: (...args: Args) => Effect.Effect<A, E, R>) =>
    (...args: Args): Effect.Effect<A, E, Exclude<R, Orm>> =>
      withDb(fn(...args))

  /** the tenant whose address an anonymous caller is at, or nothing to sign in to */
  const tenantHere = Effect.fn('Auth.signIn.tenant')(function* () {
    return yield* tenants.resolve.pipe(
      Effect.catchTag('TenantUnavailable', () => Effect.succeed(undefined)),
    )
  })

  const loadUser = Effect.fn('Auth.signIn.loadUser')(function* (tenantId: string, userId: string) {
    const row = yield* signedInUser(tenantId, userId)
    if (!row) return undefined
    const lineage = yield* lineageOf(tenantId, row.orgNodePath)
    return toSignedInUser(row, lineage)
  }, Effect.orDie)

  // maxAge is a Duration, not seconds: a bare number is read as MILLISECONDS,
  // so 604800 serialized as `Max-Age=604` and every session died after ten
  // minutes while its row still held a seven-day expiry. Verified against the
  // installed package.
  const setCookie = (value: string, maxAgeSeconds: number | undefined) =>
    setSessionCookie(config.sessionCookieName, value, {
      secure: config.secureCookies,
      maxAge: maxAgeSeconds === undefined ? undefined : Duration.seconds(maxAgeSeconds),
    })

  /** one more attempt from where this request came from, at this entrance */
  const fromHere = Effect.fn('Auth.signIn.fromHere')(function* (
    provider: ResolvedProvider,
    rule: HardLimitRule,
  ) {
    const context = Option.getOrUndefined(yield* currentRequestContext)
    const answer = yield* limiter.consumeHard(
      provider.tenantId,
      rule,
      `${provider.providerId}\0${context?.clientIp === undefined ? 'unknown' : networkKeyOf(context.clientIp)}`,
    )
    if (!answer.allowed) {
      return yield* new TooManyAttempts({ retryAfterSeconds: answer.retryAfterSeconds })
    }
  })

  /**
   * One writer for both outcomes, so every event carries the same shape: the
   * door's snapshot, how far the attempt got, and the request it rode in on.
   * The correlation comes from the request context, never from the caller.
   */
  const record = Effect.fn('Auth.signIn.record')(function* (
    // the attempt's context, which is all a record needs of an entrance
    provider: { readonly tenantId: string; readonly providerId: string },
    input: {
      outcome: 'success' | 'failure'
      reason?: SignInFailureReason
      userId?: string
      bindingId?: string
      sessionId?: string
    },
  ) {
    const snapshot = yield* providerSnapshot(provider.tenantId, provider.providerId).pipe(
      Effect.orDie,
    )
    const context = Option.getOrUndefined(yield* currentRequestContext)
    // the metric beside the record: same single point, both outcomes, and
    // the bounded constructor keeps codes and identifiers out of the labels
    yield* signInCount({
      outcome: input.outcome,
      provider_type: snapshot?.type ?? 'other',
    })
    yield* insertSignInEvent({
      tenantId: provider.tenantId,
      providerId: provider.providerId,
      providerType: snapshot?.type ?? 'unknown',
      providerCode: snapshot?.code ?? 'unknown',
      ...(input.userId === undefined ? {} : { userId: input.userId }),
      ...(input.bindingId === undefined ? {} : { bindingId: input.bindingId }),
      outcome: input.outcome,
      ...(input.reason === undefined ? {} : { reasonCode: input.reason }),
      ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
      ...(context?.requestId === undefined ? {} : { requestId: context.requestId }),
      ...(context?.traceId === undefined ? {} : { traceId: context.traceId }),
      ...(context?.clientIp === undefined ? {} : { clientIp: context.clientIp }),
      ...(context?.userAgent === undefined ? {} : { userAgent: context.userAgent }),
    }).pipe(Effect.orDie)
  })

  /** a provider row as a driver receives it, secrets included by reference */
  const resolved = (
    tenant: { id: string; slug: string },
    provider: { id: string; type: string; code: string; version: number; config: unknown },
  ): ResolvedProvider => ({
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
    providerId: provider.id,
    type: provider.type,
    code: provider.code,
    version: provider.version,
    config: configOf(provider.config),
    secret: (key) =>
      secrets.get({ ...entranceSecrets(tenant.id, provider.id), key }).pipe(
        // a stored value that does not open - the master key changed, or the
        // row was edited - is one this sign-in does not have: readiness keeps
        // such a door off the page, and one caught between the two answers
        // as unavailable rather than failing the request
        Effect.catchTag('SecretUnreadable', () =>
          Effect.logWarning('an entrance secret does not decrypt under this master key').pipe(
            Effect.annotateLogs({ provider: provider.code, key }),
            Effect.as(Option.none<Redacted.Redacted<string>>()),
          ),
        ),
        Effect.flatMap((found) =>
          Option.isNone(found)
            ? Effect.fail(new ProviderSecretMissing({ key }))
            : Effect.succeed(found.value),
        ),
      ),
  })

  return { bound, tenantHere, loadUser, setCookie, fromHere, record, resolved }
}

export type SignInBasics = ReturnType<typeof signInBasics>
