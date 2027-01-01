import { Effect, Option } from 'effect'
import { HttpServerRequest } from 'effect/http'
import type {
  LoginContext,
  LoginMethod,
  LoginPresentation,
  LoginProminence,
} from '@qualy/auth-contract/login'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { hashSessionToken } from '../../session.ts'
import { demoAccountsOf } from '../demo-accounts.ts'
import { setLocaleCookie, writePreferredLocale } from '../locale.ts'
import { iconOf } from '../login-icons.ts'
import { sameOriginPath } from '../same-origin.ts'
import { pageMaySignOut } from '../session.ts'
import { listedTenants } from '../tenancy.ts'
import type { SignInBasics } from './basics.ts'
import type { SignInDeps } from './deps.ts'
import { loginProviders } from './doors.ts'
import { revokeSessionByToken } from './sessions.ts'

// What the sign-in page is told, and what a page asks of a session it has.

export const makeSignInPage = (
  { config, drivers, publicOrigin, readiness }: SignInDeps,
  { bound, tenantHere, loadUser }: SignInBasics,
) => {
  /**
   * The ways into one tenant: enabled rows whose driver is loaded and whose
   * entrance is ready. A row whose driver is absent is skipped rather than
   * offered - it would render a sign-in form nothing can answer.
   */
  const methodsOf = Effect.fn('Auth.signIn.methodsOf')(function* (tenantId: string) {
    const providers = yield* loginProviders(tenantId).pipe(Effect.orDie)
    const methods: LoginMethod[] = []
    for (const provider of providers) {
      const found = yield* drivers.forType(provider.type)
      if (!found || !(yield* readiness(provider)).ready) continue
      const declared = found.driver.presentation
      // the declaration names a module and the wire does not: a renderer
      // is found by the driver's type, which the method already carries
      let presentation: LoginPresentation =
        declared.mode === 'component'
          ? { mode: 'component' }
          : { mode: 'redirect', href: declared.href({ code: provider.code }) }
      if (presentation.mode === 'redirect') {
        const path = sameOriginPath(presentation.href)
        if (!path) {
          yield* Effect.logWarning(
            `login method ${provider.code} dropped: driver ${provider.type} returned a non-relative href`,
          )
          continue
        }
        presentation = { mode: 'redirect', href: path }
      }
      methods.push({
        code: provider.code,
        type: provider.type,
        name: provider.name,
        prominence: provider.prominence as LoginProminence,
        recommended: provider.recommended,
        icon: iconOf(provider.icon, found.driver.icon),
        ...presentation,
      })
    }
    return methods
  })

  return {
    /**
     * The institutions of this deployment, by name and address and nothing
     * else: what somebody who has not said which is theirs chooses from. All
     * of them that are open and not kept off the list, in the reader's order.
     */
    institutions: bound(
      Effect.fn('Auth.signIn.institutions')(function* (locale: SupportedLocale) {
        const offered: { readonly name: string; readonly address: string }[] = []
        for (const tenant of yield* listedTenants().pipe(Effect.orDie)) {
          const address = yield* publicOrigin.resolve(tenant).pipe(Effect.option)
          // none where the deployment itself is only an IP address
          if (Option.isSome(address))
            offered.push({ name: tenant.name, address: address.value.origin })
        }
        const names = new Intl.Collator(locale, { numeric: true })
        return offered.toSorted(
          (a, b) => names.compare(a.name, b.name) || names.compare(a.address, b.address),
        )
      }),
    ),

    /**
     * The ways in this deployment offers.
     *
     * Enabled provider rows of the anonymous tenant whose driver is currently
     * loaded. A row whose driver is absent is skipped rather than offered: it
     * would render a sign-in form nothing can answer.
     */
    loginMethods: bound(
      Effect.fn('Auth.signIn.loginMethods')(function* () {
        const tenant = yield* tenantHere()
        if (!tenant) return [] as readonly LoginMethod[]
        return yield* methodsOf(tenant.id)
      }),
    ),

    /**
     * What the sign-in page is told: the workspace it is for, by name, and
     * its ways in. Nothing else about the tenant leaves for a visitor who
     * has not signed in.
     */
    loginContext: bound(
      Effect.fn('Auth.signIn.loginContext')(function* () {
        const tenant = yield* tenantHere()
        if (!tenant) return { tenant: null, methods: [], passwordRule: null }
        const methods = yield* methodsOf(tenant.id)
        const failureMessages: Record<string, import('@qualy/text').Text> = {}
        for (const type of new Set(methods.map((method) => method.type))) {
          const driver = (yield* drivers.forType(type))?.driver
          Object.assign(failureMessages, driver?.failures)
        }
        let passwordRule: LoginContext['passwordRule'] = null
        for (const method of methods) {
          const binding = (yield* drivers.forType(method.type))?.driver.binding
          if (binding?.mode === 'managed') {
            passwordRule = {
              minLength: binding.secret.minLength,
              maxLength: binding.secret.maxLength,
            }
            break
          }
        }
        const demoAccounts = demoAccountsOf(config.demoAccounts, tenant.slug)
        return {
          tenant: { name: tenant.name },
          methods,
          failureMessages,
          passwordRule,
          ...(demoAccounts.length === 0
            ? {}
            : {
                demoAccounts: demoAccounts.map(({ label, email, password }) => ({
                  label,
                  email,
                  publicPassword: password,
                })),
              }),
        }
      }),
    ),

    loadUser: bound(loadUser),

    /**
    /**
     * The language this browser is to open pages in, and, for somebody signed
     * in, the one their account is written to in.
     */
    chooseLocale: bound(
      Effect.fn('Auth.signIn.chooseLocale')(function* (
        principal: { readonly tenantId: string; readonly userId: string } | undefined,
        locale: SupportedLocale,
      ) {
        if (principal !== undefined) {
          yield* writePreferredLocale(principal.tenantId, principal.userId, locale).pipe(
            Effect.orDie,
          )
        }
        yield* setLocaleCookie(locale, config.secureCookies)
      }),
    ),

    /** the sign-out a page asks for: refused where the session is not the page's */
    endPageSession: bound(
      Effect.fn('Auth.signIn.endPageSession')(function* () {
        yield* pageMaySignOut(config.sessionCookieName, config.sessionIdleSeconds)
        const request = yield* HttpServerRequest.HttpServerRequest
        const token = request.cookies[config.sessionCookieName]
        if (token) {
          yield* revokeSessionByToken(hashSessionToken(token)).pipe(Effect.orDie)
        }
      }),
    ),

    /**
     * Signing out, which succeeds whether or not there was a session.
     *
     * No middleware, because refusing an already-signed-out caller would make
     * the client handle a failure that means the thing it asked for is already
     * true. That is also why the row is found by the presented token rather
     * than through a principal: there is no principal on this endpoint, and
     * asking for one optionally would silently revoke nothing, which is what
     * the first version of this did.
     */
    endSession: bound(
      Effect.fn('Auth.signIn.endSession')(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const token = request.cookies[config.sessionCookieName]
        if (token) {
          yield* revokeSessionByToken(hashSessionToken(token)).pipe(Effect.orDie)
        }
      }),
    ),
  }
}
