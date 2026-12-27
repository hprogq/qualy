import { createHash, timingSafeEqual } from 'node:crypto'
import { Duration, Effect, Redacted } from 'effect'
import { HttpServerRequest } from 'effect/http'
import {
  AuthFlowRejected,
  type LoginSessionsShape,
  type ResolvedProvider,
} from '@qualy/auth-contract/login'
import { SignInFlowRejected, SignInMethodUnavailable } from '@qualy/auth-contract/sign-in-failure'
import { hashSessionToken } from '../../session.ts'
import { db } from '../db.ts'
import { FLOW_TTL_MINUTES } from '../flows.ts'
import { HARD_LIMITS } from '../limiter.ts'
import { sameOriginPath } from '../same-origin.ts'
import { setSessionCookie } from '../session-cookie.ts'
import type { SignInBasics } from './basics.ts'
import type { SignInDeps } from './deps.ts'
import { sessionHeldBy } from './sessions.ts'

// Setting out to somebody else's page and coming back from it, in the same
// browser and, to bind a way in or to try one, in the same session.

const BIND_PREPARATION = 'qualy:bind-preparation:v1'

/** two secrets compared without saying, by how long it took, where they part */
const sameSecret = (left: string, right: string) =>
  timingSafeEqual(
    createHash('sha256').update(left).digest(),
    createHash('sha256').update(right).digest(),
  )

/**
 * Whether the browser followed a link of this application's own to get here:
 * a departure somebody was prepared for is not begun by another site.
 */
export const setOutHere = (request: HttpServerRequest.HttpServerRequest, origin: string) => {
  const site = request.headers['sec-fetch-site']
  if (site !== undefined) return site === 'same-origin'
  if (request.headers.referer === undefined) return false
  try {
    return new URL(request.headers.referer).origin === origin
  } catch {
    return false
  }
}

type Redirects = Pick<
  LoginSessionsShape,
  'callbackUrl' | 'startFlow' | 'consumeFlow' | 'prepareBinding' | 'takePreparedBinding'
>

export const makeRedirects = (
  { config, drivers, flowCookie, flows, publicOrigin, withDb }: SignInDeps,
  { fromHere }: SignInBasics,
  { resolveProvider }: Pick<LoginSessionsShape, 'resolveProvider'>,
): Redirects => {
  const redirects: Redirects = {
    /**
     * Where this entrance expects to be called back: the deployment's public
     * address, and the path its driver declares for its own route.
     */
    callbackUrl: (provider: ResolvedProvider) =>
      Effect.gen(function* () {
        const base = yield* publicOrigin.resolve({
          id: provider.tenantId,
          slug: provider.tenantSlug,
        })
        const found = yield* drivers.forType(provider.type)
        const declared = found?.driver.callback
        if (declared === undefined) {
          return yield* Effect.die(
            new Error(`login driver ${provider.type} declares no callback path`),
          )
        }
        const path = sameOriginPath(declared({ code: provider.code }))
        if (path === undefined) {
          return yield* Effect.die(
            new Error(`login driver ${provider.type} returned a non-relative callback path`),
          )
        }
        return new URL(path, base)
      }),

    // a redirect costs a row, so where it is started from is counted first;
    // the browser that sets out keeps the state, to be shown on the way back
    startFlow: (input) =>
      withDb(fromHere(input.provider, HARD_LIMITS.flowStartByAddress)).pipe(
        Effect.andThen(flows.startFlow(input)),
        Effect.tap((started) =>
          setSessionCookie(flowCookie, Redacted.value(started.state), {
            secure: config.secureCookies,
            maxAge: Duration.minutes(FLOW_TTL_MINUTES),
          }),
        ),
      ),
    /**
     * The way back is taken up only in the browser that set out, and a bind
     * or a trial only in the session that began it: a return address anybody
     * else forwards - to sign somebody into the sender's account, or to bind
     * the sender's account to somebody - carries no cookie of theirs. The
     * flow is burned first either way, so a forwarded state is spent.
     */
    consumeFlow: (input) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const carried = request.cookies[flowCookie]
        yield* setSessionCookie(flowCookie, '', {
          secure: config.secureCookies,
          maxAge: Duration.zero,
        })
        const flow = yield* flows.consumeFlow(input)
        if (carried === undefined || !sameSecret(carried, input.state)) {
          return yield* new AuthFlowRejected({ reason: 'browser-mismatch' })
        }
        if (flow.purpose !== 'login') {
          const token = request.cookies[config.sessionCookieName]
          const held =
            token !== undefined &&
            flow.sessionId !== undefined &&
            (yield* withDb(
              sessionHeldBy(input.provider.tenantId, flow.sessionId, hashSessionToken(token)),
            ).pipe(Effect.orDie))
          if (!held) return yield* new AuthFlowRejected({ reason: 'session-mismatch' })
        }
        return flow
      }),

    prepareBinding: (input) =>
      Effect.gen(function* () {
        const providerRow = yield* withDb(
          db.query((k) =>
            k
              .selectFrom('AuthProvider')
              .select(['code', 'type'])
              .where('tenantId', '=', input.tenantId)
              .where('id', '=', input.providerId)
              .where('enabled', '=', true)
              .executeTakeFirst(),
          ),
        ).pipe(Effect.orDie)
        if (!providerRow) return yield* new SignInMethodUnavailable()
        const provider = yield* resolveProvider({
          providerCode: providerRow.code,
          expectedType: providerRow.type,
        })
        const driver = yield* drivers.forType(providerRow.type)
        if (
          !provider ||
          provider.tenantId !== input.tenantId ||
          provider.providerId !== input.providerId ||
          driver?.driver.binding?.mode !== 'self'
        ) {
          return yield* new SignInMethodUnavailable()
        }
        yield* redirects
          .startFlow({
            provider,
            purpose: 'bind',
            binding: { userId: input.userId, sessionId: input.sessionId },
            payload: Redacted.make(BIND_PREPARATION),
          })
          .pipe(Effect.catchTag('AuthFlowRejected', () => Effect.fail(new SignInFlowRejected())))
      }),

    takePreparedBinding: (input) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const state = request.cookies[flowCookie]
        if (!setOutHere(request, input.origin) || !state)
          return yield* new AuthFlowRejected({ reason: 'browser-mismatch' })
        const flow = yield* redirects.consumeFlow({ provider: input.provider, state })
        if (
          flow.purpose !== 'bind' ||
          flow.payload === undefined ||
          Redacted.value(flow.payload) !== BIND_PREPARATION
        ) {
          return yield* new AuthFlowRejected({ reason: 'browser-mismatch' })
        }
      }),
  }
  return redirects
}
