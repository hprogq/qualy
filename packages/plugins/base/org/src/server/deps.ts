import { Effect } from 'effect'
import { Audit } from '@qualy/audit-contract/effect'
import { Placement } from '@qualy/auth-contract'
import { withDatabase } from '@qualy/plugin-database/server'
import { Rbac } from '@qualy/rbac-contract/effect'

/** what every part of the organization service stands on */
export const orgDeps = Effect.gen(function* () {
  return {
    // a read opens no transaction, so it has nothing to take a database from;
    // supplying it here keeps the requirement off everybody who calls
    withDb: yield* withDatabase,
    rbac: yield* Rbac,
    placement: yield* Placement,
    audit: yield* Audit,
  }
})

export type OrgDeps = Effect.Success<typeof orgDeps>
