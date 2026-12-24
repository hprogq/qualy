import { Effect } from 'effect'
import type { AuditActor } from '@qualy/audit-contract'
import { Audit } from '@qualy/audit-contract/effect'
import { withDatabase } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { Authority } from '../escalation.ts'

/** what every part of handing roles out stands on */
export const grantsDeps = Effect.fnUntraced(function* (
  authorityFor: (actor: Principal) => Authority,
) {
  return {
    authorityFor,
    withDb: yield* withDatabase,
    audit: yield* Audit,
    actorOf: (as: Principal): AuditActor => ({ kind: 'user', userId: as.userId }),
  }
})

export type GrantsDeps = Effect.Success<ReturnType<typeof grantsDeps>>
