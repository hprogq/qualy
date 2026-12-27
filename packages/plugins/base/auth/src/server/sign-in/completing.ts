import { Effect, Option } from 'effect'
import { HttpServerRequest } from 'effect/http'
import { sql } from 'kysely'
import { chosenLocaleOf } from '@qualy/api-kit/locale'
import { bindSessionId, currentRequestContext } from '@qualy/api-kit/request'
import type {
  LoginSessionsShape,
  SessionGrantInput,
  SignInFailureReason,
} from '@qualy/auth-contract/login'
import { sessionCookieName } from '@qualy/auth-contract/session'
import { transaction } from '@qualy/plugin-database/server'
import { createSessionToken, hashSessionToken } from '../../session.ts'
import { SHARED_DEVICE_IDLE_SECONDS, SHARED_DEVICE_TTL_SECONDS } from '../auth-config.ts'
import { db } from '../db.ts'
import { preferredLocaleOf, setLocaleCookie } from '../locale.ts'
import { CORE_GRANT_PREFIX, sessionGrantRef } from '../reauthentication.ts'
import { clearSessionCookie, setSessionNotice } from '../session-cookie.ts'
import { signInDevice } from '../sign-in-device.ts'
import type { SignInBasics } from './basics.ts'
import type { SignInDeps } from './deps.ts'
import {
  currentProofBinding,
  doorAdmits,
  holdServingDoor,
  shareTenant,
  touchBinding,
} from './doors.ts'
import { classifyUnusable } from './events.ts'
import { insertGrant, insertSession } from './sessions.ts'

// The end of every way in: the session, or why there is none.

