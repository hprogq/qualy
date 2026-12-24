import { Effect } from 'effect'
import { Audit } from '@qualy/audit-contract/effect'
import { LoginDrivers } from '@qualy/auth-contract/login'
import { Captcha } from '@qualy/plugin-captcha/server'
import { withDatabase } from '@qualy/plugin-database/server'
import { Secrets } from '@qualy/plugin-secrets/plugin'
import { AuthConfig } from '../auth-config.ts'
import { makeFlows } from '../flows.ts'
import { makeLimiter } from '../limiter.ts'
import { PublicOriginResolver } from '../public-origin.ts'
import { makeReadiness } from '../readiness.ts'
import { makeReauthentication } from '../reauthentication.ts'
import { flowCookieNameFor } from '../session-cookie.ts'
import { AnonymousTenantResolver } from '../tenancy.ts'

/** what every part of signing in stands on */
export const signInDeps = Effect.gen(function* () {
  const config = yield* AuthConfig
  return {
    config,
    flowCookie: flowCookieNameFor(config.secureCookies),
    // the registry handle, not its contents: a driver registers while its own
    // layer is built, and this one is built before some of them
    drivers: yield* LoginDrivers,
    // the one judgment of whether a door can let anybody in; a door in service
    // always passes it, unless its driver changed what it needs under it
    readiness: yield* makeReadiness,
    // who an anonymous caller is, and where the outside world reaches us: both
    // are resolvers, so the day a host decides either, only they change
    tenants: yield* AnonymousTenantResolver,
    publicOrigin: yield* PublicOriginResolver,
    secrets: yield* Secrets,
    reauthentication: yield* makeReauthentication,
    flows: yield* makeFlows(),
    limiter: yield* makeLimiter,
    captcha: yield* Captcha,
    audit: yield* Audit,
    // The database is closed over rather than required, because what this
    // builds is a shape whose requirements the login contract fixes: a driver
    // calls `completeLogin` with nothing but the request in scope.
    withDb: yield* withDatabase,
  }
})

export type SignInDeps = Effect.Success<typeof signInDeps>
