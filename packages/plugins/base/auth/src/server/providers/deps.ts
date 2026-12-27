import { Effect } from 'effect'
import { Audit } from '@qualy/audit-contract/effect'
import { LoginDrivers } from '@qualy/auth-contract/login'
import { withDatabase } from '@qualy/plugin-database/server'
import { Secrets } from '@qualy/plugin-secrets/plugin'
import { Rbac } from '@qualy/rbac-contract/effect'
import { PublicOriginResolver } from '../public-origin.ts'
import { makeReadiness } from '../readiness.ts'
import { makeWaysIn } from '../ways-in.ts'

/** what administering the ways in stands on */
export const providersDeps = Effect.gen(function* () {
  return {
    rbac: yield* Rbac,
    withDb: yield* withDatabase,
    audit: yield* Audit,
    drivers: yield* LoginDrivers,
    secrets: yield* Secrets,
    readiness: yield* makeReadiness,
    origin: yield* PublicOriginResolver,
    waysIn: yield* makeWaysIn,
  }
})

export type ProvidersDeps = Effect.Success<typeof providersDeps>
