import { Effect } from 'effect'
import { Audit } from '@qualy/audit-contract/effect'
import { LoginDrivers } from '@qualy/auth-contract/login'
import { Captcha } from '@qualy/plugin-captcha/server'
import { withDatabase } from '@qualy/plugin-database/server'
import { Mailer } from '@qualy/plugin-mail/plugin'
import { AuthConfig } from '../auth-config.ts'
import { makeDemoGuard } from '../demo-guard.ts'
import { makeLimiter } from '../limiter.ts'
import { PublicOriginResolver } from '../public-origin.ts'
import { makeReauthentication } from '../reauthentication.ts'
import { AnonymousTenantResolver } from '../tenancy.ts'

/** what every one of these flows stands on */
export const emailDeps = Effect.gen(function* () {
  const config = yield* AuthConfig
  return {
    withDb: yield* withDatabase,
    guardDemo: yield* makeDemoGuard,
    config,
    demoAccounts: config.demoAccounts,
    mailer: yield* Mailer,
    audit: yield* Audit,
    drivers: yield* LoginDrivers,
    origins: yield* PublicOriginResolver,
    tenants: yield* AnonymousTenantResolver,
    limiter: yield* makeLimiter,
    captcha: yield* Captcha,
    reauthentication: yield* makeReauthentication,
    // mail leaves on its own fiber, which lives as long as the layer does
    scope: yield* Effect.scope,
  }
})

export type EmailDeps = Effect.Success<typeof emailDeps>
