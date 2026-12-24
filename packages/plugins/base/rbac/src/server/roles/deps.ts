import { Effect } from 'effect'
import type { AuditActor } from '@qualy/audit-contract'
import { Audit } from '@qualy/audit-contract/effect'
import { withDatabase } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied, LastAdministrator } from '@qualy/rbac-contract/effect'
import type { Authority } from '../escalation.ts'

/** what the roles service asks of whoever holds the grants */
export interface RolesPorts {
  readonly authorityFor: (actor: Principal) => Authority
  readonly keepsAdministrator: (tenantId: string) => Effect.Effect<void, LastAdministrator>
  /** the tenant permission check, asked again on the locked connection */
  readonly requireHeld: (actor: Principal, code: string) => Effect.Effect<void, AccessDenied>
}

/** what every part of the roles service stands on */
export const rolesDeps = Effect.fnUntraced(function* (ports: RolesPorts) {
  return {
    ...ports,
    // this layer's database, closed over: the transaction supplies it to its
    // body, and this supplies it to the transaction, so the service keeps
    // declaring no requirements of its own
    withDb: yield* withDatabase,
    audit: yield* Audit,
    actorOf: (as: Principal): AuditActor => ({ kind: 'user', userId: as.userId }),
  }
})

export type RolesDeps = Effect.Success<ReturnType<typeof rolesDeps>>
