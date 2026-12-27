import { Context, type Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import type { Text } from '@qualy/text'

// What changing people changes beyond the people themselves, said before it is
// done: the roles that stop, the rounds that notice, the work somebody else
// has to take over. Whoever keeps something of a person says it for its own.

/** what is done to some people at once */
export type PeopleChange =
  /** to another unit; with it the roles each held at the one they left, where it is said so */
  | { readonly kind: 'move'; readonly unitId: string; readonly dropRoles: boolean }
  /** to another user type, and to another unit where people of it cannot stay at theirs */
  | {
      readonly kind: 'type'
      readonly userTypeId: string
      readonly unitId: string | null
      readonly dropRoles: boolean
    }
  | { readonly kind: 'status'; readonly status: 'active' | 'disabled' }
  | { readonly kind: 'delete' }

export interface PeopleChangeEffect {
  readonly key: string
  /** where it is said among the others */
  readonly order: number
  /** what it is about: "Roles" */
  readonly label: Text
  /** what becomes of it */
  readonly says: Text
  /** somebody has to do something about it */
  readonly due?: boolean
}

export type PeopleChangeReport = (input: {
  readonly tenantId: string
  readonly actor: Principal
  readonly userIds: readonly string[]
  readonly change: PeopleChange
}) => Effect.Effect<readonly PeopleChangeEffect[]>

export interface PeopleChangeReporter<R = never> {
  readonly id: string
  /** bound once, when the application is put together */
  readonly bind: Effect.Effect<PeopleChangeReport, never, R>
}

/** every reporter asked together, in the order their effects are said */
export class PeopleChangeCatalog extends Context.Service<
  PeopleChangeCatalog,
  { readonly effectsOf: PeopleChangeReport }
>()('@qualy/auth-contract/PeopleChangeCatalog') {}
