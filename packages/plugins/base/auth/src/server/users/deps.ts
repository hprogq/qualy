import { Effect } from 'effect'
import { Audit } from '@qualy/audit-contract/effect'
import { LoginDrivers } from '@qualy/auth-contract/login'
import { withDatabase } from '@qualy/plugin-database/server'
import { Rbac } from '@qualy/rbac-contract/effect'
import { makeDemoGuard } from '../demo-guard.ts'
import { makeLimiter } from '../limiter.ts'

/** what every part of the users service stands on */
export const usersDeps = Effect.gen(function* () {
  return {
    rbac: yield* Rbac,
    guardDemo: yield* makeDemoGuard,
    audit: yield* Audit,
    drivers: yield* LoginDrivers,
    // a plain read opens no transaction, so it has nothing to take a database
    // from; supplying it here keeps the requirement off everybody who calls
    withDb: yield* withDatabase,
    limiter: yield* makeLimiter,
  }
})

export type UsersDeps = Effect.Success<typeof usersDeps>
