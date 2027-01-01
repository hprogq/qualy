import { Context, type Effect } from 'effect'

// The office an institution is administered by, where nobody holds any yet.
//
// Apart from everything else a neighbour may ask rbac, because it is the one
// grant nobody is asked about: there is nobody in the institution who could
// give it. It is for whoever makes institutions, in the transaction that
// makes one.

export class RoleProvisioning extends Context.Service<
  RoleProvisioning,
  {
    /** makes the administrator's role and gives it to somebody, for an institution that has neither */
    readonly appointFirst: (tenantId: string, userId: string) => Effect.Effect<void>
  }
>()('@qualy/rbac-contract/RoleProvisioning') {}