export const makeCompleteLogin = (
  { config, reauthentication, secrets }: SignInDeps,
  { bound, loadUser, record, setCookie }: SignInBasics,
): Pick<LoginSessionsShape, 'completeLogin'> => ({
  completeLogin: bound(
    Effect.fn('Auth.signIn.completeLogin')(function* (input: {
      tenantId: string
      providerId: string
      userId: string
      bindingId?: string
      bindingCredentialHash?: string
      bindingDisplayLabel?: string
      reauthenticationSessionId?: string
      notifySessionChange?: boolean
      grants?: readonly SessionGrantInput[]
      present?: boolean
    }) {
      const provider = { tenantId: input.tenantId, providerId: input.providerId }
      // the account state is re-read here rather than trusted from the proof:
      // a driver knows who somebody is, not whether they may still come in
      const user = yield* loadUser(input.tenantId, input.userId)
      if (!user) {
        // the driver's proof was good; what refused them is the account,
        // and the record says which part - precision the wire answer
        // deliberately does not have
        const reason = yield* classifyUnusable(input.tenantId, input.userId).pipe(Effect.orDie)
        yield* record(provider, {
          outcome: 'failure',
          reason,
          userId: input.userId,
          ...(input.bindingId === undefined ? {} : { bindingId: input.bindingId }),
        })
        return undefined
      }
      // the request context already resolved the client address through
      // the trusted-proxy policy; the raw socket peer would record the
      // proxy itself on any proxied deployment
      const context = Option.getOrUndefined(yield* currentRequestContext)
      const { token, tokenHash } = createSessionToken()
      // A device others use gets a session that ends sooner, idle and in
      // any case; the lifetime is kept on the row, where a restored cookie
      // cannot stretch it, and the cookie keeps no age of its own
      const device = yield* signInDevice
      const ttlSeconds =
        device === 'shared'
          ? Math.min(SHARED_DEVICE_TTL_SECONDS, config.sessionTtlSeconds)
          : config.sessionTtlSeconds
      for (const grant of input.grants ?? []) {
        if (grant.kind.startsWith(CORE_GRANT_PREFIX)) {
          return yield* Effect.die(
            new Error(`a session grant named ${grant.kind} is the core's own to keep`),
          )
        }
      }
      // a sign-in the driver saw ask for the person's credentials just now
      // is as good as asking them again - the driver's word, from the check
      // it made, and not the door's settings read again here: those may
      // have moved between that check and this line
      const present = input.present === true
      const request = yield* HttpServerRequest.HttpServerRequest
      const originalToken = request.cookies[config.sessionCookieName]
      // one transaction: the session, the binding's last-used stamp, what
      // the session keeps from the other side and the sign-in event exist
      // together or not at all
      const completed = yield* transaction(
        Effect.gen(function* () {
          // The proof took time - a password hashed, a token exchanged,
          // a ticket checked upstream - and the entrance was read before
          // it. Taking a door out of service or narrowing who it admits
          // ends the sessions it opened; one written after that would
          // outlive it, so the door is asked again, held, here.
          yield* shareTenant(input.tenantId).pipe(Effect.orDie)
          if (input.reauthenticationSessionId !== undefined) {
            if (originalToken === undefined) return undefined
            const held = yield* db
              .query((k) =>
                k
                  .selectFrom('Session')
                  .select('id')
                  .where('tenantId', '=', input.tenantId)
                  .where('userId', '=', input.userId)
                  .where('id', '=', input.reauthenticationSessionId!)
                  .where('tokenHash', '=', hashSessionToken(originalToken))
                  .where('expiresAt', '>', sql<Date>`now()`)
                  .where(sql<boolean>`case when device = 'shared'
                  then coalesce(last_used_at, created_at) > now() - make_interval(secs => ${SHARED_DEVICE_IDLE_SECONDS})
                  else ${config.sessionIdleSeconds === undefined ? sql<boolean>`true` : sql<boolean>`coalesce(last_used_at, created_at) > now() - make_interval(secs => ${config.sessionIdleSeconds})`}
                  end`)
                  .forShare()
                  .executeTakeFirst(),
              )
              .pipe(Effect.orDie)
            if (held === undefined) return undefined
          }
          let refused: SignInFailureReason | undefined
          const currentUser = yield* loadUser(input.tenantId, input.userId)
          if (currentUser === undefined) {
            refused = yield* classifyUnusable(input.tenantId, input.userId).pipe(Effect.orDie)
          } else if (
            !(yield* holdServingDoor(input.tenantId, input.providerId).pipe(Effect.orDie))
          ) {
            refused = 'provider-unavailable'
          } else if (
            !(yield* doorAdmits(input.tenantId, input.providerId, input.userId).pipe(Effect.orDie))
          ) {
            refused = 'audience-excluded'
          }
          if (refused === undefined && input.bindingId !== undefined) {
            const binding = yield* currentProofBinding({
              tenantId: input.tenantId,
              providerId: input.providerId,
              userId: input.userId,
              bindingId: input.bindingId,
            }).pipe(Effect.orDie)
            if (binding === undefined) refused = 'binding-not-found'
            else if (
              input.bindingCredentialHash !== undefined &&
              binding.credentialHash !== input.bindingCredentialHash
            ) {
              refused = 'invalid-credentials'
            } else if (binding.temporary) {
              return yield* Effect.die(
                new Error('a credential set for one sign-in opens no session: it is renewed first'),
              )
            }
          }
          if (refused !== undefined) {
            yield* record(provider, {
              outcome: 'failure',
              reason: refused,
              userId: input.userId,
              ...(input.bindingId === undefined ? {} : { bindingId: input.bindingId }),
            })
            return undefined
          }
          if (input.reauthenticationSessionId !== undefined) {
            // This is proof for the session that initiated the flow, not
            // another sign-in. A late response must not replace a newer
            // session cookie in another tab.
            if (input.bindingId) {
              yield* touchBinding(input.bindingId, input.bindingDisplayLabel).pipe(Effect.orDie)
            }
            for (const grant of input.grants ?? []) {
              const sealed = yield* secrets.seal(
                sessionGrantRef(
                  input.tenantId,
                  input.reauthenticationSessionId,
                  input.providerId,
                  grant.kind,
                ),
                grant.state,
              )
              yield* insertGrant({
                tenantId: input.tenantId,
                sessionId: input.reauthenticationSessionId,
                providerId: input.providerId,
                kind: grant.kind,
                sealed,
                expiresAt: grant.expiresAt,
                replace: true,
              }).pipe(Effect.orDie)
            }
            if (present) {
              yield* reauthentication
                .mark(input.tenantId, input.reauthenticationSessionId, 'sign-in')
                .pipe(Effect.orDie)
            }
            yield* record(provider, {
              outcome: 'success',
              userId: input.userId,
              ...(input.bindingId === undefined ? {} : { bindingId: input.bindingId }),
              sessionId: input.reauthenticationSessionId,
            })
            return {
              sessionId: input.reauthenticationSessionId,
              user: currentUser!,
              reauthenticated: true,
            }
          }
          const session = yield* insertSession({
            tenantId: input.tenantId,
            userId: input.userId,
            authProviderId: input.providerId,
            authBindingId: input.bindingId,
            tokenHash,
            ttlSeconds,
            device,
            loginIp: context?.clientIp,
            userAgent: context?.userAgent,
          }).pipe(Effect.orDie)
          if (input.bindingId) {
            yield* touchBinding(input.bindingId, input.bindingDisplayLabel).pipe(Effect.orDie)
          }
          // what the session keeps from the other side, sealed under the
          // session it belongs to so it cannot be lifted onto another
          for (const grant of input.grants ?? []) {
            const sealed = yield* secrets.seal(
              sessionGrantRef(input.tenantId, session.id, input.providerId, grant.kind),
              grant.state,
            )
            yield* insertGrant({
              tenantId: input.tenantId,
              sessionId: session.id,
              providerId: input.providerId,
              kind: grant.kind,
              sealed,
              expiresAt: grant.expiresAt,
            }).pipe(Effect.orDie)
          }
          if (present) {
            yield* reauthentication.mark(input.tenantId, session.id, 'sign-in').pipe(Effect.orDie)
          }
          yield* record(provider, {
            outcome: 'success',
            userId: input.userId,
            ...(input.bindingId === undefined ? {} : { bindingId: input.bindingId }),
            sessionId: session.id,
          })
          return { sessionId: session.id, user: currentUser!, reauthenticated: false }
        }),
      )
      if (completed === undefined) return undefined
      // this request now has a session, before anything else records it
      yield* bindSessionId(completed.sessionId)
      if (completed.reauthenticated) return completed.user
      yield* setCookie(token, device === 'shared' ? undefined : config.sessionTtlSeconds)
      if (input.notifySessionChange === true) yield* setSessionNotice(config.secureCookies)
      // a secure deployment reads only the prefixed name; the bare one a
      // browser may still carry from before the rename is dropped here,
      // once, so it does not ride along for the rest of its lifetime
      if (config.sessionCookieName !== sessionCookieName) {
        yield* clearSessionCookie(sessionCookieName, config.secureCookies)
      }
      // a browser nobody chose a language in opens in the person's own from
      // now on; one somebody did choose in is theirs, and keeps it
      if (chosenLocaleOf(request.cookies) === undefined) {
        const preferred = yield* preferredLocaleOf(input.tenantId, input.userId).pipe(Effect.orDie)
        if (preferred !== undefined) yield* setLocaleCookie(preferred, config.secureCookies)
      }
      return completed.user
    }),
  ),
})
