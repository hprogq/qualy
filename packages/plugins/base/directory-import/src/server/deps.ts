import { Effect } from 'effect'
import { Audit } from '@qualy/audit-contract/effect'
import { UserProvisioning } from '@qualy/auth-contract/provisioning'
import { OrgProvisioning } from '@qualy/org-contract/effect'
import { withDatabase } from '@qualy/plugin-database/server'
import { Storage } from '@qualy/plugin-storage/server'
import { Rbac } from '@qualy/rbac-contract/effect'

/** what every part of an import stands on */
export const importDeps = Effect.gen(function* () {
  return {
    withDb: yield* withDatabase,
    rbac: yield* Rbac,
    audit: yield* Audit,
    storage: yield* Storage,
    org: yield* OrgProvisioning,
    users: yield* UserProvisioning,
  }
})

export type ImportDeps = Effect.Success<typeof importDeps>
